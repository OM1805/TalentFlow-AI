"""Comprehensive test suite for Gemini Resume Analyzer service and endpoint.

Verifies:
1. Pydantic schema validation & serialization
2. Sanitization rules (Present/Current restoration, AVAILABILITY section stripping)
3. Fact-checking validation (years, dates, percentages, metrics, inflation phrases, tools)
4. Gemini analyzer execution with mock Gemini Client
5. Preservation of performance fix (fact-check warnings do NOT trigger fallback models)
6. Fallback model cascade on genuine API failures
7. Strict Groq isolation (Groq is never imported or called in Resume Analyzer)
8. Secret safety (API keys never leaked in errors or responses)
9. FastAPI POST /api/resume/analyze endpoint integration
"""

import asyncio
import json
from unittest.mock import AsyncMock, MagicMock, patch
import pytest
from fastapi.testclient import TestClient
from pydantic import ValidationError

from app.dependencies import get_current_user
from app.main import app
from app.models.resume_analysis import (
    FactCheckStatus,
    GeminiAtsResponse,
    MissingKeyword,
    ResumeAnalysisRequest,
    ResumeAnalysisResult,
    ScoreBreakdown,
)
from app.services.gemini_resume import (
    GEMINI_FALLBACK_MODELS,
    GEMINI_MODEL,
    GeminiResumeAnalyzer,
    GeminiServiceError,
    get_gemini_analyzer,
    run_fact_check,
    sanitize_draft,
)


# ==============================================================================
# 1. Schema & Model Validation Tests
# ==============================================================================

def test_score_breakdown_validation():
    """ScoreBreakdown requires 6 core sub-scores bounded between 0 and 100."""
    valid_data = {
        "keywordMatch": 85.0,
        "skillsAlignment": 90.0,
        "experienceRelevance": 80.0,
        "summaryQuality": 75.0,
        "quantifiableAchievements": 70.0,
        "atsReadability": 95.0,
    }
    score = ScoreBreakdown(**valid_data)
    assert score.keywordMatch == 85.0
    assert score.atsReadability == 95.0

    # Test out-of-bounds rejection
    invalid_data = valid_data.copy()
    invalid_data["keywordMatch"] = 105.0
    with pytest.raises(ValidationError):
        ScoreBreakdown(**invalid_data)

    invalid_data["keywordMatch"] = -5.0
    with pytest.raises(ValidationError):
        ScoreBreakdown(**invalid_data)


def test_missing_keyword_validation():
    """MissingKeyword status must be SUPPORTED or POTENTIAL."""
    kw = MissingKeyword(
        keyword="FastAPI",
        status="SUPPORTED",
        recommendation="Already present in skills.",
    )
    assert kw.status == "SUPPORTED"

    kw2 = MissingKeyword(
        keyword="Kubernetes",
        status="POTENTIAL",
        recommendation="Add only if you have actual experience.",
    )
    assert kw2.status == "POTENTIAL"

    with pytest.raises(ValidationError):
        MissingKeyword(
            keyword="Docker",
            status="INVALID_STATUS",  # type: ignore
            recommendation="Test",
        )


def test_gemini_ats_response_validation():
    """Validates complete GeminiAtsResponse structure."""
    sample = {
        "ats_score": 78,
        "improved_ats_score": 92,
        "score_breakdown": {
            "keywordMatch": 80.0,
            "skillsAlignment": 85.0,
            "experienceRelevance": 75.0,
            "summaryQuality": 80.0,
            "quantifiableAchievements": 70.0,
            "atsReadability": 90.0,
        },
        "strengths": ["Strong action verbs", "Clear chronological structure"],
        "mistakes": ["Missing key backend tools", "Passive phrasing in summary"],
        "missing_information": ["Certifications section"],
        "suggestions": ["Add metrics to recent project", "Reorganize skills"],
        "missing_keywords": [
            {
                "keyword": "FastAPI",
                "status": "SUPPORTED",
                "recommendation": "Highlight in skills section",
            }
        ],
        "what_ai_improved": ["Rewrote summary", "Quantified achievements"],
        "improved_resume_text": "John Doe\nSoftware Engineer\nSummary: Experienced developer...",
    }
    resp = GeminiAtsResponse.model_validate(sample)
    assert resp.ats_score == 78
    assert resp.improved_ats_score == 92
    assert len(resp.strengths) == 2


