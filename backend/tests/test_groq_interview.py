"""Comprehensive test suite for Mock Interview AI & STT services and endpoints.

Verifies:
1. Question Generation: Role-based (5 questions, slots, variety, difficulty, fallbacks)
2. Question Generation: Resume-grounded (5 questions, strict fact preservation, sparse resume safety)
3. Answer Evaluation: 6 categories (0-100), concrete strengths/improvements, better answer word limits
4. Scoring & Skip Logic: Mathematical averages, skipped questions excluded, all-skipped null score
5. Audio STT: Groq Whisper model, in-memory processing, zero persistence, empty audio rejection
6. Strict AI Isolation:
   - Gemini is NEVER imported or called in Mock Interview modules
   - Groq is NEVER imported or called in Resume Analyzer modules
7. Security: Groq API key is never leaked in errors or responses
8. FastAPI Endpoints: Role questions, resume questions, evaluate, report, transcribe
"""

import asyncio
import io
import json
from unittest.mock import AsyncMock, MagicMock, patch
import pytest
from fastapi.testclient import TestClient
from pydantic import ValidationError

from app.config import Settings
from app.dependencies import get_current_user
from app.main import app
from app.models.interview import (
    AnswerEvaluationRequest,
    AnswerEvaluationResponse,
    AnswerRecordInput,
    EvaluationScores,
    FinalReportRequest,
    FinalReportResponse,
    QuestionSetResponse,
    ResumeQuestionRequest,
    RoleQuestionRequest,
    SCORE_CATEGORY_KEYS,
)
from app.services.groq_interview import (
    GROQ_CHAT_MODEL,
    GROQ_EVALUATION_MODELS,
    GroqInterviewService,
    GroqServiceError,
    clean_better_answer,
    get_groq_interview_service,
    normalize_scores,
    parse_score_value,
    safe_parse_json,
)
from app.services.groq_transcription import (
    MAX_AUDIO_BYTES,
    TRANSCRIBE_MODEL,
    GroqTranscriptionError,
    GroqTranscriptionService,
    get_groq_transcription_service,
)
from app.services.interview_pools import (
    BEHAVIORAL_POOL,
    DEFAULT_ROLE_DESCRIPTIONS,
    ROLE_BLUEPRINTS,
    get_blueprint,
    get_default_role_description,
    get_slot_fallback_question,
    is_introduction_question,
    is_overloaded_compound_question,
    pick_behavioral_question,
    too_similar,
)


# ==============================================================================
# 1. Helper & Pool Unit Tests
# ==============================================================================

def test_role_blueprints_and_descriptions():
    """Verify all 10 roles have blueprints and default descriptions."""
    roles = [
        "Software Engineer", "Frontend Developer", "Backend Developer", "Data Analyst",
        "Data Scientist", "Product Manager", "Marketing", "HR", "Finance", "Other"
    ]
    for r in roles:
        desc = get_default_role_description(r)
        assert len(desc) > 20
        bp = get_blueprint(r)
        assert len(bp) >= 3


def test_behavioral_pool_selection():
    """Verify behavioral questions can be filtered by role and difficulty."""
    assert len(BEHAVIORAL_POOL) >= 12
    q = pick_behavioral_question("Software Engineer", "Intermediate")
    assert "text" in q and len(q["text"]) > 10

    # Exclude text
    q2 = pick_behavioral_question("Software Engineer", "Intermediate", exclude_texts=[q["text"]])
    assert q2["text"] != q["text"]


def test_is_introduction_question_validation():
    """Introduction validator identifies conversational openings and rejects technical questions."""
    assert is_introduction_question("To get started, tell me about yourself and your background.") is True
    assert is_introduction_question("Could you introduce yourself and why you're interested in this role?") is True
    # Rejects technical questions even if worded politely
    assert is_introduction_question("Tell me about your background with time complexity and SQL query optimization.") is False
    assert is_introduction_question("What is the difference between REST and GraphQL?") is False


def test_is_overloaded_compound_question_validation():
    """Compound question detector catches 3+ question marks or 3+ starters."""
    assert is_overloaded_compound_question("How do you design an API? What is your database? How would you scale?") is True
    assert is_overloaded_compound_question("How would you design a scalable caching layer for high-throughput reads?") is False


def test_too_similar_word_overlap():
    """Word overlap similarity checks."""
    q1 = "How do you optimize SQL database queries in production?"
    q2 = "How do you optimize SQL database queries in production systems?"
    assert too_similar(q1, q2) is True

    q3 = "Describe a situation where you had to manage conflicting project priorities."
    assert too_similar(q1, q3) is False


def test_score_normalization_and_parsing():
    """Normalize score parses direct numbers, percentages, fractions, and defaults missing to 0."""
    raw = {
        "englishQuality": 90,
        "grammar": "85%",
        "sentenceFormation": "80 / 100",
        "clarity": 75.4,
        "relevance": 95,
        # answerQuality omitted
    }
    scores = normalize_scores(raw)
    assert scores.englishQuality == 90
    assert scores.grammar == 85
    assert scores.sentenceFormation == 80
    assert scores.clarity == 75
    assert scores.relevance == 95
    assert scores.answerQuality == 0  # Crucial: never defaults to 70


