"""Unit and integration test suite for MCQ Supabase persistence and history retrieval.

Verifies:
1. POST /api/mcq/save:
   - 401 Unauthorized when unauthenticated
   - Successful persistence to public.mcq_attempts when authenticated
   - Zero Groq API requests made during persistence
2. GET /api/mcq/history:
   - 401 Unauthorized when unauthenticated
   - Retrieves authenticated user's attempts sorted newest first
3. GET /api/mcq/attempt/{attempt_id}:
   - 401 Unauthorized when unauthenticated
   - Retrieves full saved attempt detail without AI regeneration
   - Returns 404 when attempt does not belong to user or does not exist
"""

from unittest.mock import MagicMock, patch
import pytest
from fastapi.testclient import TestClient

from app.dependencies import get_authenticated_supabase_client, get_current_user
from app.main import app

client = TestClient(app)

TEST_USER_ID = "11111111-2222-3333-4444-555555555555"
OTHER_USER_ID = "99999999-8888-7777-6666-555555555555"
MOCK_ATTEMPT_ID = "mcq-1111-2222-3333-444444444444"


class MockUser:
    def __init__(self, user_id=TEST_USER_ID, email="candidate@proofread.career"):
        self.id = user_id
        self.email = email


@pytest.fixture
def mock_auth():
    """Overrides authentication dependencies for testing."""
    mock_user = MockUser()
    mock_client = MagicMock()

    app.dependency_overrides[get_current_user] = lambda: mock_user
    app.dependency_overrides[get_authenticated_supabase_client] = lambda: mock_client

    yield mock_client

    app.dependency_overrides.clear()


def test_save_mcq_unauthenticated():
    """Verifies that saving an MCQ result without auth returns 401 Unauthorized."""
    app.dependency_overrides.clear()
    payload = {
        "testType": "aptitude",
        "difficulty": "Intermediate",
        "questions": [{"index": 1, "question": "Q1?", "options": ["A", "B", "C", "D"], "correct_answer": "A", "explanation": "Exp"}],
        "selectedAnswers": {"0": "A"},
        "score": 10.0,
        "percentage": 100.0,
    }
    response = client.post("/api/mcq/save", json=payload)
    assert response.status_code == 401


def test_get_mcq_history_unauthenticated():
    """Verifies that retrieving MCQ history without auth returns 401 Unauthorized."""
    app.dependency_overrides.clear()
    response = client.get("/api/mcq/history")
    assert response.status_code == 401


def test_get_mcq_attempt_unauthenticated():
    """Verifies that retrieving attempt detail without auth returns 401 Unauthorized."""
    app.dependency_overrides.clear()
    response = client.get(f"/api/mcq/attempt/{MOCK_ATTEMPT_ID}")
    assert response.status_code == 401


def test_save_mcq_authenticated(mock_auth):
    """Verifies successful persistence of completed MCQ test with RLS user_id enforcement."""
    mock_response = MagicMock()
    mock_response.data = [{"id": MOCK_ATTEMPT_ID}]
    mock_table = MagicMock()
    mock_table.insert.return_value.execute.return_value = mock_response
    mock_auth.from_.return_value = mock_table

    payload = {
        "testType": "technical",
        "role": "Frontend Developer",
        "difficulty": "Advanced",
        "questions": [
            {
                "index": i + 1,
                "question": f"Question {i + 1}?",
                "options": ["Opt A", "Opt B", "Opt C", "Opt D"],
                "correct_answer": "Opt A",
                "explanation": f"Explanation for Q{i + 1}",
                "category": "React Architecture",
            }
            for i in range(10)
        ],
        "selectedAnswers": {str(i): "Opt A" for i in range(10)},
        "score": 10.0,
        "percentage": 100.0,
    }

    with patch("app.services.groq_mcq.GroqMCQService.generate_technical_mcq") as mock_groq:
        response = client.post("/api/mcq/save", json=payload)
        # Verify Groq was NOT called
        mock_groq.assert_not_called()

    assert response.status_code == 200
    data = response.json()
    assert data["id"] == MOCK_ATTEMPT_ID
    assert data["status"] == "saved"
    assert data["persisted"] is True

    # Verify database insert payload
    mock_auth.from_.assert_called_with("mcq_attempts")
    call_args = mock_table.insert.call_args[0][0]
    assert call_args["user_id"] == TEST_USER_ID
    assert call_args["test_type"] == "technical"
    assert call_args["role"] == "Frontend Developer"
    assert call_args["difficulty"] == "Advanced"
    assert call_args["score"] == 10.0
    assert call_args["percentage"] == 100.0
    assert len(call_args["questions"]) == 10


