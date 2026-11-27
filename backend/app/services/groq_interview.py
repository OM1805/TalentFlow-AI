"""Groq Mock Interview AI Service.

Strict AI Isolation:
- GROQ API is used EXCLUSIVELY for Mock Interview AI.
- Gemini is NEVER imported or referenced here.

Model: openai/gpt-oss-20b
Handles:
1. Role-based 5-slot question generation with blueprint topic partitioning
2. Resume-grounded 5-slot question generation with strict fact preservation
3. Per-answer six-category evaluation (0-100), strengths, improvements, better answer
4. Final performance report aggregation with deterministic mathematical scoring
"""

import json
import logging
import re
from typing import Any, Dict, List, Optional, Tuple
from groq import APIStatusError, Groq, NotFoundError, RateLimitError

from app.config import Settings, get_settings
from app.models.interview import (
    AnswerEvaluationResponse,
    AnswerRecordInput,
    EvaluationScores,
    FinalReportResponse,
    InterviewQuestion,
    QuestionSetResponse,
    SCORE_CATEGORY_KEYS,
)
from app.services.interview_pools import (
    get_blueprint,
    get_default_role_description,
    get_slot_fallback_question,
    is_introduction_question,
    is_overloaded_compound_question,
    pick_behavioral_question,
    shuffle_array,
    too_similar,
)

logger = logging.getLogger("groq_interview")

GROQ_CHAT_MODEL = "openai/gpt-oss-120b"
GROQ_EVALUATION_MODELS: Tuple[str, ...] = (
    "openai/gpt-oss-120b",
    "openai/gpt-oss-20b",
    "qwen/qwen3.8-27b",
    "groq/compound-mini",
)


class GroqServiceError(Exception):
    """Exception for Groq interview service failures."""

    def __init__(self, message: str, status_code: int = 500):
        super().__init__(message)
        self.message = message
        self.status_code = status_code


def safe_parse_json(raw: str) -> Optional[Dict[str, Any]]:
    """Defensively parses JSON from an LLM response string."""
    if not raw:
        return None
    trimmed = raw.strip().removeprefix("```json").removeprefix("```").removesuffix("```").strip()
    try:
        data = json.loads(trimmed)
        if isinstance(data, dict):
            return data
    except Exception:
        pass

    start = trimmed.find("{")
    end = trimmed.rfind("}")
    if start >= 0 and end > start:
        try:
            data = json.loads(trimmed[start : end + 1])
            if isinstance(data, dict):
                return data
        except Exception:
            return None
    return None


def parse_score_value(val: Any) -> Optional[int]:
    """Parse integer score (0-100) from number, string percentage, or fraction."""
    if isinstance(val, (int, float)):
        return max(0, min(100, round(val)))
    if isinstance(val, str):
        trimmed = val.strip()
        if not trimmed:
            return None
        try:
            direct = float(trimmed)
            return max(0, min(100, round(direct)))
        except ValueError:
            pass
        if trimmed.endswith("%"):
            try:
                p = float(trimmed[:-1].strip())
                return max(0, min(100, round(p)))
            except ValueError:
                pass
        match = re.match(r"^(\d+(?:\.\d+)?)\s*(?:/|out of)\s*100", trimmed, re.IGNORECASE)
        if match:
            try:
                s = float(match.group(1))
                return max(0, min(100, round(s)))
            except ValueError:
                pass
    return None


def normalize_scores(raw: Any) -> EvaluationScores:
    """Extracts and clamps the six required scores (0-100). Never defaults missing to 70."""
    root: Dict[str, Any] = raw if isinstance(raw, dict) else {}
    nested = root.get("scores") or root.get("score")
    sources: List[Dict[str, Any]] = []
    if isinstance(nested, dict):
        sources.append(nested)
    sources.append(root)

    resolved: Dict[str, int] = {}

    for cat in SCORE_CATEGORY_KEYS:
        canonical = re.sub(r"[^a-z0-9]", "", cat.lower())
        score_val: Optional[int] = None

        for src in sources:
            if cat in src:
                score_val = parse_score_value(src[cat])
                if score_val is not None:
                    break

            for k, v in src.items():
                if re.sub(r"[^a-z0-9]", "", k.lower()) == canonical:
                    score_val = parse_score_value(v)
                    if score_val is not None:
                        break
            if score_val is not None:
                break

        # If unresolved or invalid, default to 0 (never positive assumption)
        resolved[cat] = score_val if score_val is not None else 0

    return EvaluationScores(
        englishQuality=resolved["englishQuality"],
        grammar=resolved["grammar"],
        sentenceFormation=resolved["sentenceFormation"],
        clarity=resolved["clarity"],
        relevance=resolved["relevance"],
        answerQuality=resolved["answerQuality"],
    )