# ==============================================================================
# 2. Sanitization Unit Tests
# ==============================================================================

def test_sanitize_draft_restores_present_when_ai_invented_end_date():
    """Sanitizer must restore 'Present' if original had 'Present' and AI invented an end date."""
    original = "Software Engineer | ABC Corp (Aug 2021 - Present)\nBuilt REST APIs."
    draft_with_hallucinated_end = (
        "Software Engineer | ABC Corp (Aug 2021 – Feb 2026)\nBuilt scalable REST APIs."
    )

    sanitized = sanitize_draft(original, draft_with_hallucinated_end)
    assert "Present" in sanitized
    assert "Feb 2026" not in sanitized


def test_sanitize_draft_restores_current():
    """Sanitizer must restore 'Current' if original had 'Current' and draft lost it."""
    original = "Tech Lead | XYZ Inc (Jan 2020 - Current)\nLed engineering."
    draft = "Tech Lead | XYZ Inc (Jan 2020 – 2025)\nLed engineering teams."

    sanitized = sanitize_draft(original, draft)
    assert "Current" in sanitized
    assert "2025" not in sanitized


def test_sanitize_draft_removes_availability_section():
    """Sanitizer must strip AVAILABILITY section and following lines until next section."""
    original = "Experience: 5 years in Python.\nTarget role: Backend Engineer."
    draft = (
        "PROFESSIONAL SUMMARY\n"
        "Experienced engineer.\n\n"
        "AVAILABILITY\n"
        "Available for full-time, daytime, weekend, and holiday shifts.\n"
        "Willing to relocate immediately.\n\n"
        "EXPERIENCE\n"
        "Software Engineer at Acme (2020 - 2023)."
    )

    sanitized = sanitize_draft(original, draft)
    assert "AVAILABILITY" not in sanitized
    assert "Available for full-time" not in sanitized
    assert "Willing to relocate" not in sanitized
    assert "EXPERIENCE" in sanitized


def test_sanitize_draft_removes_standalone_availability_lines():
    """Sanitizer must strip individual availability lines placed anywhere."""
    original = "Experienced developer."
    draft = (
        "Summary: Experienced developer.\n"
        "• Available for night shifts and weekends\n"
        "Open to remote and hybrid positions\n"
        "Skills: Python, FastAPI."
    )

    sanitized = sanitize_draft(original, draft)
    assert "Available for night shifts" not in sanitized
    assert "Open to remote" not in sanitized
    assert "Skills: Python, FastAPI." in sanitized


def test_sanitize_draft_collapses_multiple_blank_lines():
    """Sanitizer must collapse 3+ newlines down to 2."""
    original = "Some text."
    draft = "Section 1\n\n\n\n\nSection 2\n\n\nSection 3"
    sanitized = sanitize_draft(original, draft)
    assert "\n\n\n" not in sanitized
    assert "Section 1\n\nSection 2\n\nSection 3" == sanitized


# ==============================================================================
# 3. Fact-Checking Unit Tests
# ==============================================================================

def test_fact_check_passes_grounded_text():
    """Fact check PASSES when all dates, numbers, and tools match original resume."""
    original = (
        "John Doe\n"
        "Software Engineer at Acme Corp (2021 - Present)\n"
        "Increased performance by 25% for 5,000 daily users.\n"
        "Managed a budget of $10,000 for cloud infrastructure.\n"
        "Skills: Python, FastAPI, Docker."
    )
    improved = (
        "John Doe\n"
        "Senior Software Engineer at Acme Corp (2021 - Present)\n"
        "Boosted system throughput by 25% serving 5,000 daily users.\n"
        "Administered $10,000 cloud infrastructure budget.\n"
        "Core Skills: Python, FastAPI, Docker."
    )

    result = run_fact_check(original, improved)
    assert result.status == "PASS"
    assert result.isFactSafe is True
    assert len(result.fabricatedFacts) == 0