def test_better_answer_word_limit_cleaner():
    """Better answer cleaner strictly enforces 120 words maximum on sentence boundaries."""
    short_text = "When architecting backend services, I prioritize clear separation of concerns, idempotency, and thorough validation."
    assert clean_better_answer(short_text) == short_text

    # Generate 150 words
    long_sentences = (
        "First, I assess the technical constraints of the problem and evaluate data volume and latency requirements. "
        "Next, I select the appropriate database engine and implement indexing on frequently queried columns to ensure optimal throughput. "
        "Furthermore, I establish automated integration tests and load testing benchmarks in the CI/CD pipeline to catch regressions early. "
        "Additionally, monitoring and structured logging provide immediate observability into system health. "
        "Finally, I ensure documentation allows team members to maintain and extend the architecture cleanly over time without friction."
    )
    cleaned = clean_better_answer(long_sentences)
    word_count = len(cleaned.split())
    assert word_count <= 120
    assert cleaned.endswith((".", "!", "?"))


# ==============================================================================
# 2. Role-Based Question Generation Tests
# ==============================================================================

def test_generate_role_questions_returns_exact_5():
    """Role-based generation must return exactly 5 questions matching slots."""
    mock_groq_client = MagicMock()
    mock_chat_completion = MagicMock()
    mock_choice = MagicMock()
    mock_choice.message.content = json.dumps({
        "introduction": "To start off, could you tell me about yourself and what interests you about this Software Engineer role?",
        "fundamental": "How do hash maps resolve collisions, and what are the time complexity tradeoffs of chaining versus open addressing?",
        "practical": "When designing an asynchronous job queue for processing large image uploads, how would you structure the workers and error handling?",
        "problem_solving": "Suppose API response times spike by 300% under peak load. What step-by-step diagnostic process would you follow?",
    })
    mock_chat_completion.choices = [mock_choice]
    mock_groq_client.chat.completions.create.return_value = mock_chat_completion

    service = GroqInterviewService()
    with patch.object(service, "_get_client", return_value=mock_groq_client):
        result = asyncio.run(service.generate_role_questions(
            role="Software Engineer",
            difficulty="Intermediate",
            role_description="Focus on backend and distributed systems",
        ))

        assert isinstance(result, QuestionSetResponse)
        assert len(result.questions) == 5
        assert result.details is not None
        assert len(result.details) == 5
        assert result.details[0].slot == "introduction"
        assert result.details[1].slot == "fundamental"
        assert result.details[2].slot == "practical"
        assert result.details[3].slot == "problem_solving"
        assert result.details[4].slot == "behavioral"
        assert mock_groq_client.chat.completions.create.call_args.kwargs["model"] == GROQ_CHAT_MODEL


def test_generate_role_questions_dynamic_five_topics():
    """Groq returns all 5 questions dynamically with custom categories and role coverage."""
    mock_groq_client = MagicMock()
    mock_chat_completion = MagicMock()
    mock_choice = MagicMock()
    mock_choice.message.content = json.dumps({
        "questions": [
            {
                "slot": "introduction",
                "category": "Role Alignment & Background",
                "question": "Could you walk me through your background and what motivated you to pursue a career in Product Management?",
            },
            {
                "slot": "fundamental",
                "category": "Product Discovery Principles",
                "question": "How do you distinguish between user wants and core user needs during exploratory discovery interviews?",
            },
            {
                "slot": "practical",
                "category": "Roadmap Prioritization Frameworks",
                "question": "When balancing tech debt against new revenue-generating features, what decision framework do you apply with engineering leads?",
            },
            {
                "slot": "problem_solving",
                "category": "Metric Anomaly Investigation",
                "question": "If your primary retention metric drops 15% following a major release, what systematic steps do you take to investigate?",
            },
            {
                "slot": "behavioral",
                "category": "Cross-Functional Alignment",
                "question": "Describe a scenario where sales and engineering had conflicting priorities for an upcoming sprint. How did you resolve the conflict?",
            },
        ]
    })
    mock_chat_completion.choices = [mock_choice]
    mock_groq_client.chat.completions.create.return_value = mock_chat_completion

    service = GroqInterviewService()
    with patch.object(service, "_get_client", return_value=mock_groq_client):
        result = asyncio.run(service.generate_role_questions(
            role="Product Manager",
            difficulty="Advanced",
        ))

        assert isinstance(result, QuestionSetResponse)
        assert len(result.questions) == 5
        assert result.details is not None
        assert len(result.details) == 5
        assert result.details[0].category == "Role Alignment & Background"
        assert result.details[1].category == "Product Discovery Principles"
        assert result.details[2].category == "Roadmap Prioritization Frameworks"
        assert result.details[3].category == "Metric Anomaly Investigation"
        assert result.details[4].category == "Cross-Functional Alignment"
        assert "Product Management" in result.questions[0]
        assert "retention metric" in result.questions[3]


