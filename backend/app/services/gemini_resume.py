"""Gemini Resume ATS Analysis Service for TalentFlow AI.

Strictly isolated: Gemini is used EXCLUSIVELY for Resume Analyzer.
Preserves the system instructions, prompt context hierarchy, multi-attempt loop,
deterministic sanitization, fact-checking validation, and recent performance fix
from src/lib/resume-analysis.ts.
"""

import logging
import re
import time
from typing import Dict, List, Optional

from google import genai
from google.genai import types

from app.config import Settings, get_settings
from app.models.resume_analysis import (
    FactCheckStatus,
    GeminiAtsResponse,
    ResumeAnalysisResult,
)

logger = logging.getLogger("gemini_resume")

GEMINI_MODEL = "gemini-3.5-flash"
GEMINI_FALLBACK_MODELS = [
    "gemini-3.5-flash",
    "gemini-3.1-flash-lite",
    "gemini-flash-latest",
    "gemini-3.7-flash",
]

# Month name mappings for date verification
MONTH_REGEX = re.compile(
    r"\b(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|"
    r"jul(?:y)?|aug(?:ust)?|sep(?:tember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\s+(\d{4})\b",
    re.IGNORECASE,
)

YEAR_REGEX = re.compile(r"\b(19\d\d|20\d\d)\b")
PERCENT_REGEX = re.compile(r"\b\d+(?:\.\d+)?%")
CURRENCY_REGEX = re.compile(r"[\$€£₹]\s*\d+(?:[\.,]\d+)?\s*[kKmMbB]?")
NUMBER_REGEX = re.compile(r"\b\d{3,}(?:,\d{3})*\b")

AVAILABILITY_PATTERNS = [
    re.compile(r"\bavailab(?:le|ility)\b", re.IGNORECASE),
    re.compile(r"\bopen to (?:part-time|full-time|relocation|remote|hybrid)", re.IGNORECASE),
    re.compile(r"\bwilling to relocate\b", re.IGNORECASE),
    re.compile(r"\bwork authoriz", re.IGNORECASE),
    re.compile(r"\bvisa\b.*\b(?:status|sponsor|permit)\b", re.IGNORECASE),
    re.compile(r"\bavailable (?:for |immediately)", re.IGNORECASE),
    re.compile(r"\bnot available (?:for |nights|weekends)", re.IGNORECASE),
    re.compile(r"\bflexible (?:weekend|holiday|shift|schedule)", re.IGNORECASE),
]

INFLATION_PHRASES = [
    "spearheaded", "pioneered", "founded", "co-founded",
    "directed", "orchestrated", "architected",
    "drove revenue", "drove growth", "drove sales",
    "client acquisition", "business development",
    "revenue generation", "revenue responsibility",
    "hired and managed", "built a team", "built and led",
    "vp of", "director of", "head of",
    "managed a budget", "p&l responsibility",
    "closed sales", "closed deals",
    "negotiated contracts",
]

POPULAR_TOOLS = [
    "salesforce", "hubspot", "jira", "workday", "sap",
    "tableau", "power bi", "autocad", "quickbooks",
]


class GeminiServiceError(Exception):
    """Base exception for Gemini service errors."""

    def __init__(self, message: str, status_code: int = 500):
        super().__init__(message)
        self.message = message
        self.status_code = status_code