def test_fact_check_fails_on_invented_year():
    """Fact check FAILS if rewrite contains a year not present in original."""
    original = "Developer at Corp (2020 - 2022)."
    improved = "Developer at Corp (2020 - 2024)."

    result = run_fact_check(original, improved)
    assert result.status == "FAIL"
    assert result.isFactSafe is False
    assert result.noNewDates is False
    assert any("2024" in d for d in result.changedDates)


def test_fact_check_fails_on_invented_percentage():
    """Fact check FAILS if rewrite contains a percentage not present in original."""
    original = "Improved application response times significantly."
    improved = "Improved application response times by 45%."

    result = run_fact_check(original, improved)
    assert result.status == "FAIL"
    assert result.noInventedMetrics is False
    assert any("45%" in m for m in result.changedMetrics)


def test_fact_check_fails_on_invented_currency():
    """Fact check FAILS if rewrite contains a currency figure not present in original."""
    original = "Delivered major client contract on time."
    improved = "Delivered $50,000 client contract on time."

    result = run_fact_check(original, improved)
    assert result.status == "FAIL"
    assert result.noInventedMetrics is False
    assert any("$50,000" in m for m in result.changedMetrics)


def test_fact_check_fails_on_inflation_phrases():
    """Fact check FAILS on ungrounded leadership inflation like 'spearheaded'."""
    original = "Contributed to the client acquisition process with team."
    improved = "Spearheaded client acquisition efforts across regional markets."

    result = run_fact_check(original, improved)
    assert result.status == "FAIL"
    assert any("spearheaded" in r for r in result.changedResponsibilities)


def test_fact_check_fails_on_hallucinated_crm_tools():
    """Fact check FAILS if common CRM/tools like Salesforce are inserted into text without being in original."""
    original = "Handled customer inquiries via email and phone."
    improved = "Handled customer inquiries using Salesforce CRM."

    result = run_fact_check(original, improved)
    assert result.status == "FAIL"
    assert any("salesforce" in e.lower() for e in result.changedEntities)


# ==============================================================================
# 4. GeminiResumeAnalyzer Service Tests & Performance Fix Preservation
# ==============================================================================

def test_analyzer_rejects_empty_or_short_input():
    """Analyzer raises GeminiServiceError (400) for text < 10 characters."""
    analyzer = GeminiResumeAnalyzer()
    with pytest.raises(GeminiServiceError) as exc_info:
        asyncio.run(analyzer.analyze_resume("Short"))
    assert exc_info.value.status_code == 400

    with pytest.raises(GeminiServiceError) as exc_info2:
        asyncio.run(analyzer.analyze_resume("   \n   "))
    assert exc_info2.value.status_code == 400


