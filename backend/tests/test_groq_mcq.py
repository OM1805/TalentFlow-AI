"""Targeted test suite for Groq MCQ Backend Foundation (Aptitude & Technical).

Verifies:
1. Aptitude returns exactly 10 valid MCQs with 4 options, 1 correct answer, explanation.
2. Technical returns exactly 10 valid MCQs respecting job role and difficulty.
3. MCQ uses ONLY GROQ_MCQ_API_KEY. Never uses Mock Interview credential.
4. Mock Interview credential alone cannot activate MCQ.
5. Validation and repair handles missing/duplicate/malformed questions.
6. FastAPI endpoints: POST /api/mcq/aptitude and POST /api/mcq/technical.
"""

import asyncio
import json
from unittest.mock import AsyncMock, MagicMock, patch
import pytest
from fastapi.testclient import TestClient

from app.config import Settings
from app.dependencies import get_current_user
from app.main import app
from app.models.mcq import AptitudeMCQRequest, MCQResponse, TechnicalMCQRequest
from app.services.groq_mcq import (
    GroqMCQService,
    GroqMCQServiceError,
    get_groq_mcq_service,
)


class MockUser:
    def __init__(self, user_id="11111111-2222-3333-4444-555555555555", email="candidate@proofread.career"):
        self.id = user_id
        self.email = email


# ==============================================================================
# 1. Credential Isolation Tests
# ==============================================================================

def test_mcq_service_uses_only_mcq_api_key():
    """GroqMCQService initializes with GROQ_MCQ_API_KEY and never touches GROQ_MOCK_INTERVIEW_API_KEY."""
    mock_settings = MagicMock()
    mock_settings.groq_mcq_api_key = "gsk_dedicated_mcq_key_999"
    mock_settings.groq_mock_interview_api_key = "gsk_mock_key_should_be_ignored"

    service = GroqMCQService(settings=mock_settings)
    assert service.is_configured is True

    with patch("app.services.groq_mcq.Groq") as mock_groq_cls:
        client = service._get_client()
        assert client is not None
        mock_groq_cls.assert_called_once_with(api_key="gsk_dedicated_mcq_key_999")


def test_mcq_service_rejects_mock_interview_key():
    """If only GROQ_MOCK_INTERVIEW_API_KEY is present, GroqMCQService is not configured and raises error."""
    mock_settings = MagicMock()
    mock_settings.groq_mcq_api_key = None
    mock_settings.groq_mock_interview_api_key = "gsk_mock_interview_key_only"

    service = GroqMCQService(settings=mock_settings)
    assert service.is_configured is False

    with pytest.raises(GroqMCQServiceError) as exc:
        service._get_client()
    assert "GROQ_MCQ_API_KEY" in str(exc.value)


# ==============================================================================
# 2. Aptitude MCQ Generation Tests
# ==============================================================================

def test_generate_aptitude_mcq_returns_exact_10():
    """Aptitude test generation returns exactly 10 questions in ONE request with 4 options and 1 answer."""
    mock_groq_client = MagicMock()
    mock_chat_completion = MagicMock()
    mock_choice = MagicMock()

    generated_10 = [
        {
            "index": i + 1,
            "category": f"Aptitude Category {i + 1}",
            "question": f"Aptitude question stem number {i + 1}?",
            "options": [f"Option A {i}", f"Option B {i}", f"Option C {i}", f"Option D {i}"],
            "correct_answer": f"Option A {i}",
            "explanation": f"Detailed step-by-step reasoning for question {i + 1}.",
        }
        for i in range(10)
    ]

    mock_choice.message.content = json.dumps({"questions": generated_10})
    mock_chat_completion.choices = [mock_choice]
    mock_groq_client.chat.completions.create.return_value = mock_chat_completion

    service = GroqMCQService()
    with patch.object(service, "_get_client", return_value=mock_groq_client):
        res = asyncio.run(service.generate_aptitude_mcq(difficulty="Advanced"))

        assert isinstance(res, MCQResponse)
        assert res.test_type == "aptitude"
        assert res.difficulty == "Advanced"
        assert res.total_questions == 10
        assert len(res.questions) == 10

        # Verify ONE request was made
        assert mock_groq_client.chat.completions.create.call_count == 1

        for idx, q in enumerate(res.questions, start=1):
            assert q.index == idx
            assert len(q.question) >= 5
            assert len(q.options) == 4
            assert len(set(q.options)) == 4  # All distinct
            assert q.correct_answer in q.options
            assert len(q.explanation) >= 5