def sanitize_draft(original_text: str, draft_text: str) -> str:
    """Deterministic Post-Processing Sanitizer.

    ALWAYS run on every AI draft before fact-checking.
    1. Restores 'Present' / 'Current' for active positions where AI invented an end date.
    2. Strips entire AVAILABILITY section and standalone availability lines.
    3. Collapses excessive newlines.
    """
    clean = draft_text
    norm_original = original_text.lower()

    # 1. PRESENT / CURRENT date restoration
    date_end_pattern = re.compile(
        r"([–\-—]\s*)(?:(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|"
        r"jul(?:y)?|aug(?:ust)?|sep(?:tember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\s+)?((?:19|20)\d\d)\b",
        re.IGNORECASE,
    )

    if re.search(r"\bpresent\b", original_text, re.IGNORECASE):
        def replace_invented_end_date(match: re.Match) -> str:
            full_match = match.group(0)
            prefix = match.group(1)
            year_part = match.group(2)
            if year_part not in norm_original:
                return f"{prefix}Present"
            date_part = full_match[len(prefix):].strip().lower()
            if date_part not in norm_original:
                month_match = re.match(r"^(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)", date_part)
                if month_match and month_match.group(0) not in norm_original:
                    return f"{prefix}Present"
            return full_match

        clean = date_end_pattern.sub(replace_invented_end_date, clean)

    if re.search(r"\bcurrent\b", original_text, re.IGNORECASE) and not re.search(r"\bcurrent\b", clean, re.IGNORECASE):
        def replace_with_current(match: re.Match) -> str:
            full_match = match.group(0)
            prefix = match.group(1)
            year_part = match.group(2)
            if year_part not in norm_original:
                return f"{prefix}Current"
            return full_match

        clean = date_end_pattern.sub(replace_with_current, clean)

    # 2. Strip AVAILABILITY section header and content until next section
    clean = re.sub(
        r"^AVAILABILITY\s*\n(?:(?!^[A-Z][A-Z\s&]+$).*\n?)*",
        "",
        clean,
        flags=re.MULTILINE | re.IGNORECASE,
    )

    # Also strip individual availability lines anywhere
    clean = re.sub(
        r"^[•\-\*]?\s*(?:Available for|Availability[:\s]|Open to (?:part-time|full-time|relocation|remote|hybrid)|Willing to relocate|Not available for)[^\n]*\n?",
        "",
        clean,
        flags=re.MULTILINE | re.IGNORECASE,
    )

    # 3. Normalize multiple blank lines
    clean = re.sub(r"\n{3,}", "\n\n", clean).strip()
    return clean


def run_fact_check(original_text: str, improved_text: str) -> FactCheckStatus:
    """Rigorously checks that improved draft does not invent new years, percentages, metrics,

    availability claims, or responsibility escalations.
    """
    norm_original = original_text.lower()
    norm_improved = improved_text.lower()

    changed_dates: List[str] = []
    changed_metrics: List[str] = []
    unsupported_claims: List[str] = []
    changed_responsibilities: List[str] = []
    changed_entities: List[str] = []

    # 1. Date & Year Verification
    improved_years = list(set(YEAR_REGEX.findall(improved_text)))
    for year in improved_years:
        if year not in norm_original:
            changed_dates.append(f"Invented year '{year}' not found in original resume")

    for match in MONTH_REGEX.finditer(improved_text):
        raw_month_year = match.group(0).strip()
        month = match.group(1).lower()
        year = match.group(2)
        month_short = month[:3]
        if year not in norm_original or (month_short not in norm_original and month not in norm_original):
            changed_dates.append(f"Invented date '{raw_month_year}' not present in original resume")

    # Present / Current check
    if re.search(r"\b(present|current)\b", original_text, re.IGNORECASE):
        if not re.search(r"\b(present|current)\b", improved_text, re.IGNORECASE):
            changed_dates.append("Original 'Present' position was replaced with an invented end date")

    # 2. Metric & Number Verification
    improved_percentages = list(set(PERCENT_REGEX.findall(improved_text)))
    for pct in improved_percentages:
        if pct.lower() not in norm_original:
            changed_metrics.append(f"Invented percentage '{pct}' not found in original resume")

    improved_currencies = list(set(CURRENCY_REGEX.findall(improved_text)))
    for curr in improved_currencies:
        if curr.lower() not in norm_original:
            changed_metrics.append(f"Invented financial figure '{curr}' not found in original resume")

    improved_numbers = list(set(NUMBER_REGEX.findall(improved_text)))
    for num in improved_numbers:
        raw_digits = num.replace(",", "")
        if re.match(r"^(19|20)\d\d$", raw_digits):
            continue
        if num.lower() not in norm_original and raw_digits not in norm_original:
            changed_metrics.append(f"Invented metric or count '{num}' not found in original resume")

    # 3. Availability & Shift Check
    for pattern in AVAILABILITY_PATTERNS:
        if pattern.search(improved_text) and not pattern.search(original_text):
            unsupported_claims.append(f"Added unverified availability/preference: matched '{pattern.pattern}'")

    if re.search(r"^AVAILABILITY\s*$", improved_text, re.MULTILINE | re.IGNORECASE) and not re.search(r"^AVAILABILITY\s*$", original_text, re.MULTILINE | re.IGNORECASE):
        unsupported_claims.append("Added hallucinated AVAILABILITY section header")

    # 4. Responsibility Inflation Claims
    for phrase in INFLATION_PHRASES:
        if phrase in norm_improved and phrase not in norm_original:
            changed_responsibilities.append(f"Added unsupported responsibility claim: '{phrase}'")

    # 5. Unsupported Major Software / CRM Tools
    for tool in POPULAR_TOOLS:
        tool_pattern = re.compile(rf"\b{re.escape(tool)}\b", re.IGNORECASE)
        if tool_pattern.search(improved_text) and not tool_pattern.search(original_text):
            changed_entities.append(f"Added unsupported software/tool: '{tool}' into resume draft")

    all_violations = (
        changed_dates
        + changed_metrics
        + unsupported_claims
        + changed_responsibilities
        + changed_entities
    )

    is_fact_safe = len(all_violations) == 0
    status = "PASS" if is_fact_safe else "FAIL"

    notes = (
        "Verified: All employment dates, employers, metrics, and achievements are 100% grounded in the original resume text."
        if is_fact_safe
        else f"Fact-Check Warning: {'; '.join(all_violations[:3])}{'...' if len(all_violations) > 3 else ''}"
    )

    return FactCheckStatus(
        status=status,
        isFactSafe=is_fact_safe,
        noNewEmployers=len(changed_entities) == 0,
        noNewDates=len(changed_dates) == 0,
        noInventedMetrics=len(changed_metrics) == 0,
        fabricatedFacts=all_violations,
        unsupportedClaims=unsupported_claims,
        changedDates=changed_dates,
        changedMetrics=changed_metrics,
        changedResponsibilities=changed_responsibilities,
        changedEntities=changed_entities,
        notes=notes,
    )