def extract_list(raw: Dict[str, Any], preferred_keys: List[str], max_items: int = 4) -> List[str]:
    """Extracts a list of feedback strings from raw response."""
    sources: List[Dict[str, Any]] = [raw]
    feedback_dict = raw.get("feedback")
    if isinstance(feedback_dict, dict):
        sources.append(feedback_dict)

    canonical_preferred = [re.sub(r"[^a-z0-9]", "", k.lower()) for k in preferred_keys]

    for src in sources:
        for key in preferred_keys:
            if key in src:
                val = src[key]
                items = _to_clean_list(val, max_items)
                if items:
                    return items

        for k, v in src.items():
            if re.sub(r"[^a-z0-9]", "", k.lower()) in canonical_preferred:
                items = _to_clean_list(v, max_items)
                if items:
                    return items
    return []


def _to_clean_list(val: Any, max_items: int) -> List[str]:
    if isinstance(val, list):
        clean = [str(x).strip() for x in val if str(x).strip()]
        return clean[:max_items]
    if isinstance(val, str) and val.strip():
        lines = [
            re.sub(r"^[-*•\d.)\s]+", "", line).strip()
            for line in val.strip().splitlines()
            if line.strip()
        ]
        return [line for line in lines if line][:max_items]
    return []


def extract_better_answer(raw: Dict[str, Any]) -> str:
    """Extracts better answer string from various possible response keys."""
    preferred_keys = [
        "betterAnswer", "better_answer", "modelAnswer", "model_answer",
        "exampleAnswer", "example_answer",
    ]
    sources: List[Dict[str, Any]] = [raw]
    if isinstance(raw.get("feedback"), dict):
        sources.append(raw["feedback"])

    for src in sources:
        for key in preferred_keys:
            if key in src and isinstance(src[key], str) and src[key].strip():
                return src[key].strip()

        for k, v in src.items():
            if re.sub(r"[^a-z0-9]", "", k.lower()) in [
                re.sub(r"[^a-z0-9]", "", p.lower()) for p in preferred_keys
            ]:
                if isinstance(v, str) and v.strip():
                    return v.strip()
    return ""


def clean_better_answer(text: str) -> str:
    """Trims better answer to max 120 words with clean sentence boundary preservation."""
    if not text:
        return "A concise model answer should address the core concepts directly."

    words = text.split()
    if len(words) <= 120:
        return text.strip()

    # Find the last complete sentence within the 120-word boundary
    sentence_end_regex = re.compile(r"[.!?]+(?:\s+|$)")
    best_end_index = -1

    for match in sentence_end_regex.finditer(text):
        end_idx = match.end()
        sub_words = text[:end_idx].strip().split()
        if 35 <= len(sub_words) <= 120:
            best_end_index = end_idx
        elif len(sub_words) > 120:
            break

    if best_end_index != -1:
        return text[:best_end_index].strip()

    # Fallback to accumulating sentences
    sentences = re.findall(r"[^.!?]+[.!?]+", text)
    accumulated = ""
    for s in sentences:
        candidate = f"{accumulated} {s.strip()}".strip() if accumulated else s.strip()
        if len(candidate.split()) <= 120:
            accumulated = candidate
        else:
            break
    return accumulated if accumulated else " ".join(words[:100]) + "."


def is_substantive_transcript(transcript: Optional[str]) -> bool:
    """Deterministically validates if an answer transcript contains substantive speech content.

    Returns False for empty string, whitespace-only, punctuation-only (e.g. '.', '...', '!', '?', ','),
    or obvious non-answer noise without alphanumeric content.
    """
    if not transcript:
        return False
    text = transcript.strip()
    if not text:
        return False
    # Strip all non-alphanumeric characters
    alphanumeric = re.sub(r"[^\w]", "", text)
    if not alphanumeric:
        return False
    return True