def test_get_mcq_history_authenticated(mock_auth):
    """Verifies that authenticated user retrieves their own past MCQ attempts."""
    mock_response = MagicMock()
    mock_response.data = [
        {
            "id": "mcq-1",
            "test_type": "aptitude",
            "role": None,
            "difficulty": "Intermediate",
            "score": 8.0,
            "percentage": 80.0,
            "total_questions": 10,
            "completed_at": "2026-09-06T10:00:00Z",
            "created_at": "2026-09-06T10:00:00Z",
        },
        {
            "id": "mcq-2",
            "test_type": "technical",
            "role": "Python Developer",
            "difficulty": "Advanced",
            "score": 9.0,
            "percentage": 90.0,
            "total_questions": 10,
            "completed_at": "2026-09-05T14:30:00Z",
            "created_at": "2026-09-05T14:30:00Z",
        },
    ]

    mock_table = MagicMock()
    mock_table.select.return_value.eq.return_value.order.return_value.execute.return_value = mock_response
    mock_auth.from_.return_value = mock_table

    response = client.get("/api/mcq/history")
    assert response.status_code == 200
    data = response.json()
    assert data["total"] == 2
    assert len(data["attempts"]) == 2
    assert data["attempts"][0]["testType"] == "aptitude"
    assert data["attempts"][1]["role"] == "Python Developer"

    # Verify query strictly scoped to user_id
    mock_table.select.return_value.eq.assert_called_with("user_id", TEST_USER_ID)


def test_get_mcq_attempt_detail_authenticated(mock_auth):
    """Verifies retrieval of full saved MCQ attempt detail without AI regeneration."""
    mock_row = {
        "id": MOCK_ATTEMPT_ID,
        "user_id": TEST_USER_ID,
        "test_type": "technical",
        "role": "DevOps Engineer",
        "difficulty": "Intermediate",
        "questions": [
            {
                "index": 1,
                "question": "What is Docker?",
                "options": ["Containerization", "Hypervisor", "Cloud Storage", "OS Kernel"],
                "correct_answer": "Containerization",
                "explanation": "Docker uses OS-level virtualization to deliver software in packages called containers.",
                "category": "DevOps",
            }
        ],
        "selected_answers": {"0": "Containerization"},
        "score": 1.0,
        "percentage": 100.0,
        "total_questions": 1,
        "completed_at": "2026-09-06T12:00:00Z",
        "created_at": "2026-09-06T12:00:00Z",
    }

    mock_table = MagicMock()
    mock_table.select.return_value.eq.return_value.eq.return_value.single.return_value.execute.return_value = MagicMock(data=mock_row)
    mock_auth.from_.return_value = mock_table

    with patch("app.services.groq_mcq.GroqMCQService.generate_technical_mcq") as mock_groq:
        response = client.get(f"/api/mcq/attempt/{MOCK_ATTEMPT_ID}")
        # Verify Groq was NOT called
        mock_groq.assert_not_called()

    assert response.status_code == 200
    data = response.json()
    assert data["id"] == MOCK_ATTEMPT_ID
    assert data["role"] == "DevOps Engineer"
    assert data["score"] == 1.0
    assert len(data["questions"]) == 1
    assert data["selectedAnswers"]["0"] == "Containerization"


def test_get_mcq_attempt_not_found_or_forbidden(mock_auth):
    """Verifies that an attempt belonging to another user or non-existent returns 404."""
    mock_table = MagicMock()
    mock_table.select.return_value.eq.return_value.eq.return_value.single.return_value.execute.return_value = MagicMock(data=None)
    mock_auth.from_.return_value = mock_table

    response = client.get(f"/api/mcq/attempt/{MOCK_ATTEMPT_ID}")
    assert response.status_code == 404