# ==============================================================================
# 3. Technical MCQ Generation Tests
# ==============================================================================

def test_generate_technical_mcq_returns_exact_10_respecting_role():
    """Technical test generation returns exactly 10 questions for the selected role and difficulty."""
    mock_groq_client = MagicMock()
    mock_chat_completion = MagicMock()
    mock_choice = MagicMock()

    generated_10 = [
        {
            "index": i + 1,
            "category": f"Backend Domain {i + 1}",
            "question": f"How does a Backend Developer handle scaling scenario {i + 1}?",
            "options": [f"Pattern Alpha {i}", f"Pattern Beta {i}", f"Pattern Gamma {i}", f"Pattern Delta {i}"],
            "correct_answer": f"Pattern Alpha {i}",
            "explanation": f"Technical explanation why Pattern Alpha {i} is optimal.",
        }
        for i in range(10)
    ]

    mock_choice.message.content = json.dumps({"questions": generated_10})
    mock_chat_completion.choices = [mock_choice]
    mock_groq_client.chat.completions.create.return_value = mock_chat_completion

    service = GroqMCQService()
    with patch.object(service, "_get_client", return_value=mock_groq_client):
        res = asyncio.run(service.generate_technical_mcq(
            role="Backend Developer",
            difficulty="Intermediate",
            role_description="Focus on high-throughput microservices",
        ))

        assert isinstance(res, MCQResponse)
        assert res.test_type == "technical"
        assert res.role == "Backend Developer"
        assert res.difficulty == "Intermediate"
        assert res.total_questions == 10
        assert len(res.questions) == 10

        # Verify prompt received role and difficulty
        call_prompt = mock_groq_client.chat.completions.create.call_args.kwargs["messages"][1]["content"]
        assert "Backend Developer" in call_prompt
        assert "Intermediate" in call_prompt
        assert "high-throughput microservices" in call_prompt

        for idx, q in enumerate(res.questions, start=1):
            assert q.index == idx
            assert len(q.options) == 4
            assert q.correct_answer in q.options
            assert len(q.explanation) >= 5


# ==============================================================================
# 4. Validation and Repair Tests
# ==============================================================================

def test_mcq_validation_repairs_letter_answers_and_dict_options():
    """Repair logic maps letter answers ('B' -> options[1]) and dict options properly."""
    raw_questions = [
        {
            "question": "Which protocol is connection-oriented?",
            "options": {"A": "UDP", "B": "TCP", "C": "ICMP", "D": "ARP"},
            "correct_answer": "B",  # Letter answer
            "explanation": "TCP establishes a 3-way handshake connection.",
            "category": "Networking",
        }
    ]

    service = GroqMCQService()
    repaired = service._validate_and_repair_questions(raw_questions, fallback_pool=[])

    assert len(repaired) == 1
    assert repaired[0].options == ["UDP", "TCP", "ICMP", "ARP"]
    assert repaired[0].correct_answer == "TCP"