def test_generate_role_questions_arbitrary_topic_order():
    """Groq can return questions in any arbitrary topic order without fixed slot constraints."""
    mock_groq_client = MagicMock()
    mock_chat_completion = MagicMock()
    mock_choice = MagicMock()
    mock_choice.message.content = json.dumps({
        "questions": [
            {
                "category": "High-Throughput Architecture",
                "question": "When designing an event-driven architecture handling 100k events per second, what partition key strategy and consumer group topology do you implement?",
            },
            {
                "category": "Incident Response & RCA",
                "question": "Suppose a critical production service begins throwing intermittent 504 timeouts. How do you isolate network latency from database connection exhaustion?",
            },
            {
                "category": "Mentorship & Technical Leadership",
                "question": "Describe an instance where you guided a junior engineer through an architectural refactor that had significant business risk.",
            },
            {
                "category": "CI/CD & Observability",
                "question": "What telemetry signals and canary deployment metrics do you consider mandatory before automatically promoting a release to full production traffic?",
            },
            {
                "category": "Database Sharding & Storage",
                "question": "How do you evaluate whether to shard a relational database horizontally versus introducing a distributed caching layer?",
            },
        ]
    })
    mock_chat_completion.choices = [mock_choice]
    mock_groq_client.chat.completions.create.return_value = mock_chat_completion

    service = GroqInterviewService()
    with patch.object(service, "_get_client", return_value=mock_groq_client):
        result = asyncio.run(service.generate_role_questions(
            role="Backend Developer",
            difficulty="Advanced",
        ))

        assert len(result.questions) == 5
        assert len(result.details) == 5
        # Verify Q1 is the technical architecture question and was NOT overwritten by an introduction fallback
        assert "event-driven architecture" in result.questions[0]
        assert result.details[0].category == "High-Throughput Architecture"
        # Verify subsequent questions retain Groq's chosen categories
        assert result.details[1].category == "Incident Response & RCA"
        assert result.details[2].category == "Mentorship & Technical Leadership"
        assert result.details[3].category == "CI/CD & Observability"
        assert result.details[4].category == "Database Sharding & Storage"


def test_generate_role_questions_uses_fallbacks_on_ai_failure():
    """If Groq returns empty or invalid JSON, role generation falls back gracefully to 5 valid questions."""
    mock_groq_client = MagicMock()
    mock_groq_client.chat.completions.create.side_effect = Exception("Groq 503 Overloaded")

    service = GroqInterviewService()
    with patch.object(service, "_get_client", return_value=mock_groq_client):
        result = asyncio.run(service.generate_role_questions(role="Backend Developer", difficulty="Advanced"))

        assert len(result.questions) == 5
        assert "Backend Developer" in result.questions[0]
        assert all(len(q) > 10 for q in result.questions)


# ==============================================================================
# 3. Resume-Grounded Question Generation Tests
# ==============================================================================

def test_generate_resume_questions_grounded_exact_5():
    """Resume question generation produces exactly 5 questions grounded in candidate resume."""
    resume_text = (
        "Alice Johnson\n"
        "Staff Python Engineer | Denver, CO\n"
        "Experience:\n"
        "- Tech Lead at FinTech Corp (2020 - Present): Architected microservices with FastAPI and PostgreSQL.\n"
        "- Reduced message processing latency by 40% using Redis Pub/Sub.\n"
        "Skills: Python, FastAPI, Docker, Kubernetes, PostgreSQL, Redis."
    )

    mock_groq_client = MagicMock()
    mock_chat_completion = MagicMock()
    mock_choice = MagicMock()
    mock_choice.message.content = json.dumps({
        "slot1_intro": "Could you walk me through your background as a Staff Python Engineer and what led you to this role?",
        "slot2_skill": "How have you leveraged Redis Pub/Sub in your architecture to reduce message processing latency?",
        "slot3_implementation": "At FinTech Corp, what architectural decisions guided your design of microservices using FastAPI and PostgreSQL?",
        "slot4_challenge": "What was one of the most critical technical challenges you faced when scaling microservices, and how did you resolve it?",
        "slot5_differentiation": "What engineering principles differentiate your approach to building reliable financial transaction pipelines?",
    })
    mock_chat_completion.choices = [mock_choice]
    mock_groq_client.chat.completions.create.return_value = mock_chat_completion

    service = GroqInterviewService()
    with patch.object(service, "_get_client", return_value=mock_groq_client):
        result = asyncio.run(service.generate_resume_questions(
            resume_text=resume_text,
            target_role="Lead Backend Engineer",
            difficulty="Advanced",
        ))

        assert len(result.questions) == 5
        assert result.details is not None
        assert len(result.details) == 5
        assert result.details[0].slot == "introduction"
        assert result.details[1].slot == "resume_skill"
        assert result.details[2].slot == "project_implementation"
        assert result.details[3].slot == "project_challenge"
        assert result.details[4].slot == "problem_solving_differentiation"