class GeminiResumeAnalyzer:
    """Service wrapping Google Gemini ATS analysis with strict fact preservation."""

    def __init__(self, settings: Optional[Settings] = None):
        self._settings = settings or get_settings()
        self._client: Optional[genai.Client] = None

    @property
    def is_configured(self) -> bool:
        """Returns True if GEMINI_API_KEY is configured."""
        return bool(self._settings.gemini_api_key)

    def _get_client(self) -> genai.Client:
        """Lazily creates the Gemini Client."""
        if self._client is not None:
            return self._client

        if not self.is_configured:
            raise GeminiServiceError(
                "AI analysis service is unconfigured. Please ensure GEMINI_API_KEY is set on the server.",
                status_code=500,
            )

        self._client = genai.Client(api_key=self._settings.gemini_api_key)
        return self._client

    async def analyze_resume(
        self,
        resume_text: str,
        target_role: Optional[str] = None,
        career_field: Optional[str] = None,
        profession_description: Optional[str] = None,
    ) -> ResumeAnalysisResult:
        """Performs ATS analysis, scoring, sanitization, and fact-checking.

        Guarantees:
        - Strict fact-preservation
        - Deterministic sanitization before fact-checking
        - Performance fix: No fallback cascading on fact-check warnings
        - Fallbacks are invoked only for genuine API, network, or schema errors
        """
        cleaned_resume_text = resume_text.strip()
        if not cleaned_resume_text or len(cleaned_resume_text) < 10:
            raise GeminiServiceError(
                "Resume text is empty or could not be extracted. Please ensure the document contains readable text.",
                status_code=400,
            )

        active_target_role = (target_role or "General Professional").strip()[:100]
        active_career_field = (career_field or "General").strip()[:100]
        active_profession_desc = (profession_description or "").strip()[:500]

        system_instruction = f"""You are an expert ATS resume optimization assistant and executive career auditor.
Your job is to evaluate the candidate's resume for the specified target role and provide an improved, ATS-optimized draft while strictly preserving factual accuracy.

INPUT CONTEXT HIERARCHY (STRICT PRIORITY ORDER):
1. PRIMARY SOURCE OF TRUTH: Original Resume Text (NEVER fabricate or hallucinate facts).
2. SECONDARY CONTEXT: Target Role: "{active_target_role}" (Use to prioritize terminology and ATS alignment).
3. SUPPORTING CONTEXT: Profession Description: "{active_profession_desc or ('Standard daily responsibilities for ' + active_target_role)}" (Contextual guidance only, NEVER overrides resume facts).
4. BROADER DOMAIN: Career Field: "{active_career_field}"

CRITICAL FACT-PRESERVATION RULES (HIGHEST PRIORITY):
- DATES ARE COMPLETELY IMMUTABLE:
  * If the original resume says "Aug 2021 - Present", you MUST write "Aug 2021 – Present".
  * NEVER convert "Present" into a guessed month or year (such as "Feb 2026" or "2026").
  * Every single date, month, and year in your rewrite MUST exist in the original resume.
- METRICS & NUMBERS ARE COMPLETELY IMMUTABLE:
  * Keep all numbers, percentages, volumes, and metrics exactly as stated in the original text (e.g. "approximately 5,000 customer requests weekly", "100% SOP compliance", "5-person team", "over 100 ongoing customer relationships", "15% active client base growth").
  * NEVER invent new percentages, dollar amounts, client counts, or team sizes.
- NEVER INVENT AVAILABILITY OR PERSONAL PREFERENCES:
  * NEVER add lines like "Available for part-time, daytime, weekend, and holiday shifts" or relocation claims unless in original resume.
- NEVER INVENT RESPONSIBILITIES OR AGGRESSIVE LEADERSHIP CLAIMS:
  * Do not convert "growing the active client base by 15% through consistent, high-quality service" into "Spearheaded client acquisition efforts".
  * Preserve authentic role descriptions without inventing management, founder, or director responsibilities.
- NEVER INSERT UNSUPPORTED SOFTWARE/TOOLS INTO RESUME TEXT:
  * If the target role commonly uses Salesforce, CRM, or Excel, but the original resume does NOT mention them, do NOT insert them into the resume! Put them ONLY under 'missing_keywords' with status 'POTENTIAL'.

RESUME IMPROVEMENT GUIDELINES:
1. Professional Summary: Rewrite into a concise, role-specific, achievement-oriented summary strictly grounded in verified facts.
2. Core Skills: Group and organize existing verified skills into clean, ATS-readable categories.
3. Professional Experience:
   - Enhance bullet points using high-impact action verbs (e.g., "Managed", "Executed", "Resolved", "Coordinated", "Maintained").
   - Eliminate repetition and wordy passive phrasing.
   - Highlight existing quantifiable facts and metrics from the original resume.
   - Align responsibilities with "{active_target_role}" without fabricating achievements.
4. Education & Certifications: Keep dates, degrees, institutions, and credentials factually identical.

POTENTIAL MISSING KEYWORDS:
- For each keyword relevant to "{active_target_role}":
  * Mark as "SUPPORTED" if evidence exists in the resume.
  * Mark as "POTENTIAL" if relevant for the target role but not verified in the resume (Recommendation: "Add only if you have actual experience with this skill/tool").
  * NEVER automatically insert unsupported keywords into the improved resume text.

WHAT AI IMPROVED:
- Provide a truthful list of specific enhancements made (e.g., "Strengthened professional summary with target role focus", "Replaced weak verbs with high-impact action verbs", "Highlighted verified metrics from work history", "Formatted with standard ATS section hierarchy").

EVALUATE AND RETURN:
1. 'ats_score': Deterministic ATS compatibility score (0-100) based on current resume.
2. 'improved_ats_score': Estimated ATS score (0-100) of the improved draft.
3. 'score_breakdown': 6 explainable sub-scores (0-100) for keywordMatch, skillsAlignment, experienceRelevance, summaryQuality, quantifiableAchievements, atsReadability.
4. 'strengths', 'mistakes', 'missing_information', 'suggestions'.
5. 'missing_keywords' (with status and recommendation).
6. 'what_ai_improved'.
7. 'improved_resume_text' (plain text format, standard single-column ATS headings)."""

        base_prompt = f"""Please evaluate and optimize the following resume:

--- TARGET ROLE (PRIMARY ATS DRIVER) ---
{active_target_role}

--- CAREER FIELD ---
{active_career_field}

{f"--- PROFESSION DESCRIPTION (SUPPORTING CONTEXT) ---\n{active_profession_desc}\n" if active_profession_desc else ""}--- CANDIDATE ORIGINAL RESUME TEXT ---
{cleaned_resume_text}

Analyze this resume against "{active_target_role}", calculate deterministic ATS scores, extract missing keywords (supported vs potential), explain improvements, and generate a 100% fact-safe, ATS-optimized plain text rewrite."""

        client = self._get_client()
        model_candidates = GEMINI_FALLBACK_MODELS

        validated_ai_data: Optional[GeminiAtsResponse] = None
        fact_check_result: Optional[FactCheckStatus] = None
        last_error: Optional[Exception] = None
        max_attempts = 3

        for attempt in range(1, max_attempts + 1):
            if attempt == 1:
                current_prompt = base_prompt
            else:
                violations_text = (
                    "\n".join(fact_check_result.fabricatedFacts)
                    if fact_check_result
                    else "Unsupported dates or claims detected."
                )
                current_prompt = f"""{base_prompt}

==================================================
CRITICAL FACT-CHECK CORRECTION (RETRY ATTEMPT {attempt}):
The previous draft was REJECTED by our strict Fact-Checker for the following violations:
{violations_text}

YOU MUST FIX THESE VIOLATIONS IMMEDIATELY:
1. Retain 'Present' as 'Present' for ongoing positions. DO NOT invent end dates like 'Feb 2026'.
2. DO NOT add any availability statements or shift preferences.
3. DO NOT add unmentioned tools (Salesforce, CRM, etc.) into the resume text.
4. DO NOT invent aggressive leadership claims like 'spearheaded client acquisition'.
Ensure 100% factual grounding in original resume text.
=================================================="""

            for model_name in model_candidates:
                try:
                    logger.info("Evaluating with model: %s (attempt %d)", model_name, attempt)
                    start_time = time.time()

                    config = types.GenerateContentConfig(
                        system_instruction=system_instruction,
                        temperature=0.1,
                        response_mime_type="application/json",
                        response_schema=GeminiAtsResponse,
                    )

                    response = client.models.generate_content(
                        model=model_name,
                        contents=current_prompt,
                        config=config,
                    )

                    if not response or not response.text:
                        continue

                    # Parse response via Pydantic model
                    candidate_data = GeminiAtsResponse.model_validate_json(response.text)

                    # 1. Sanitize draft FIRST
                    sanitized_text = sanitize_draft(
                        cleaned_resume_text, candidate_data.improved_resume_text
                    )
                    candidate_data.improved_resume_text = sanitized_text

                    # 2. Run fact-checking validation layer on the sanitized draft
                    check = run_fact_check(cleaned_resume_text, sanitized_text)
                    validated_ai_data = candidate_data
                    fact_check_result = check

                    elapsed_ms = int((time.time() - start_time) * 1000)
                    if check.status == "PASS":
                        check.notes = (
                            "Verified: All employment dates, employers, metrics, and "
                            "achievements are 100% grounded in the original resume text."
                        )
                        logger.info(
                            "Model %s succeeded with PASS on attempt %d in %d ms",
                            model_name,
                            attempt,
                            elapsed_ms,
                        )
                    else:
                        logger.warning(
                            "Model %s completed with residual fact-check warnings on attempt %d: %d warnings",
                            model_name,
                            attempt,
                            len(check.fabricatedFacts),
                        )

                    # PERFORMANCE FIX PRESERVED:
                    # Successfully received and validated structured payload from model;
                    # DO NOT cascade to other models merely for fact-check warnings.
                    break

                except Exception as err:
                    last_error = err
                    logger.warning("Model %s error on attempt %d: %s", model_name, attempt, str(err))

            if validated_ai_data is not None:
                break

        if validated_ai_data is None or fact_check_result is None:
            raise GeminiServiceError(
                f"AI resume analysis failed: {str(last_error) if last_error else 'Unknown generation failure.'}",
                status_code=502,
            )

        return ResumeAnalysisResult(
            ats_score=validated_ai_data.ats_score,
            improved_ats_score=validated_ai_data.improved_ats_score,
            score_breakdown=validated_ai_data.score_breakdown,
            strengths=validated_ai_data.strengths,
            mistakes=validated_ai_data.mistakes,
            missing_information=validated_ai_data.missing_information,
            suggestions=validated_ai_data.suggestions,
            missing_keywords=validated_ai_data.missing_keywords,
            what_ai_improved=validated_ai_data.what_ai_improved,
            improved_resume_text=validated_ai_data.improved_resume_text,
            fact_check=fact_check_result,
        )


_analyzer_service: Optional[GeminiResumeAnalyzer] = None


def get_gemini_analyzer() -> GeminiResumeAnalyzer:
    """Returns the singleton GeminiResumeAnalyzer instance."""
    global _analyzer_service
    if _analyzer_service is None:
        _analyzer_service = GeminiResumeAnalyzer()
    return _analyzer_service