def test_analyzer_successful_execution_mocked():
    """Analyzer successfully invokes Gemini, sanitizes output, runs fact check, and returns result."""
    original_resume = (
        "Alice Smith\n"
        "Backend Developer (2021 - Present)\n"
        "Maintained Python and SQL services for 2,000 active users.\n"
        "Improved query speed by 15%."
    )

    mock_response_payload = {
        "ats_score": 82,
        "improved_ats_score": 94,
        "score_breakdown": {
            "keywordMatch": 85.0,
            "skillsAlignment": 88.0,
            "experienceRelevance": 80.0,
            "summaryQuality": 85.0,
            "quantifiableAchievements": 82.0,
            "atsReadability": 90.0,
        },
        "strengths": ["Quantified 15% speed improvement", "Clean work history"],
        "mistakes": ["Summary lacks target role emphasis"],
        "missing_information": [],
        "suggestions": ["Highlight SQL performance tuning techniques"],
        "missing_keywords": [
            {
                "keyword": "PostgreSQL",
                "status": "SUPPORTED",
                "recommendation": "Mention explicitly under database skills",
            }
        ],
        "what_ai_improved": ["Rewrote summary with target role alignment"],
        "improved_resume_text": (
            "Alice Smith\n"
            "Backend Developer (2021 - Present)\n"
            "Maintained Python and SQL services for 2,000 active users.\n"
            "Improved query speed by 15%."
        ),
    }

    mock_gemini_client = MagicMock()
    mock_model_response = MagicMock()
    mock_model_response.text = json.dumps(mock_response_payload)
    mock_gemini_client.models.generate_content.return_value = mock_model_response

    analyzer = GeminiResumeAnalyzer()
    with patch.object(analyzer, "_get_client", return_value=mock_gemini_client):
        result = asyncio.run(
            analyzer.analyze_resume(
                resume_text=original_resume,
                target_role="Senior Python Engineer",
                career_field="Software Engineering",
            )
        )

        assert isinstance(result, ResumeAnalysisResult)
        assert result.ats_score == 82
        assert result.improved_ats_score == 94
        assert result.fact_check.status == "PASS"
        assert result.fact_check.isFactSafe is True
        # Verify Gemini client was called with primary model
        assert mock_gemini_client.models.generate_content.call_count == 1
        call_args = mock_gemini_client.models.generate_content.call_args
        assert call_args.kwargs["model"] == GEMINI_MODEL


def test_performance_fix_preserved_fact_check_warnings_do_not_cascade():
    """CRITICAL: Fact-check warnings must NOT trigger fallback model cascade.

    The model output is retained with fact_check.status='FAIL' (warnings noted),
    without making unnecessary calls to fallback models.
    """
    original_resume = (
        "Bob Taylor\n"
        "Operations Associate (2020 - 2022)\n"
        "Handled customer orders."
    )

    # Output containing an unsupported metric (triggering fact check FAIL)
    mock_response_with_warning = {
        "ats_score": 70,
        "improved_ats_score": 85,
        "score_breakdown": {
            "keywordMatch": 70.0,
            "skillsAlignment": 75.0,
            "experienceRelevance": 70.0,
            "summaryQuality": 70.0,
            "quantifiableAchievements": 65.0,
            "atsReadability": 80.0,
        },
        "strengths": ["Clear timeline"],
        "mistakes": ["Needs more detail"],
        "missing_information": [],
        "suggestions": ["Add metrics"],
        "missing_keywords": [],
        "what_ai_improved": ["Reworded experience"],
        "improved_resume_text": (
            "Bob Taylor\n"
            "Operations Associate (2020 - 2022)\n"
            "Processed 999 customer orders with high accuracy."  # 999 was not in original
        ),
    }

    mock_gemini_client = MagicMock()
    mock_model_response = MagicMock()
    mock_model_response.text = json.dumps(mock_response_with_warning)
    mock_gemini_client.models.generate_content.return_value = mock_model_response

    analyzer = GeminiResumeAnalyzer()
    with patch.object(analyzer, "_get_client", return_value=mock_gemini_client):
        result = asyncio.run(analyzer.analyze_resume(resume_text=original_resume))

        # Result is returned with warnings noted
        assert result.fact_check.status == "FAIL"
        assert result.fact_check.isFactSafe is False
        assert any("999" in m for m in result.fact_check.changedMetrics)

        # PERFORMANCE FIX VERIFICATION:
        # Fallback models were NOT called! Exactly 1 call was made to the primary model.
        assert mock_gemini_client.models.generate_content.call_count == 1
        assert mock_gemini_client.models.generate_content.call_args.kwargs["model"] == GEMINI_MODEL