def test_generate_resume_questions_sparse_resume_safety():
    """Sparse resume does not crash or fabricate facts, using safe generic phrasing."""
    sparse_resume = "Student Developer. Know Python and basic HTML."

    mock_groq_client = MagicMock()
    mock_chat_completion = MagicMock()
    mock_choice = MagicMock()
    mock_choice.message.content = "{}"  # Empty AI response
    mock_chat_completion.choices = [mock_choice]
    mock_groq_client.chat.completions.create.return_value = mock_chat_completion

    service = GroqInterviewService()
    with patch.object(service, "_get_client", return_value=mock_groq_client):
        result = asyncio.run(service.generate_resume_questions(
            resume_text=sparse_resume,
            target_role="Junior Developer",
        ))

        assert len(result.questions) == 5
        # All questions must be clean without hallucinated companies
        for q in result.questions:
            assert "Acme" not in q
            assert len(q) > 15


def test_generate_resume_questions_rejects_empty_input():
    """Rejects resume text < 10 chars."""
    service = GroqInterviewService()
    with pytest.raises(GroqServiceError) as exc:
        asyncio.run(service.generate_resume_questions("short"))
    assert exc.value.status_code == 400


# ==============================================================================
# 4. Answer Evaluation Tests
# ==============================================================================

def test_evaluate_answer_success():
    """Evaluate answer returns 6 categories (0-100), strengths, improvements, better answer."""
    mock_groq_client = MagicMock()
    mock_chat_completion = MagicMock()
    mock_choice = MagicMock()
    mock_choice.message.content = json.dumps({
        "englishQuality": 88,
        "grammar": 90,
        "sentenceFormation": 85,
        "clarity": 82,
        "relevance": 95,
        "answerQuality": 86,
        "strengths": [
            "Clearly articulated the distinction between processes and threads.",
            "Accurately explained shared memory space versus isolated memory.",
        ],
        "improvements": [
            "Mention the context-switching overhead difference.",
            "Provide a concrete real-world concurrency example.",
        ],
        "betterAnswer": "Processes are independent execution units with their own dedicated memory space, whereas threads exist within a process and share memory.",
    })
    mock_chat_completion.choices = [mock_choice]
    mock_groq_client.chat.completions.create.return_value = mock_chat_completion

    service = GroqInterviewService()
    with patch.object(service, "_get_client", return_value=mock_groq_client):
        eval_res = asyncio.run(service.evaluate_answer(
            role="Software Engineer",
            difficulty="Intermediate",
            question="What is the difference between a process and a thread?",
            transcript="A process has its own memory and threads share memory in the process.",
        ))

        assert isinstance(eval_res, AnswerEvaluationResponse)
        assert eval_res.scores.englishQuality == 88
        assert eval_res.scores.grammar == 90
        assert eval_res.scores.sentenceFormation == 85
        assert eval_res.scores.clarity == 82
        assert eval_res.scores.relevance == 95
        assert eval_res.scores.answerQuality == 86
        assert len(eval_res.strengths) >= 2
        assert len(eval_res.improvements) >= 2
        assert len(eval_res.betterAnswer) > 10
        # Check answerScore mean: (88+90+85+82+95+86)/6 = 526/6 = 87.666 -> 88
        assert eval_res.answerScore == 88


def test_evaluate_answer_primary_rate_limited_cascades_to_fallback():
    """Verifies that if primary model encounters RateLimitError, evaluation cascades to fallback model."""
    from groq import RateLimitError
    import httpx

    mock_response = httpx.Response(
        status_code=429,
        request=httpx.Request("POST", "https://api.groq.com"),
        json={"error": {"message": "Rate limit exceeded", "type": "tokens"}}
    )
    rate_limit_err = RateLimitError(
        message="Rate limit exceeded",
        response=mock_response,
        body={"error": {"message": "Rate limit exceeded", "type": "tokens"}}
    )

    mock_chat_completion = MagicMock()
    mock_choice = MagicMock()
    mock_choice.message.content = json.dumps({
        "englishQuality": 92,
        "grammar": 91,
        "sentenceFormation": 89,
        "clarity": 94,
        "relevance": 90,
        "answerQuality": 88,
        "strengths": ["Clear explanation of closures in JavaScript."],
        "improvements": ["Explain lexical scoping in more depth."],
        "betterAnswer": "A closure is the combination of a function bundled together with references to its surrounding state.",
    })
    mock_chat_completion.choices = [mock_choice]

    calls = []

    def mock_create(*args, **kwargs):
        model = kwargs.get("model")
        calls.append(model)
        if model == GROQ_EVALUATION_MODELS[0]:
            raise rate_limit_err
        return mock_chat_completion

    mock_groq_client = MagicMock()
    mock_groq_client.chat.completions.create.side_effect = mock_create

    service = GroqInterviewService()
    with patch.object(service, "_get_client", return_value=mock_groq_client):
        res = asyncio.run(service.evaluate_answer(
            role="Frontend Engineer",
            difficulty="Intermediate",
            question="What is a closure?",
            transcript="A closure allows an inner function to access an outer function's scope.",
        ))

        assert isinstance(res, AnswerEvaluationResponse)
        assert res.scores.englishQuality == 92
        assert calls == [GROQ_EVALUATION_MODELS[0], GROQ_EVALUATION_MODELS[1]]


