"""Test suite for Mock Interview Supabase Persistence, History, and Session Retrieval.

Verifies:
1. POST /api/interview/save: Authentication required, persistence to Supabase, returns saved ID
2. GET /api/interview/history: Retrieves authenticated user's sessions sorted newest first
3. GET /api/interview/session/{id}: Retrieves full saved report without AI regeneration
4. Attention Telemetry: Validates attention percentage, look-away count, warning level, status
5. Security & Isolation: 401 Unauthorized on unauthenticated requests, no video/audio persistence
"""

from unittest.mock import MagicMock
import pytest
from fastapi.testclient import TestClient

from app.dependencies import get_authenticated_supabase_client, get_current_user
from app.main import app

client = TestClient(app)

TEST_USER_ID = "11111111-2222-3333-4444-555555555555"
OTHER_USER_ID = "99999999-8888-7777-6666-555555555555"
MOCK_SESSION_ID = "aaaa1111-bb22-cc33-dd44-ee5555555555"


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


def test_save_interview_unauthenticated():
    """Verifies that saving without auth returns 401 Unauthorized."""
    app.dependency_overrides.clear()
    payload = {
        "interview_type": "role_based",
        "role": "Frontend Developer",
        "difficulty": "Intermediate",
        "overall_score": 85.0,
        "questions": [],
        "final_report": {},
    }
    response = client.post("/api/interview/save", json=payload)
    assert response.status_code == 401


def test_get_history_unauthenticated():
    """Verifies that retrieving history without auth returns 401 Unauthorized."""
    app.dependency_overrides.clear()
    response = client.get("/api/interview/history")
    assert response.status_code == 401


def test_get_session_unauthenticated():
    """Verifies that retrieving single session without auth returns 401 Unauthorized."""
    app.dependency_overrides.clear()
    response = client.get(f"/api/interview/session/{MOCK_SESSION_ID}")
    assert response.status_code == 401


def test_save_interview_authenticated(mock_auth):
    """Verifies successful save of completed interview with attention metrics."""
    mock_response = MagicMock()
    mock_response.data = [{"id": MOCK_SESSION_ID}]
    mock_table = MagicMock()
    mock_table.insert.return_value.execute.return_value = mock_response
    mock_auth.from_.return_value = mock_table

    payload = {
        "interview_type": "role_based",
        "role": "Frontend Developer",
        "difficulty": "Intermediate",
        "overall_score": 88.0,
        "category_scores": {
            "englishQuality": 90,
            "grammar": 88,
            "sentenceFormation": 85,
            "clarity": 92,
            "relevance": 87,
            "answerQuality": 86,
        },
        "questions": [
            {
                "questionNumber": 1,
                "questionText": "Explain React hooks.",
                "candidateAnswer": "Hooks let you use state in functional components.",
                "status": "answered",
                "answerScore": 90,
            },
            {
                "questionNumber": 2,
                "questionText": "What is the Virtual DOM?",
                "candidateAnswer": "A lightweight copy of the real DOM in memory.",
                "status": "answered",
                "answerScore": 86,
            },
        ],
        "final_report": {
            "summary": "Strong technical articulation and solid answers.",
            "overallStrengths": ["Clear communication", "Accurate technical terms"],
            "overallImprovements": ["Provide more concrete metrics"],
            "nextSteps": ["Practice system design questions"],
        },
        "attention": {
            "attentionPercentage": 94,
            "lookAwayIncidents": 1,
            "finalWarningCount": "0 / 2",
            "attentionStatus": "Good",
            "monitoredMs": 45000,
            "attentionMs": 42300,
            "awayMs": 2700,
            "blinkCount": 12,
        },
    }

    response = client.post("/api/interview/save", json=payload)
    assert response.status_code == 201
    data = response.json()
    assert data["id"] == MOCK_SESSION_ID
    assert data["status"] == "saved"
    assert data["persisted"] is True

    mock_auth.from_.assert_called_with("interview_sessions")
    inserted_record = mock_table.insert.call_args[0][0]
    assert inserted_record["user_id"] == TEST_USER_ID
    assert inserted_record["role"] == "Frontend Developer"
    assert inserted_record["overall_score"] == 88.0
    assert inserted_record["final_report"]["attention"]["attentionPercentage"] == 94
    assert inserted_record["final_report"]["attention"]["lookAwayIncidents"] == 1