def test_mcq_validation_prunes_duplicates_and_fills_to_10():
    """Duplicate questions are removed and remaining questions are filled from the fallback pool."""
    service = GroqMCQService()
    # Provide only 2 questions, one of which is a duplicate of the other
    raw_questions = [
        {
            "question": "What is the time complexity of searching a hash table?",
            "options": ["O(1)", "O(n)", "O(log n)", "O(n^2)"],
            "correct_answer": "O(1)",
            "explanation": "Hash tables average O(1) time.",
            "category": "Data Structures",
        },
        {
            "question": "What is the time complexity of searching a hash table?",  # Duplicate
            "options": ["O(1)", "O(n)", "O(log n)", "O(n^2)"],
            "correct_answer": "O(1)",
            "explanation": "Hash tables average O(1) time.",
            "category": "Data Structures",
        },
    ]

    repaired = service._validate_and_repair_questions(
        raw_questions=raw_questions,
        fallback_pool=service._validate_and_repair_questions.__globals__["APTITUDE_FALLBACK_POOL"],
    )

    assert len(repaired) == 10
    # First is the unique question
    assert repaired[0].question == "What is the time complexity of searching a hash table?"
    # Remaining 9 filled from fallback
    assert len(set(q.question for q in repaired)) == 10
    assert all(len(q.options) == 4 for q in repaired)
    assert all(q.correct_answer in q.options for q in repaired)


# ==============================================================================
# 5. API Endpoints Integration Tests
# ==============================================================================

def test_api_mcq_endpoints_require_auth():
    """Unauthenticated requests to MCQ endpoints return HTTP 401."""
    client = TestClient(app)
    assert client.post("/api/mcq/aptitude", json={}).status_code == 401
    assert client.post("/api/mcq/technical", json={"role": "Software Engineer"}).status_code == 401


def test_api_mcq_aptitude_endpoint_success():
    """POST /api/mcq/aptitude returns HTTP 200 with 10 questions."""
    mock_service = MagicMock()
    mock_service.generate_aptitude_mcq = AsyncMock(
        return_value=MCQResponse(
            test_type="aptitude",
            difficulty="Beginner",
            total_questions=10,
            questions=[
                {
                    "index": i + 1,
                    "question": f"Aptitude Question {i + 1}?",
                    "options": ["Opt 1", "Opt 2", "Opt 3", "Opt 4"],
                    "correct_answer": "Opt 1",
                    "explanation": f"Explanation {i + 1}",
                    "category": "Logic",
                }
                for i in range(10)
            ],
        )
    )

    app.dependency_overrides[get_groq_mcq_service] = lambda: mock_service
    app.dependency_overrides[get_current_user] = lambda: MockUser()
    try:
        client = TestClient(app)
        res = client.post("/api/mcq/aptitude", json={"difficulty": "Beginner"})
        assert res.status_code == 200
        data = res.json()
        assert data["testType"] == "aptitude"
        assert len(data["questions"]) == 10
        assert data["totalQuestions"] == 10
    finally:
        app.dependency_overrides.clear()


def test_api_mcq_technical_endpoint_success():
    """POST /api/mcq/technical returns HTTP 200 with 10 questions for role."""
    mock_service = MagicMock()
    mock_service.generate_technical_mcq = AsyncMock(
        return_value=MCQResponse(
            test_type="technical",
            role="Data Scientist",
            difficulty="Advanced",
            total_questions=10,
            questions=[
                {
                    "index": i + 1,
                    "question": f"Data Science Question {i + 1}?",
                    "options": ["Opt 1", "Opt 2", "Opt 3", "Opt 4"],
                    "correct_answer": "Opt 1",
                    "explanation": f"Explanation {i + 1}",
                    "category": "Machine Learning",
                }
                for i in range(10)
            ],
        )
    )

    app.dependency_overrides[get_groq_mcq_service] = lambda: mock_service
    app.dependency_overrides[get_current_user] = lambda: MockUser()
    try:
        client = TestClient(app)
        res = client.post("/api/mcq/technical", json={"role": "Data Scientist", "difficulty": "Advanced"})
        assert res.status_code == 200
        data = res.json()
        assert data["testType"] == "technical"
        assert data["role"] == "Data Scientist"
        assert len(data["questions"]) == 10
    finally:
        app.dependency_overrides.clear()