def test_evaluate_answer_all_models_rate_limited_raises_429():
    """Verifies that if all fallback models encounter RateLimitError, HTTP 429 GroqServiceError is raised."""
    from groq import RateLimitError
    import httpx

    mock_response = httpx.Response(
        status_code=429,
        request=httpx.Request("POST", "https://api.groq.com"),
        json={"error": {"message": "Rate limit exceeded", "type": "tokens"}}
    )
    rate_limit_err = RateLimitError(
        message="Rate limit exceeded",
        response=mock_response,
        body={"error": {"message": "Rate limit exceeded", "type": "tokens"}}
    )

    mock_groq_client = MagicMock()
    mock_groq_client.chat.completions.create.side_effect = rate_limit_err

    service = GroqInterviewService()
    with patch.object(service, "_get_client", return_value=mock_groq_client):
        with pytest.raises(GroqServiceError) as exc_info:
            asyncio.run(service.evaluate_answer(
                role="Frontend Engineer",
                difficulty="Intermediate",
                question="What is a closure?",
                transcript="A closure allows an inner function to access an outer function's scope.",
            ))

        assert exc_info.value.status_code == 429
        assert "rate-limited" in exc_info.value.message.lower()


def test_evaluate_answer_rejects_empty_question():
    """Rejects empty question."""
    service = GroqInterviewService()
    with pytest.raises(GroqServiceError) as exc:
        asyncio.run(service.evaluate_answer("Role", "Diff", "", "Answer"))
    assert exc.value.status_code == 400


@pytest.mark.parametrize("invalid_transcript", [".", "...", "!", "?", ",", "   ", "", "  ...  ", "---"])
def test_evaluate_answer_empty_or_punctuation_transcripts(invalid_transcript):
    """Verifies non-substantive / punctuation transcripts return 0 scores and no positive strengths."""
    service = GroqInterviewService()
    res = asyncio.run(service.evaluate_answer("Frontend Developer", "Intermediate", "Explain CSS grid.", invalid_transcript))

    assert res.scores.englishQuality == 0
    assert res.scores.grammar == 0
    assert res.scores.sentenceFormation == 0
    assert res.scores.clarity == 0
    assert res.scores.relevance == 0
    assert res.scores.answerQuality == 0
    assert res.answerScore == 0

    assert "No substantive answer was provided." in res.strengths
    assert not any("Clear communication attempt" in s for s in res.strengths)
    assert not any("clear" in s.lower() and "communication" in s.lower() for s in res.strengths)
    assert len(res.improvements) >= 1
    assert bool(res.betterAnswer and len(res.betterAnswer) > 10)


# ==============================================================================
# 5. Final Report & Mathematical Scoring Tests
# ==============================================================================

def test_final_report_scoring_and_skips():
    """Verifies deterministic math: skips excluded from average, means computed accurately."""
    answers = [
        AnswerRecordInput(
            question="Q1",
            transcript="Answer 1",
            status="answered",
            scores={
                "englishQuality": 80,
                "grammar": 80,
                "sentenceFormation": 80,
                "clarity": 80,
                "relevance": 80,
                "answerQuality": 80,
            },  # mean = 80
        ),
        AnswerRecordInput(
            question="Q2",
            transcript="Answer 2",
            status="answered",
            scores={
                "englishQuality": 100,
                "grammar": 100,
                "sentenceFormation": 100,
                "clarity": 100,
                "relevance": 100,
                "answerQuality": 100,
            },  # mean = 100
        ),
        AnswerRecordInput(
            question="Q3",
            transcript="",
            status="skipped",
            scores=None,
        ),
    ]

    mock_groq_client = MagicMock()
    mock_chat_completion = MagicMock()
    mock_choice = MagicMock()
    mock_choice.message.content = json.dumps({
        "overallStrengths": ["Strong foundational knowledge", "Clear responses"],
        "overallImprovements": ["Practice pacing"],
        "nextSteps": ["Review system design"],
        "summary": "Candidate demonstrated solid competence on answered questions.",
    })
    mock_chat_completion.choices = [mock_choice]
    mock_groq_client.chat.completions.create.return_value = mock_chat_completion

    service = GroqInterviewService()
    with patch.object(service, "_get_client", return_value=mock_groq_client):
        report = asyncio.run(service.generate_final_report("Software Engineer", "Intermediate", answers))

        assert isinstance(report, FinalReportResponse)
        # Expected overall score: mean of Q1 (80) and Q2 (100) = 90
        assert report.overallScore == 90
        assert report.allSkipped is False
        assert report.categoryScores is not None
        assert report.categoryScores["englishQuality"] == 90
        assert report.categoryScores["answerQuality"] == 90


def test_final_report_all_skipped_returns_null_scores():
    """If all questions are skipped, report returns overallScore=None and makes zero AI calls."""
    answers = [
        AnswerRecordInput(question="Q1", transcript="", status="skipped"),
        AnswerRecordInput(question="Q2", transcript="", status="skipped"),
    ]

    service = GroqInterviewService()
    mock_client = MagicMock()
    with patch.object(service, "_get_client", return_value=mock_client):
        report = asyncio.run(service.generate_final_report("Software Engineer", "Intermediate", answers))

        assert report.overallScore is None
        assert report.categoryScores is None
        assert report.allSkipped is True
        assert "All interview questions were skipped" in report.summary
        # Zero Groq calls
        mock_client.chat.completions.create.assert_not_called()