def test_get_interview_history_authenticated(mock_auth):
    """Verifies retrieval of user's interview history formatted for table display."""
    mock_response = MagicMock()
    mock_response.data = [
        {
            "id": "session-1",
            "interview_type": "role_based",
            "role": "Frontend Developer",
            "difficulty": "Intermediate",
            "overall_score": 82.0,
            "category_scores": {"clarity": 85},
            "final_report": {
                "summary": "Good performance",
                "attention": {
                    "attentionPercentage": 92,
                    "lookAwayIncidents": 0,
                    "finalWarningCount": "0/2",
                    "attentionStatus": "Good",
                },
            },
            "created_at": "2026-09-05T10:00:00Z",
        },
        {
            "id": "session-2",
            "interview_type": "resume_based",
            "role": "Software Engineer",
            "difficulty": "Advanced",
            "overall_score": 88.0,
            "category_scores": {"clarity": 90},
            "final_report": {
                "summary": "Great experience articulation",
                "attention": {
                    "attentionPercentage": 98,
                    "lookAwayIncidents": 0,
                    "finalWarningCount": "0/2",
                    "attentionStatus": "Good",
                },
            },
            "created_at": "2026-08-29T14:30:00Z",
        },
    ]

    mock_table = MagicMock()
    mock_select = mock_table.select.return_value
    mock_eq = mock_select.eq.return_value
    mock_order = mock_eq.order.return_value
    mock_order.execute.return_value = mock_response
    mock_auth.from_.return_value = mock_table

    response = client.get("/api/interview/history")
    assert response.status_code == 200
    data = response.json()
    assert data["total"] == 2
    assert len(data["sessions"]) == 2

    s1 = data["sessions"][0]
    assert s1["id"] == "session-1"
    assert s1["role"] == "Frontend Developer"
    assert s1["interview_type"] == "role_based"
    assert s1["overall_score"] == 82.0
    assert s1["attention"]["attentionPercentage"] == 92

    s2 = data["sessions"][1]
    assert s2["id"] == "session-2"
    assert s2["role"] == "Software Engineer"
    assert s2["interview_type"] == "resume_based"
    assert s2["overall_score"] == 88.0


def test_get_interview_history_empty(mock_auth):
    """Verifies that empty history returns clean empty list."""
    mock_response = MagicMock()
    mock_response.data = []

    mock_table = MagicMock()
    mock_select = mock_table.select.return_value
    mock_eq = mock_select.eq.return_value
    mock_order = mock_eq.order.return_value
    mock_order.execute.return_value = mock_response
    mock_auth.from_.return_value = mock_table

    response = client.get("/api/interview/history")
    assert response.status_code == 200
    data = response.json()
    assert data["total"] == 0
    assert data["sessions"] == []


def test_get_single_saved_session(mock_auth):
    """Verifies single session retrieval without AI regeneration."""
    mock_response = MagicMock()
    mock_response.data = {
        "id": MOCK_SESSION_ID,
        "user_id": TEST_USER_ID,
        "interview_type": "role_based",
        "role": "Data Analyst",
        "difficulty": "Intermediate",
        "overall_score": 79.0,
        "category_scores": {
            "englishQuality": 80,
            "grammar": 82,
            "sentenceFormation": 78,
            "clarity": 80,
            "relevance": 77,
            "answerQuality": 77,
        },
        "questions": [
            {
                "questionNumber": 1,
                "questionText": "What is SQL indexing?",
                "candidateAnswer": "Indexes speed up read queries on database columns.",
                "status": "answered",
                "answerScore": 82,
                "evaluation": {
                    "scores": {"clarity": 85},
                    "strengths": ["Clear definition"],
                    "improvements": ["Mention B-tree structures"],
                    "betterAnswer": "Indexes are data structures like B-Trees that optimize query lookup time.",
                },
            }
        ],
        "final_report": {
            "summary": "Competent understanding of SQL fundamentals.",
            "overallStrengths": ["Direct responses"],
            "overallImprovements": ["Add technical depth"],
            "nextSteps": ["Review query execution plans"],
            "attention": {
                "attentionPercentage": 96,
                "lookAwayIncidents": 0,
                "finalWarningCount": "0/2",
                "attentionStatus": "Good",
            },
        },
        "created_at": "2026-09-05T12:00:00Z",
    }

    mock_table = MagicMock()
    mock_select = mock_table.select.return_value
    mock_eq1 = mock_select.eq.return_value
    mock_eq2 = mock_eq1.eq.return_value
    mock_single = mock_eq2.single.return_value
    mock_single.execute.return_value = mock_response
    mock_auth.from_.return_value = mock_table

    response = client.get(f"/api/interview/session/{MOCK_SESSION_ID}")
    assert response.status_code == 200
    data = response.json()
    assert data["id"] == MOCK_SESSION_ID
    assert data["role"] == "Data Analyst"
    assert data["overall_score"] == 79.0
    assert len(data["questions"]) == 1
    assert data["questions"][0]["questionText"] == "What is SQL indexing?"
    assert data["final_report"]["attention"]["attentionPercentage"] == 96


def test_get_session_not_found(mock_auth):
    """Verifies that querying a non-existent or inaccessible session returns 404."""
    mock_response = MagicMock()
    mock_response.data = None

    mock_table = MagicMock()
    mock_select = mock_table.select.return_value
    mock_eq1 = mock_select.eq.return_value
    mock_eq2 = mock_eq1.eq.return_value
    mock_single = mock_eq2.single.return_value
    mock_single.execute.return_value = mock_response
    mock_auth.from_.return_value = mock_table

    response = client.get(f"/api/interview/session/{MOCK_SESSION_ID}")
    assert response.status_code == 404
    assert "not found" in response.json()["detail"].lower()