class GroqInterviewService:
    """Mock Interview service utilizing Groq API exclusively."""

    def __init__(self, settings: Optional[Settings] = None):
        self._settings = settings or get_settings()
        self._client: Optional[Groq] = None

    @property
    def _api_key(self) -> Optional[str]:
        return getattr(self._settings, "groq_mock_interview_api_key", None) or getattr(self._settings, "groq_api_key", None)

    @property
    def is_configured(self) -> bool:
        """Returns True if GROQ_MOCK_INTERVIEW_API_KEY is configured."""
        return bool(self._api_key)

    def _get_client(self) -> Groq:
        """Lazily creates the Groq Client."""
        if self._client is not None:
            return self._client

        if not self.is_configured:
            raise GroqServiceError(
                "Mock Interview AI service is not configured. Please ensure GROQ_MOCK_INTERVIEW_API_KEY is set on the server.",
                status_code=500,
            )

        self._client = Groq(api_key=self._api_key)
        return self._client

    async def generate_role_questions(
        self,
        role: str,
        difficulty: str,
        role_description: Optional[str] = None,
    ) -> QuestionSetResponse:
        """Generates exactly 5 questions for a role-based interview.

        Groq independently determines the most relevant topics and sequence
        tailored to the target job role and difficulty level.
        """
        active_role = role.strip() or "Software Engineer"
        active_diff = difficulty.strip() or "Intermediate"
        active_desc = (role_description or "").strip()[:500]

        diff_guidelines = {
            "Beginner": (
                "Target Level: Junior / Entry-level (Beginner). Focus on foundational understanding, essential "
                "concepts, standard workflows, and learning mindset. Avoid overly complex architecture or deep edge-case tradeoffs."
            ),
            "Intermediate": (
                "Target Level: Mid-level (Intermediate). Focus on practical real-world execution, system design "
                "principles, typical debugging/troubleshooting, and cross-functional team collaboration."
            ),
            "Advanced": (
                "Target Level: Senior / Staff (Advanced). Focus on high-scale or deep architectural tradeoffs, "
                "failure modes, performance optimization, ambiguity resolution, and strategic decision making."
            ),
        }
        diff_context = diff_guidelines.get(active_diff, diff_guidelines["Intermediate"])

        desc_context = (
            f'\nCandidate Provided Context: """{active_desc}"""\n'
            f'- Use "{active_role}" as the primary context for the role evaluation.\n'
            f"- The candidate context provides extra nuance into their background; do not narrow the whole interview to only one tool mentioned."
            if active_desc
            else f'- Role Primacy: Evaluate "{active_role}" authentically and holistically at "{active_diff}" level.'
        )

        prompt = f"""You are an experienced hiring manager conducting a realistic mock interview for a candidate applying for the position of "{active_role}".
{diff_context}
{desc_context}

Generate EXACTLY 5 spoken mock-interview questions for this candidate.

Guidelines:
1. Dynamic Role-Relevant Coverage:
   - Independently decide what topic areas and question sequence are most useful and realistic for evaluating a "{active_role}" at "{active_diff}" level.
   - Do NOT follow any rigid category formula or fixed sequence.
   - Questions may cover any mix of areas relevant to the role, such as (examples only, not required slots or order):
     * practical implementation or day-to-day workflow
     * system design, architecture, or tooling
     * debugging, troubleshooting, or trade-off evaluation
     * foundational domain concepts
     * past project experience or technical challenges
     * situational judgment, collaboration, or stakeholder alignment
   - Not every interview needs to contain all of these; choose the 5 topics that best evaluate this specific role.

2. Flow & Variety:
   - Consider previously selected questions to ensure a natural, cohesive conversational flow across the interview.
   - Do NOT repeat the same technology, tool, or sub-topic across questions.
   - Avoid duplicate or near-duplicate questions.
   - Vary question phrasing and sentence structures (avoid repeatedly starting with "Tell me about..." or "Can you explain...").

3. Realistic Interviewer Phrasing:
   - Sound like a seasoned, thoughtful human interviewer speaking aloud.
   - 20 to 45 words per question. Exactly one clear, cohesive inquiry per question (no confusing multi-part compound questions).
   - Answerable verbally in 2 to 4 minutes.

Return ONLY a JSON object with this structure:
{{
  "questions": [
    {{
      "category": "Topic or category name chosen by you",
      "question": "Question text here"
    }},
    {{
      "category": "Topic or category name chosen by you",
      "question": "Question text here"
    }},
    {{
      "category": "Topic or category name chosen by you",
      "question": "Question text here"
    }},
    {{
      "category": "Topic or category name chosen by you",
      "question": "Question text here"
    }},
    {{
      "category": "Topic or category name chosen by you",
      "question": "Question text here"
    }}
  ]
}}"""

        client = self._get_client()
        raw_result: Optional[Dict[str, Any]] = None

        try:
            logger.info("Generating role questions with Groq model %s for %s (%s)", GROQ_CHAT_MODEL, active_role, active_diff)
            response = client.chat.completions.create(
                model=GROQ_CHAT_MODEL,
                messages=[
                    {"role": "system", "content": "You are an experienced professional interviewer. Reply with JSON only."},
                    {"role": "user", "content": prompt},
                ],
                response_format={"type": "json_object"},
                temperature=0.6,
            )
            content = response.choices[0].message.content or ""
            raw_result = safe_parse_json(content)
        except Exception as err:
            logger.warning("Groq role question generation API error: %s", str(err))
            raw_result = None

        legacy_slots = ["introduction", "fundamental", "practical", "problem_solving", "behavioral"]
        default_categories = [
            "Role Context & Background",
            "Core Domain Principles",
            "Practical Execution",
            "Problem Solving & Trade-offs",
            "Collaboration & Team Dynamics",
        ]

        # Extract candidates from raw_result supporting dynamic array and legacy keys
        extracted_questions: List[Dict[str, str]] = []
        parsed_dict = raw_result or {}

        if isinstance(parsed_dict.get("questions"), list):
            for idx, item in enumerate(parsed_dict["questions"][:5]):
                if isinstance(item, dict):
                    q_text = str(item.get("question") or item.get("text") or "").strip()
                    c_key = str(item.get("category") or item.get("topic") or "").strip()
                    s_key = str(item.get("slot") or "").strip()
                    if not s_key:
                        s_key = re.sub(r"[^a-z0-9_]+", "_", c_key.lower()).strip("_") if c_key else f"slot_{idx + 1}"
                    extracted_questions.append({
                        "text": q_text,
                        "slot": s_key or f"slot_{idx + 1}",
                        "category": c_key or default_categories[idx],
                    })
                elif isinstance(item, str):
                    extracted_questions.append({
                        "text": item.strip(),
                        "slot": f"slot_{idx + 1}",
                        "category": default_categories[idx],
                    })
        else:
            # Check legacy slot keys if present in mock/payload
            for idx, key in enumerate(legacy_slots):
                if key in parsed_dict:
                    val = parsed_dict.get(key)
                    if isinstance(val, dict):
                        q_text = str(val.get("question") or val.get("text") or "").strip()
                        c_key = str(val.get("category") or "").strip() or default_categories[idx]
                        extracted_questions.append({"text": q_text, "slot": key, "category": c_key})
                    elif val:
                        extracted_questions.append({"text": str(val).strip(), "slot": key, "category": default_categories[idx]})

            # Check alternative keys like q1..q5 or 1..5 if empty
            if not extracted_questions:
                for idx_num in range(1, 6):
                    for k in (f"q{idx_num}", str(idx_num), f"question_{idx_num}", f"question{idx_num}"):
                        if k in parsed_dict and parsed_dict[k]:
                            extracted_questions.append({
                                "text": str(parsed_dict[k]).strip(),
                                "slot": legacy_slots[idx_num - 1],
                                "category": default_categories[idx_num - 1],
                            })
                            break

        final_questions: List[str] = []
        final_categories: List[str] = []
        final_slots: List[str] = []

        for idx in range(5):
            item = extracted_questions[idx] if idx < len(extracted_questions) else {}
            q = str(item.get("text") or "").strip()
            cat = str(item.get("category") or "").strip() or default_categories[idx]
            slot = str(item.get("slot") or "").strip() or legacy_slots[idx]
            words = q.split()

            # Validation: non-empty, proper word count, not overloaded compound
            if not q or len(words) < 4 or len(words) > 60 or is_overloaded_compound_question(q):
                if slot == "behavioral" or idx == 4:
                    q = pick_behavioral_question(active_role, active_diff)["text"]
                else:
                    fallback_slot_key = legacy_slots[idx] if idx < len(legacy_slots) else "practical"
                    q = get_slot_fallback_question(fallback_slot_key, active_role)

            final_questions.append(q)
            final_categories.append(cat)
            final_slots.append(slot)

        # Deduplication check across questions
        for i in range(5):
            for j in range(i + 1, 5):
                if too_similar(final_questions[i], final_questions[j]):
                    if final_slots[j] == "behavioral":
                        alt = pick_behavioral_question(active_role, active_diff, exclude_texts=[final_questions[i]])
                        final_questions[j] = alt["text"]
                    else:
                        fallback_slot_key = legacy_slots[j] if j < len(legacy_slots) else "practical"
                        final_questions[j] = get_slot_fallback_question(fallback_slot_key, active_role)

        details = [
            InterviewQuestion(
                index=idx + 1,
                text=final_questions[idx],
                slot=final_slots[idx],
                category=final_categories[idx],
            )
            for idx in range(5)
        ]

        return QuestionSetResponse(questions=final_questions, details=details)

    async def generate_resume_questions(
        self,
        resume_text: str,
        target_role: Optional[str] = None,
        difficulty: Optional[str] = "Intermediate",
        profession_description: Optional[str] = None,
    ) -> QuestionSetResponse:
        """Generates exactly 5 questions strictly grounded in the candidate's resume text.

        Q1: Introduction / Background
        Q2: Important Resume Skill / Technology
        Q3: Project Implementation + Technical Decisions
        Q4: Project Challenge + How It Was Solved
        Q5: Real-World Problem Solving + Project Differentiation
        """
        cleaned_text = resume_text.strip()
        if len(cleaned_text) < 10:
            raise GroqServiceError("Resume text is empty or too short for resume-based question generation.", 400)

        active_role = (target_role or "Software Engineer").strip()
        active_diff = (difficulty or "Intermediate").strip()
        active_desc = (profession_description or "").strip()[:500]

        prompt = f"""You are an executive interviewer conducting a 5-question resume-based mock interview.
Target Role: {active_role}
Difficulty Level: {active_diff}
{f"Supporting Context: {active_desc}" if active_desc else ""}

CANDIDATE ACTUAL RESUME TEXT:
\"\"\"{cleaned_text}\"\"\"

STRICT FACT-PRESERVATION REQUIREMENTS:
- You must ground questions ONLY in the actual verified facts stated in the candidate's resume text above.
- NEVER invent, extrapolate, or hallucinate:
  * Company names or employers not mentioned in the resume
  * Projects or titles not mentioned in the resume
  * Technologies, libraries, frameworks, or tools not mentioned in the resume
  * Specific metrics, percentages, revenue figures, or team sizes not mentioned in the resume
- If the resume is sparse or has limited details: Ask safe, open-ended questions based on whatever is provided without assuming or inventing details.

Slot Architecture (Generate exactly 5 questions):
1. "slot1_intro": Introduction & Background overview based on candidate's stated background.
2. "slot2_skill": In-depth inquiry on an important verified skill/technology explicitly found in their resume.
3. "slot3_implementation": Practical technical decisions and implementation details from a project or role mentioned in their resume.
4. "slot4_challenge": A difficult technical challenge, bottleneck, or tradeoff encountered in their documented work and how they overcame it.
5. "slot5_differentiation": Real-world problem solving, engineering philosophy, and measurable outcomes in their field.

Guardrails:
- Target 18–35 words per question (max 45 words).
- Questions must be natural and conversational for verbal response in 2–3 minutes.

Return JSON:
{{
  "slot1_intro": "question text",
  "slot2_skill": "question text",
  "slot3_implementation": "question text",
  "slot4_challenge": "question text",
  "slot5_differentiation": "question text"
}}"""

        client = self._get_client()
        raw_result: Optional[Dict[str, Any]] = None

        try:
            logger.info("Generating resume questions with Groq model %s for role %s", GROQ_CHAT_MODEL, active_role)
            response = client.chat.completions.create(
                model=GROQ_CHAT_MODEL,
                messages=[
                    {"role": "system", "content": "You are a senior technical interviewer. Reply with JSON only. Never hallucinate facts."},
                    {"role": "user", "content": prompt},
                ],
                response_format={"type": "json_object"},
                temperature=0.2,
            )
            content = response.choices[0].message.content or ""
            raw_result = safe_parse_json(content)
        except Exception as err:
            logger.warning("Groq resume question generation API error: %s", str(err))
            raw_result = None

        resume_slots = [
            ("slot1_intro", "introduction", "Introduction & Background",
             "Could you introduce yourself, provide an overview of your professional background, and share what interests you about this role?"),
            ("slot2_skill", "resume_skill", "Key Skill & Technology",
             f"Drawing from the core skills highlighted in your background, how have you applied those technologies to build reliable solutions?"),
            ("slot3_implementation", "project_implementation", "Project Architecture & Decisions",
             "Reflecting on a key project from your experience, what major architectural decisions and implementation choices did you prioritize?"),
            ("slot4_challenge", "project_challenge", "Project Challenge & Resolution",
             "What was one of the most demanding technical challenges or bottlenecks you encountered in that work, and how did you resolve it?"),
            ("slot5_differentiation", "problem_solving_differentiation", "Problem Solving & Differentiation",
             "When solving complex problems in your domain, what principles guide your engineering approach to deliver high-quality outcomes?"),
        ]

        final_questions: List[str] = []
        details: List[InterviewQuestion] = []
        parsed = raw_result or {}

        for idx, (json_key, slot_name, label, fallback_q) in enumerate(resume_slots):
            raw_val = parsed.get(json_key) or parsed.get(slot_name) or parsed.get(f"q{idx + 1}")
            q = str(raw_val).strip() if raw_val else ""
            words = q.split()
            if not q or len(words) < 3 or len(words) > 55 or is_overloaded_compound_question(q):
                q = fallback_q
            final_questions.append(q)
            details.append(InterviewQuestion(index=idx + 1, text=q, slot=slot_name, category=label))

        return QuestionSetResponse(questions=final_questions, details=details)

    async def _generate_model_answer_for_question(
        self, role: str, difficulty: str, question: str
    ) -> str:
        """Generates a concise model answer for a question when no candidate answer was provided."""
        fallback = (
            f"When answering this question as a {role}, clearly explain your technical approach, "
            f"mention relevant methodologies or best practices, and summarize the key outcome or impact."
        )
        prompt = f"""Role: {role}
Difficulty: {difficulty}
Interview Question: "{question}"

Generate a strong, concise model answer to this interview question.
Requirements:
- Keep the Better Answer concise: aim for 50–100 words and NEVER exceed 120 words.
- Write it as a natural spoken response (approx. 30–45 seconds to speak aloud).
- Do not invent candidate-specific facts (companies, years, projects, degrees).
- For behavioral questions, use neutral or generic wording.

Return JSON:
{{
  "betterAnswer": "Concise spoken model answer (50–100 words, max 120 words)."
}}"""
        try:
            client = self._get_client()
            response = client.chat.completions.create(
                model=GROQ_CHAT_MODEL,
                messages=[
                    {
                        "role": "system",
                        "content": "You are an expert interview coach. Reply with JSON only.",
                    },
                    {"role": "user", "content": prompt},
                ],
                response_format={"type": "json_object"},
                temperature=0.2,
            )
            content = response.choices[0].message.content or ""
            raw = safe_parse_json(content)
            better = clean_better_answer(extract_better_answer(raw)) if raw else ""
            return better or fallback
        except Exception as err:
            logger.warning("Model answer generation for empty answer fell back: %s", err)
            return fallback

    async def evaluate_answer(
        self,
        role: str,
        difficulty: str,
        question: str,
        transcript: str,
        question_slot: Optional[str] = None,
        interview_mode: Optional[str] = None,
        resume_context: Optional[str] = None,
    ) -> AnswerEvaluationResponse:
        """Evaluates one candidate answer transcript across six scoring categories (0-100),

        returning grounded strengths, missing points, actionable improvements, interviewer verdict, and model answer.
        """
        active_role = role.strip() or "Software Engineer"
        active_diff = difficulty.strip() or "Intermediate"
        clean_q = question.strip()
        clean_ans = transcript.strip()

        if not clean_q:
            raise GroqServiceError("Question must not be empty.", 400)

        # Deterministic validation layer before calling normal Groq evaluation
        if not is_substantive_transcript(clean_ans):
            logger.info("Non-substantive transcript detected: '%s'. Applying deterministic zero-score guard.", clean_ans)
            better_ans = await self._generate_model_answer_for_question(active_role, active_diff, clean_q)
            return AnswerEvaluationResponse(
                scores=EvaluationScores(
                    englishQuality=0,
                    grammar=0,
                    sentenceFormation=0,
                    clarity=0,
                    relevance=0,
                    answerQuality=0,
                ),
                strengths=["No substantive answer was provided."],
                improvements=["Please speak clearly and provide an answer directly addressing the question with relevant details."],
                betterAnswer=better_ans,
                answerScore=0,
                verdict="No substantive spoken response was detected for this question.",
                missingPoints=["Direct technical answer and structured explanation."],
                detectedKeywords=[],
            )

        context_block = ""
        if (interview_mode == "resume_based" or resume_context) and resume_context:
            context_block = f"\nCandidate Resume Excerpt / Context:\n\"\"\"{resume_context.strip()[:2000]}\"\"\"\n"

        prompt = f"""You are a senior technical interviewer evaluating a candidate's spoken response.
Target Role: {active_role}
Difficulty Level: {active_diff}
Interview Question: "{clean_q}"
{f"Interview Mode: {interview_mode}" if interview_mode else ""}{context_block}
Candidate Actual Spoken Answer Transcript:
\"\"\"{clean_ans}\"\"\"

EVALUATION CRITERIA (Assign an integer score 0–100 for each of the 6 dimensions):
1. englishQuality: Fluency, vocabulary richness, diction, and natural English expression.
2. grammar: Grammatical precision, verb tenses, subject-verb agreement, and phrasing correctness.
3. sentenceFormation: Structural cohesion, proper transition of thoughts, avoidance of fragmented speech.
4. clarity: Directness, logical progression, lucidity, and conciseness in conveying technical ideas.
5. relevance: How specifically and accurately the answer targets the interview question asked.
6. answerQuality: Technical depth, domain correctness, concrete engineering concepts, and substantive merit.

STRICT GROUNDING & FAIRNESS RULES:
- Ground your evaluation SOLELY on what the candidate actually stated in the transcript above.
- NEVER invent, hallucinate, or assume projects, tools, frameworks, metrics, or experiences not present in the transcript.
- Recognize verified concepts, technologies, tools, and methodologies mentioned in the transcript and list them in "detectedKeywords".
- In "strengths": Explicitly cite what the candidate did well and quote/reference the specific points or technologies they mentioned.
- In "missingPoints": Name 1–3 concrete technical concepts, best practices, or architectural nuances that would be expected for a {active_diff} {active_role} on this question, but were omitted.
- In "improvements": Give 2–3 actionable, practical suggestions on how the candidate can elevate their response.
- In "verdict": Provide a concise 1–2 sentence professional interviewer summary of the response.
- In "betterAnswer": Provide a high-yield, spoken model answer (50–100 words, max 120 words) tailored to the exact question.

Return JSON strictly adhering to this format:
{{
  "englishQuality": 0,
  "grammar": 0,
  "sentenceFormation": 0,
  "clarity": 0,
  "relevance": 0,
  "answerQuality": 0,
  "strengths": [
    "Specific strength referencing candidate's actual points..."
  ],
  "improvements": [
    "Actionable suggestion to elevate the answer..."
  ],
  "missingPoints": [
    "Key concept or depth that was omitted..."
  ],
  "detectedKeywords": [
    "technology or concept mentioned"
  ],
  "verdict": "1-2 sentence interviewer evaluation verdict.",
  "betterAnswer": "Concise spoken model answer (50-100 words, max 120 words)."
}}"""

        client = self._get_client()
        raw: Optional[Dict[str, Any]] = None
        rate_limit_encountered = False

        for model_name in GROQ_EVALUATION_MODELS:
            try:
                logger.info("Evaluating answer with Groq model %s", model_name)
                response = client.chat.completions.create(
                    model=model_name,
                    messages=[
                        {
                            "role": "system",
                            "content": (
                                "You are an expert, objective, and fair interview coach. Reply with JSON only. "
                                "Evaluate strictly the candidate's actual answer text; never speculate about personality, "
                                "emotions, honesty, tone, or confidence."
                            ),
                        },
                        {"role": "user", "content": prompt},
                    ],
                    response_format={"type": "json_object"},
                    temperature=0.1,
                )
                content = response.choices[0].message.content or ""
                raw = safe_parse_json(content)
                if not raw:
                    logger.warning("Unreadable response from Groq model %s; trying next fallback", model_name)
                    continue
                # Successful evaluation response obtained
                break
            except RateLimitError as err:
                rate_limit_encountered = True
                logger.warning(
                    "Groq RateLimitError on model '%s'. Cascading to next fallback model: %s",
                    model_name,
                    str(err),
                )
                continue
            except (NotFoundError, APIStatusError) as err:
                status_code = getattr(err, "status_code", None)
                if status_code in (404, 429, 502, 503):
                    if status_code == 429:
                        rate_limit_encountered = True
                    logger.warning(
                        "Groq API status %s on model '%s'. Cascading to next fallback: %s",
                        status_code,
                        model_name,
                        str(err),
                    )
                    continue
                logger.error("Non-recoverable Groq API error on model '%s': %s", model_name, str(err))
                raise GroqServiceError("Answer evaluation failed. Please try again.", 502)
            except GroqServiceError:
                raise
            except Exception as err:
                logger.error("Groq answer evaluation error on model '%s': %s", model_name, str(err))
                raise GroqServiceError("Answer evaluation failed. Please try again.", 502)

        if not raw:
            if rate_limit_encountered:
                logger.error("All Groq evaluation fallback models failed due to rate limits.")
                raise GroqServiceError(
                    "AI evaluation is temporarily rate-limited. Please wait a moment and try again.",
                    429,
                )
            raise GroqServiceError("The AI returned an unreadable response. Please try again.", 502)

        scores = normalize_scores(raw)
        strengths = extract_list(raw, ["strengths", "strength", "keyStrengths", "positives"], max_items=4)
        improvements = extract_list(raw, ["improvements", "improvement", "areasForImprovement", "weaknesses"], max_items=4)
        missing_points = extract_list(raw, ["missingPoints", "missing_points", "omittedPoints", "gaps"], max_items=3)
        detected_keywords = extract_list(raw, ["detectedKeywords", "detected_keywords", "keywords", "technologies"], max_items=6)
        verdict = str(raw.get("verdict") or raw.get("verdictText") or raw.get("summary") or "").strip()
        better_raw = extract_better_answer(raw)
        better_ans = clean_better_answer(better_raw)

        # Calculate average of the 6 categories
        score_vals = [
            scores.englishQuality, scores.grammar, scores.sentenceFormation,
            scores.clarity, scores.relevance, scores.answerQuality
        ]
        answer_score = round(sum(score_vals) / len(score_vals))

        return AnswerEvaluationResponse(
            scores=scores,
            strengths=strengths if strengths else ["Addressed the core intent of the question."],
            improvements=improvements if improvements else ["Provide more detailed technical and architectural depth."],
            betterAnswer=better_ans,
            answerScore=answer_score,
            verdict=verdict if verdict else "Response evaluated across core technical and communication dimensions.",
            missingPoints=missing_points if missing_points else [],
            detectedKeywords=detected_keywords if detected_keywords else [],
        )

    async def generate_final_report(
        self,
        role: str,
        difficulty: str,
        answers: List[AnswerRecordInput],
    ) -> FinalReportResponse:
        """Generates the final performance report, computing deterministic score averages and Groq summary."""
        active_role = role.strip() or "Software Engineer"
        active_diff = difficulty.strip() or "Intermediate"

        evaluated = [
            a for a in answers
            if a.status != "skipped" and a.scores and len(a.scores) > 0
        ]

        # If all questions skipped, return immediately without calling AI
        if not evaluated:
            return FinalReportResponse(
                overallScore=None,
                categoryScores=None,
                overallStrengths=[],
                overallImprovements=[],
                nextSteps=["Complete and submit at least one interview question to receive evaluated performance feedback."],
                summary="All interview questions were skipped. No evaluable answers were provided.",
                allSkipped=True,
            )

        # Deterministic scoring: category score = mean across evaluated answers
        normalized_scores_list = [normalize_scores(a.scores) for a in evaluated]
        category_scores: Dict[str, int] = {}

        for cat in SCORE_CATEGORY_KEYS:
            vals = [getattr(s, cat) for s in normalized_scores_list]
            category_scores[cat] = round(sum(vals) / len(vals))

        # Overall score = mean of per-answer average scores
        per_answer_means = [
            round(
                sum([s.englishQuality, s.grammar, s.sentenceFormation, s.clarity, s.relevance, s.answerQuality]) / 6.0
            )
            for s in normalized_scores_list
        ]
        overall_score = round(sum(per_answer_means) / len(per_answer_means))

        # AI Call for summary, strengths, improvements, nextSteps
        client = self._get_client()
        skipped_count = len(answers) - len(evaluated)
        skipped_note = (
            f"\nCandidate Note: {skipped_count} of {len(answers)} question(s) were skipped. "
            f"Evaluate performance strictly from the {len(evaluated)} answered question(s); "
            f"do not penalize or deduct points for skipped questions."
            if skipped_count > 0 else ""
        )

        qa_summary_lines = []
        for i, a in enumerate(evaluated):
            transcript_snippet = (a.transcript or "").strip()[:400]
            verdict_note = f"\nVerdict: {a.verdict}" if a.verdict else ""
            strengths_note = f"\nStrengths: {', '.join(a.strengths[:2])}" if a.strengths else ""
            improvements_note = f"\nImprovements: {', '.join(a.improvements[:2])}" if a.improvements else ""
            qa_summary_lines.append(
                f"Question {i + 1}: {a.question}\n"
                f"Answer: {transcript_snippet}\n"
                f"Scores: {json.dumps(a.scores)}{verdict_note}{strengths_note}{improvements_note}"
            )
        qa_summary_text = "\n\n".join(qa_summary_lines)

        prompt = f"""Role: {active_role}
Difficulty: {active_diff}
Overall Computed Score: {overall_score}/100{skipped_note}

Candidate Evaluated Answers across the 5 Interview Questions:
{qa_summary_text}

Generate an executive, personalized final performance report for this mock interview session.
Requirements:
- "summary": A cohesive 3–5 sentence executive summary of candidate strengths, technical depth, and communication style across all questions. Reference the actual technologies/topics discussed.
- "overallVerdict": A 1–2 sentence hiring/readiness verdict (e.g. "Demonstrates strong foundation in {active_role} principles with clear verbal articulation, ready for technical screening.").
- "overallStrengths": 3–4 high-impact strengths evidenced across the interview.
- "overallImprovements": 3–4 high-priority technical or communication areas to focus on.
- "nextSteps": 3–4 practical, actionable preparation steps for upcoming real interviews.

Return JSON:
{{
  "overallStrengths": ["..."],
  "overallImprovements": ["..."],
  "nextSteps": ["..."],
  "summary": "...",
  "overallVerdict": "..."
}}"""

        try:
            logger.info("Generating final report with Groq model %s", GROQ_CHAT_MODEL)
            response = client.chat.completions.create(
                model=GROQ_CHAT_MODEL,
                messages=[
                    {
                        "role": "system",
                        "content": (
                            "You are an executive interview coach writing a concise performance report. Reply with JSON only. "
                            "Comment only on answer content and communication; never on personality, emotions, honesty or confidence."
                        ),
                    },
                    {"role": "user", "content": prompt},
                ],
                response_format={"type": "json_object"},
                temperature=0.2,
            )
            content = response.choices[0].message.content or ""
            raw = safe_parse_json(content) or {}
        except Exception as err:
            logger.error("Groq final report generation error: %s", str(err))
            raw = {}

        return FinalReportResponse(
            overallScore=overall_score,
            categoryScores=category_scores,
            overallStrengths=_to_clean_list(raw.get("overallStrengths"), 4),
            overallImprovements=_to_clean_list(raw.get("overallImprovements"), 4),
            nextSteps=_to_clean_list(raw.get("nextSteps"), 4),
            summary=str(raw.get("summary") or "").strip(),
            overallVerdict=str(raw.get("overallVerdict") or "").strip() or None,
            allSkipped=False,
        )


_groq_interview_service: Optional[GroqInterviewService] = None


def get_groq_interview_service() -> GroqInterviewService:
    """Singleton getter for GroqInterviewService."""
    global _groq_interview_service
    if _groq_interview_service is None:
        _groq_interview_service = GroqInterviewService()
    return _groq_interview_service