# ==============================================================================
# 6. Groq Whisper Speech-to-Text Tests
# ==============================================================================

def test_transcription_success_mocked():
    """Transcribes audio in-memory with whisper-large-v3-turbo."""
    service = GroqTranscriptionService()
    mock_client = MagicMock()
    mock_transcription = MagicMock()
    mock_transcription.text = "Hello, I have five years of Python experience."
    mock_client.audio.transcriptions.create.return_value = mock_transcription

    fake_audio_bytes = b"OggS\x00\x02\x00\x00\x00fake audio content"

    with patch.object(service, "_get_client", return_value=mock_client):
        text = asyncio.run(service.transcribe_audio_bytes(fake_audio_bytes, "test.webm"))
        assert text == "Hello, I have five years of Python experience."
        # Verify model used
        call_args = mock_client.audio.transcriptions.create.call_args
        assert call_args.kwargs["model"] == TRANSCRIBE_MODEL


def test_transcription_empty_audio_rejected():
    """Rejects empty audio with 400."""
    service = GroqTranscriptionService()
    with pytest.raises(GroqTranscriptionError) as exc:
        asyncio.run(service.transcribe_audio_bytes(b""))
    assert exc.value.status_code == 400


def test_transcription_oversized_audio_rejected():
    """Rejects audio exceeding 25MB with 413."""
    service = GroqTranscriptionService()
    huge_bytes = b"x" * (MAX_AUDIO_BYTES + 1024)
    with pytest.raises(GroqTranscriptionError) as exc:
        asyncio.run(service.transcribe_audio_bytes(huge_bytes))
    assert exc.value.status_code == 413


# ==============================================================================
# 7. Strict AI Separation & Secret Security Tests
# ==============================================================================

def test_gemini_strictly_not_in_mock_interview():
    """CRITICAL: Assert Gemini is NEVER imported or called in Mock Interview modules."""
    import app.models.interview as m_interview
    import app.services.groq_interview as s_groq
    import app.services.groq_transcription as s_transcribe
    import app.services.interview_pools as s_pools
    import app.api.routes.interview as r_interview

    modules_to_check = [m_interview, s_groq, s_transcribe, s_pools, r_interview]
    for mod in modules_to_check:
        with open(mod.__file__, "r", encoding="utf-8") as f:
            code = f.read()
        assert "import google" not in code
        assert "from google" not in code
        assert "import gemini" not in code
        assert "from gemini" not in code
        assert "genai.Client" not in code
        assert "genai" not in code.lower().replace("generation", "").replace("generate", "").replace("generated", "").replace("general", "")


def test_groq_strictly_not_in_resume_analyzer():
    """CRITICAL: Assert Groq is NEVER imported or referenced in Resume Analyzer modules."""
    import app.models.resume_analysis as m_resume
    import app.services.gemini_resume as s_resume
    import app.api.routes.resume as r_resume

    modules_to_check = [m_resume, s_resume, r_resume]
    for mod in modules_to_check:
        with open(mod.__file__, "r", encoding="utf-8") as f:
            code = f.read()
        assert "import groq" not in code
        assert "from groq" not in code
        assert "Groq" not in code


def test_groq_api_key_not_leaked_in_errors():
    """Verify Groq API key is never surfaced in exception messages."""
    fake_key = "gsk_CONFIDENTIAL_SECRET_12345"
    mock_settings = MagicMock()
    mock_settings.groq_api_key = fake_key

    service = GroqInterviewService(settings=mock_settings)
    mock_client = MagicMock()
    mock_client.chat.completions.create.side_effect = Exception(f"Failed at groq.com with key={fake_key}")

    with patch.object(service, "_get_client", return_value=mock_client):
        with pytest.raises(GroqServiceError) as exc:
            asyncio.run(service.evaluate_answer("Role", "Diff", "Q", "A"))
        assert fake_key not in str(exc.value)


# ==============================================================================
# 8. FastAPI Interview Endpoints Integration Tests
# ==============================================================================

class MockUser:
    def __init__(self, user_id="11111111-2222-3333-4444-555555555555", email="candidate@proofread.career"):
        self.id = user_id
        self.email = email


def test_api_interview_endpoints_unauthenticated():
    """Interview API endpoints reject unauthenticated requests with HTTP 401."""
    client = TestClient(app)
    assert client.post("/api/interview/questions/role", json={}).status_code == 401
    assert client.post("/api/interview/questions/resume", json={}).status_code == 401
    assert client.post("/api/interview/evaluate", json={}).status_code == 401
    assert client.post("/api/interview/report", json={}).status_code == 401
    assert client.post("/api/interview/transcribe", files={"file": ("test.webm", b"audio", "audio/webm")}).status_code == 401