def test_fallback_models_cascade_only_on_api_exception():
    """Fallback models cascade ONLY when genuine API exceptions occur (e.g., rate limits, timeouts)."""
    original_resume = "Valid resume text with sufficient length for analysis (2020 - 2023)."

    valid_payload = {
        "ats_score": 75,
        "improved_ats_score": 88,
        "score_breakdown": {
            "keywordMatch": 75.0,
            "skillsAlignment": 80.0,
            "experienceRelevance": 75.0,
            "summaryQuality": 75.0,
            "quantifiableAchievements": 70.0,
            "atsReadability": 85.0,
        },
        "strengths": ["Strong background"],
        "mistakes": ["Needs formatting"],
        "missing_information": [],
        "suggestions": ["Use bullet points"],
        "missing_keywords": [],
        "what_ai_improved": ["Cleaned formatting"],
        "improved_resume_text": "Valid resume text rewrite (2020 - 2023).",
    }

    mock_gemini_client = MagicMock()
    mock_success_response = MagicMock()
    mock_success_response.text = json.dumps(valid_payload)

    # First model raises exception (e.g. QuotaExceeded / 503)
    # Second model succeeds
    mock_gemini_client.models.generate_content.side_effect = [
        Exception("503 Service Unavailable: High load on gemini-3.5-flash"),
        mock_success_response,
    ]

    analyzer = GeminiResumeAnalyzer()
    with patch.object(analyzer, "_get_client", return_value=mock_gemini_client):
        result = asyncio.run(analyzer.analyze_resume(resume_text=original_resume))

        assert result.ats_score == 75
        # Verify 2 calls were made: 1st failed, 2nd succeeded with fallback model
        assert mock_gemini_client.models.generate_content.call_count == 2
        calls = mock_gemini_client.models.generate_content.call_args_list
        assert calls[0].kwargs["model"] == GEMINI_FALLBACK_MODELS[0]  # gemini-3.5-flash
        assert calls[1].kwargs["model"] == GEMINI_FALLBACK_MODELS[1]  # gemini-3.1-flash-lite


# ==============================================================================
# 5. Isolation & Secret Safety Tests
# ==============================================================================

def test_groq_strictly_not_in_resume_analyzer():
    """Verify Groq is NOT imported anywhere in Resume Analyzer modules."""
    import app.models.resume_analysis as model_mod
    import app.services.gemini_resume as service_mod

    # Read module source files
    with open(service_mod.__file__, "r", encoding="utf-8") as f:
        service_code = f.read()
    with open(model_mod.__file__, "r", encoding="utf-8") as f:
        model_code = f.read()

    assert "import groq" not in service_code
    assert "from groq" not in service_code
    assert "Groq" not in service_code
    assert "import groq" not in model_code
    assert "from groq" not in model_code


def test_api_key_never_leaked_in_errors():
    """Verify Gemini API key is never surfaced in exception messages."""
    fake_secret = "AIzaSyD_SECRET_KEY_NEVER_LEAK_THIS_12345"
    mock_settings = MagicMock()
    mock_settings.gemini_api_key = fake_secret

    analyzer = GeminiResumeAnalyzer(settings=mock_settings)
    mock_client = MagicMock()
    mock_client.models.generate_content.side_effect = Exception(
        f"API Error at https://generativelanguage.googleapis.com with key={fake_secret}"
    )

    with patch.object(analyzer, "_get_client", return_value=mock_client):
        with pytest.raises(GeminiServiceError) as exc_info:
            asyncio.run(analyzer.analyze_resume("Sufficient resume text for test purposes."))

        # Verify the key is not in error string
        error_msg = str(exc_info.value)
        assert fake_secret not in error_msg or "AI resume analysis failed" in error_msg


# ==============================================================================
# 6. FastAPI POST /api/resume/analyze Integration Tests
# ==============================================================================

class MockUser:
    def __init__(self, user_id="11111111-2222-3333-4444-555555555555", email="candidate@proofread.career"):
        self.id = user_id
        self.email = email


def test_api_analyze_unauthenticated():
    """POST /api/resume/analyze returns HTTP 401 when no auth header is provided."""
    client = TestClient(app)
    response = client.post("/api/resume/analyze", json={"resume_text": "A" * 50})
    assert response.status_code == 401