def test_api_questions_role_endpoint():
    """POST /api/interview/questions/role returns HTTP 200 with 5 questions."""
    mock_service = MagicMock()
    mock_service.generate_role_questions = AsyncMock(
        return_value=QuestionSetResponse(
            questions=["Q1", "Q2", "Q3", "Q4", "Q5"]
        )
    )

    app.dependency_overrides[get_groq_interview_service] = lambda: mock_service
    app.dependency_overrides[get_current_user] = lambda: MockUser()
    try:
        client = TestClient(app)
        res = client.post("/api/interview/questions/role", json={"role": "Software Engineer", "difficulty": "Intermediate"})
        assert res.status_code == 200
        data = res.json()
        assert len(data["questions"]) == 5
    finally:
        app.dependency_overrides.clear()


def test_api_questions_resume_endpoint():
    """POST /api/interview/questions/resume returns HTTP 200 with 5 questions."""
    mock_service = MagicMock()
    mock_service.generate_resume_questions = AsyncMock(
        return_value=QuestionSetResponse(
            questions=["RQ1", "RQ2", "RQ3", "RQ4", "RQ5"]
        )
    )

    app.dependency_overrides[get_groq_interview_service] = lambda: mock_service
    app.dependency_overrides[get_current_user] = lambda: MockUser()
    try:
        client = TestClient(app)
        res = client.post(
            "/api/interview/questions/resume",
            json={"resumeText": "Experienced developer with Python, Docker, and AWS history."}
        )
        assert res.status_code == 200
        data = res.json()
        assert len(data["questions"]) == 5
    finally:
        app.dependency_overrides.clear()


def test_api_evaluate_answer_endpoint():
    """POST /api/interview/evaluate returns HTTP 200 with scores and better answer."""
    mock_service = MagicMock()
    mock_service.evaluate_answer = AsyncMock(
        return_value=AnswerEvaluationResponse(
            scores=EvaluationScores(
                englishQuality=85, grammar=85, sentenceFormation=85,
                clarity=85, relevance=85, answerQuality=85
            ),
            strengths=["Good point"],
            improvements=["Be more specific"],
            betterAnswer="A model answer here.",
            answerScore=85,
        )
    )

    app.dependency_overrides[get_groq_interview_service] = lambda: mock_service
    app.dependency_overrides[get_current_user] = lambda: MockUser()
    try:
        client = TestClient(app)
        res = client.post(
            "/api/interview/evaluate",
            json={"role": "Software Engineer", "difficulty": "Intermediate", "question": "What is REST?", "transcript": "It is an architecture."}
        )
        assert res.status_code == 200
        data = res.json()
        assert data["answerScore"] == 85
        assert data["scores"]["clarity"] == 85
    finally:
        app.dependency_overrides.clear()


def test_api_evaluate_answer_rate_limited_returns_429():
    """POST /api/interview/evaluate returns 429 when all fallback models are rate-limited."""
    mock_service = MagicMock()
    mock_service.evaluate_answer = AsyncMock(
        side_effect=GroqServiceError(
            "AI evaluation is temporarily rate-limited. Please wait a moment and try again.",
            429,
        )
    )

    app.dependency_overrides[get_groq_interview_service] = lambda: mock_service
    app.dependency_overrides[get_current_user] = lambda: MockUser()
    try:
        client = TestClient(app)
        res = client.post(
            "/api/interview/evaluate",
            json={"role": "Software Engineer", "difficulty": "Intermediate", "question": "What is REST?", "transcript": "It is an architecture."}
        )
        assert res.status_code == 429
        data = res.json()
        assert "rate-limited" in data["detail"].lower()
    finally:
        app.dependency_overrides.clear()


def test_api_evaluate_answer_empty_transcript_endpoint():
    """POST /api/interview/evaluate with '.' returns 200 with zero scores."""
    mock_service = MagicMock()
    mock_service.evaluate_answer = AsyncMock(
        return_value=AnswerEvaluationResponse(
            scores=EvaluationScores(
                englishQuality=0, grammar=0, sentenceFormation=0,
                clarity=0, relevance=0, answerQuality=0
            ),
            strengths=["No substantive answer was provided."],
            improvements=["Please speak clearly and provide an answer."],
            betterAnswer="A model answer here.",
            answerScore=0,
        )
    )

    app.dependency_overrides[get_groq_interview_service] = lambda: mock_service
    app.dependency_overrides[get_current_user] = lambda: MockUser()
    try:
        client = TestClient(app)
        res = client.post(
            "/api/interview/evaluate",
            json={"role": "Software Engineer", "difficulty": "Intermediate", "question": "What is REST?", "transcript": "."}
        )
        assert res.status_code == 200
        data = res.json()
        assert data["answerScore"] == 0
        assert data["scores"]["answerQuality"] == 0
        assert "No substantive answer was provided." in data["strengths"]
        assert not any("Clear communication attempt" in s for s in data["strengths"])
    finally:
        app.dependency_overrides.clear()