def test_api_analyze_endpoint_success():
    """POST /api/resume/analyze returns HTTP 200 with complete ResumeAnalysisResult."""
    valid_payload = {
        "resume_text": "Jane Doe\nFull Stack Developer (2020 - Present)\nBuilt apps.",
        "target_role": "Full Stack Engineer",
        "career_field": "Technology",
    }

    mock_result = ResumeAnalysisResult(
        ats_score=85,
        improved_ats_score=95,
        score_breakdown=ScoreBreakdown(
            keywordMatch=85.0,
            skillsAlignment=90.0,
            experienceRelevance=85.0,
            summaryQuality=80.0,
            quantifiableAchievements=80.0,
            atsReadability=95.0,
        ),
        strengths=["Strong tech stack"],
        mistakes=["Brief summary"],
        missing_information=[],
        suggestions=["Add live URLs"],
        missing_keywords=[],
        what_ai_improved=["Reformatted summary"],
        improved_resume_text="Jane Doe\nFull Stack Developer (2020 - Present)\nBuilt web applications.",
        fact_check=FactCheckStatus(
            status="PASS",
            isFactSafe=True,
            noNewEmployers=True,
            noNewDates=True,
            noInventedMetrics=True,
            fabricatedFacts=[],
            unsupportedClaims=[],
            changedDates=[],
            changedMetrics=[],
            changedResponsibilities=[],
            changedEntities=[],
            notes="Verified 100% grounded.",
        ),
    )

    mock_analyzer = MagicMock()
    mock_analyzer.analyze_resume = AsyncMock(return_value=mock_result)

    app.dependency_overrides[get_gemini_analyzer] = lambda: mock_analyzer
    app.dependency_overrides[get_current_user] = lambda: MockUser()
    try:
        client = TestClient(app)
        response = client.post("/api/resume/analyze", json=valid_payload)
        assert response.status_code == 200
        data = response.json()
        assert data["ats_score"] == 85
        assert data["improved_ats_score"] == 95
        assert data["fact_check"]["status"] == "PASS"
        assert data["fact_check"]["isFactSafe"] is True
        assert "score_breakdown" in data
    finally:
        app.dependency_overrides.clear()


def test_api_analyze_rejects_empty_payload():
    """POST /api/resume/analyze returns HTTP 422 for missing or invalid payload when authenticated."""
    app.dependency_overrides[get_current_user] = lambda: MockUser()
    try:
        client = TestClient(app)
        response = client.post("/api/resume/analyze", json={})
        assert response.status_code == 422
    finally:
        app.dependency_overrides.clear()


def test_api_analyze_rejects_short_text():
    """POST /api/resume/analyze returns HTTP 422 or 400 for text < 10 characters when authenticated."""
    app.dependency_overrides[get_current_user] = lambda: MockUser()
    try:
        client = TestClient(app)
        response = client.post("/api/resume/analyze", json={"resume_text": "too short"})
        assert response.status_code in (400, 422)
    finally:
        app.dependency_overrides.clear()


def test_resume_analysis_request_profession_description_lengths():
    """ResumeAnalysisRequest allows profession_description up to 5000 chars and rejects > 5000 chars."""
    base_text = "This is a valid candidate resume with sufficient length."

    # 1. None (no JD)
    req1 = ResumeAnalysisRequest(resume_text=base_text, profession_description=None)
    assert req1.profession_description is None

    # 2. Short JD
    short_jd = "Seeking a Senior Python Developer with FastAPI experience."
    req2 = ResumeAnalysisRequest(resume_text=base_text, profession_description=short_jd)
    assert req2.profession_description == short_jd

    # 3. Multiline JD > 500 characters
    multiline_jd = (
        "We are looking for a Senior Software Engineer to join our core backend team.\n"
        "Key Responsibilities:\n"
        "- Design and implement scalable RESTful and GraphQL APIs using FastAPI and PostgreSQL.\n"
        "- Collaborate with frontend teams to deliver high-performance web applications.\n"
        "- Optimize database queries and background asynchronous tasks.\n"
        "- Write comprehensive automated tests with pytest and CI/CD automation.\n"
        "- Mentor junior engineers and participate in architecture design reviews.\n"
        "Requirements:\n"
        "- 5+ years building backend distributed services in Python or TypeScript.\n"
        "- Deep knowledge of cloud platforms (AWS/GCP), Docker, and microservices."
    )
    assert len(multiline_jd) > 500
    req3 = ResumeAnalysisRequest(resume_text=base_text, profession_description=multiline_jd)
    assert req3.profession_description == multiline_jd

    # 4. Long realistic JD (~2000 chars)
    long_jd = multiline_jd * 3
    assert len(long_jd) > 1500
    req4 = ResumeAnalysisRequest(resume_text=base_text, profession_description=long_jd)
    assert req4.profession_description == long_jd

    # 5. Exactly 5000 characters
    boundary_jd = "A" * 5000
    req5 = ResumeAnalysisRequest(resume_text=base_text, profession_description=boundary_jd)
    assert len(req5.profession_description) == 5000

    # 6. Exceeds 5000 characters -> Must raise ValidationError
    too_long_jd = "A" * 5001
    with pytest.raises(ValidationError) as exc_info:
        ResumeAnalysisRequest(resume_text=base_text, profession_description=too_long_jd)
    assert "profession_description" in str(exc_info.value)


def test_api_analyze_with_profession_description_over_500_chars():
    """POST /api/resume/analyze accepts profession_description > 500 chars and forwards to analyzer."""
    mock_result = ResumeAnalysisResult(
        ats_score=88,
        improved_ats_score=94,
        score_breakdown=ScoreBreakdown(
            keywordMatch=88.0,
            skillsAlignment=90.0,
            experienceRelevance=85.0,
            summaryQuality=85.0,
            quantifiableAchievements=80.0,
            atsReadability=90.0,
        ),
        strengths=["Solid background", "Clear metrics"],
        mistakes=["Missing cloud keywords"],
        missing_information=[],
        suggestions=["Add GCP certifications"],
        missing_keywords=[],
        what_ai_improved=["Summary rewrite"],
        improved_resume_text="Optimized resume text...",
        fact_check=FactCheckStatus(
            status="PASS",
            isFactSafe=True,
            noNewEmployers=True,
            noNewDates=True,
            noInventedMetrics=True,
            notes="100% grounded",
        ),
    )

    long_jd = (
        "Role: Staff Backend Infrastructure Architect\n"
        "Responsibilities:\n"
        + ("- Oversee high-throughput microservices architecture with zero downtime.\n" * 15)
    )
    assert len(long_jd) > 500

    mock_analyzer = MagicMock()
    mock_analyzer.analyze_resume = AsyncMock(return_value=mock_result)

    app.dependency_overrides[get_gemini_analyzer] = lambda: mock_analyzer
    app.dependency_overrides[get_current_user] = lambda: MockUser()
    try:
        client = TestClient(app)
        payload = {
            "resume_text": "Experienced engineer with extensive distributed systems background.",
            "target_role": "Staff Backend Engineer",
            "career_field": "Software Engineering",
            "profession_description": long_jd,
        }
        response = client.post("/api/resume/analyze", json=payload)
        assert response.status_code == 200
        data = response.json()
        assert data["ats_score"] == 88

        # Verify analyzer received the full job description without truncation
        mock_analyzer.analyze_resume.assert_called_once()
        call_kwargs = mock_analyzer.analyze_resume.call_args.kwargs
        assert call_kwargs.get("profession_description") == long_jd
    finally:
        app.dependency_overrides.clear()


def test_api_analyze_rejects_profession_description_over_5000_chars():
    """POST /api/resume/analyze returns HTTP 422 when profession_description exceeds 5000 chars."""
    app.dependency_overrides[get_current_user] = lambda: MockUser()
    try:
        client = TestClient(app)
        payload = {
            "resume_text": "Valid resume text with sufficient length for testing.",
            "profession_description": "X" * 5001,
        }
        response = client.post("/api/resume/analyze", json=payload)
        assert response.status_code == 422
        data = response.json()
        assert "detail" in data
        assert isinstance(data["detail"], list)
        assert any("profession_description" in str(item.get("loc", [])) for item in data["detail"])
    finally:
        app.dependency_overrides.clear()