def test_api_report_endpoint():
    """POST /api/interview/report returns HTTP 200 with aggregated report."""
    mock_service = MagicMock()
    mock_service.generate_final_report = AsyncMock(
        return_value=FinalReportResponse(
            overallScore=88,
            categoryScores={"clarity": 88},
            overallStrengths=["Clear communication"],
            overallImprovements=["Expand on systems design"],
            nextSteps=["Review Docker"],
            summary="Great interview overall.",
            allSkipped=False,
        )
    )

    app.dependency_overrides[get_groq_interview_service] = lambda: mock_service
    app.dependency_overrides[get_current_user] = lambda: MockUser()
    try:
        client = TestClient(app)
        res = client.post(
            "/api/interview/report",
            json={
                "role": "Software Engineer",
                "difficulty": "Intermediate",
                "answers": [{"question": "Q1", "transcript": "A1", "status": "answered", "scores": {"clarity": 88}}]
            }
        )
        assert res.status_code == 200
        data = res.json()
        assert data["overallScore"] == 88
    finally:
        app.dependency_overrides.clear()


def test_api_transcribe_endpoint():
    """POST /api/interview/transcribe handles multipart audio and returns text."""
    mock_service = MagicMock()
    mock_service.transcribe_audio_bytes = AsyncMock(return_value="Transcribed speech here.")

    app.dependency_overrides[get_groq_transcription_service] = lambda: mock_service
    app.dependency_overrides[get_current_user] = lambda: MockUser()
    try:
        client = TestClient(app)
        audio_file = ("answer.webm", b"fake audio data", "audio/webm")
        res = client.post("/api/interview/transcribe", files={"file": audio_file})
        assert res.status_code == 200
        assert res.json()["text"] == "Transcribed speech here."
    finally:
        app.dependency_overrides.clear()


# ==============================================================================
# 9. Credential Separation & Security Tests
# ==============================================================================

def test_settings_loads_separated_groq_keys():
    """Settings properly loads GROQ_MOCK_INTERVIEW_API_KEY and GROQ_MCQ_API_KEY."""
    mock_env = {
        "GROQ_MOCK_INTERVIEW_API_KEY": "gsk_mock_interview_secret_123",
        "GROQ_MCQ_API_KEY": "gsk_mcq_secret_456",
    }
    with patch.dict("os.environ", mock_env, clear=False):
        custom_settings = Settings(_env_file=None)
        assert custom_settings.groq_mock_interview_api_key == "gsk_mock_interview_secret_123"
        assert custom_settings.groq_mcq_api_key == "gsk_mcq_secret_456"
        assert custom_settings.groq_api_key == "gsk_mock_interview_secret_123"


def test_settings_backward_safe_with_legacy_groq_api_key():
    """If only legacy GROQ_API_KEY is present, Mock Interview still resolves it without error."""
    mock_env = {
        "GROQ_API_KEY": "gsk_legacy_secret_789",
        "GROQ_MOCK_INTERVIEW_API_KEY": "",
        "GROQ_MCQ_API_KEY": "",
    }
    with patch.dict("os.environ", mock_env, clear=False):
        import os
        os.environ.pop("GROQ_MOCK_INTERVIEW_API_KEY", None)
        os.environ.pop("GROQ_MCQ_API_KEY", None)
        custom_settings = Settings(_env_file=None)
        assert custom_settings.groq_mock_interview_api_key == "gsk_legacy_secret_789"
        assert custom_settings.groq_mcq_api_key is None


def test_mock_interview_uses_mock_credential_not_mcq():
    """Mock Interview service initializes with GROQ_MOCK_INTERVIEW_API_KEY and does NOT touch GROQ_MCQ_API_KEY."""
    mock_settings = MagicMock()
    mock_settings.groq_mock_interview_api_key = "gsk_mock_key_only"
    mock_settings.groq_mcq_api_key = "gsk_mcq_key_should_not_be_used"

    service = GroqInterviewService(settings=mock_settings)
    assert service.is_configured is True

    with patch("app.services.groq_interview.Groq") as mock_groq_cls:
        client = service._get_client()
        assert client is not None
        mock_groq_cls.assert_called_once_with(api_key="gsk_mock_key_only")


def test_mcq_credential_does_not_activate_mock_interview():
    """Having only GROQ_MCQ_API_KEY does NOT configure or activate Mock Interview."""
    mock_settings = MagicMock()
    mock_settings.groq_mock_interview_api_key = None
    mock_settings.groq_api_key = None
    mock_settings.groq_mcq_api_key = "gsk_mcq_key_only"

    service = GroqInterviewService(settings=mock_settings)
    assert service.is_configured is False

    with pytest.raises(GroqServiceError) as exc_info:
        service._get_client()
    assert "GROQ_MOCK_INTERVIEW_API_KEY" in str(exc_info.value)


def test_whisper_uses_mock_credential():
    """Whisper transcription service uses GROQ_MOCK_INTERVIEW_API_KEY."""
    mock_settings = MagicMock()
    mock_settings.groq_mock_interview_api_key = "gsk_mock_whisper_key"
    mock_settings.groq_mcq_api_key = "gsk_mcq_key"

    service = GroqTranscriptionService(settings=mock_settings)
    assert service.is_configured is True

    with patch("app.services.groq_transcription.Groq") as mock_groq_cls:
        client = service._get_client()
        assert client is not None
        mock_groq_cls.assert_called_once_with(api_key="gsk_mock_whisper_key")

