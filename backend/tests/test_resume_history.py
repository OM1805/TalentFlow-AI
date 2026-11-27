"""Test suite for Resume Analysis History & Detail endpoints.

Verifies:
1. GET /api/resume/history: 401 unauthenticated
2. GET /api/resume/history: Returns chronological analyses for authenticated user
3. GET /api/resume/analysis/{id}: 401 unauthenticated
4. GET /api/resume/analysis/{id}: Returns detailed analysis row
"""

from unittest.mock import MagicMock
import pytest
from fastapi.testclient import TestClient

from app.dependencies import get_authenticated_supabase_client, get_current_user
from app.main import app

client = TestClient(app)

TEST_USER_ID = "11111111-2222-3333-4444-555555555555"
MOCK_ANALYSIS_ID = "aaaa1111-bb22-cc33-dd44-ee5555555555"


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


def test_get_resume_history_unauthenticated():
    """Verifies that accessing resume history without auth returns 401."""
    app.dependency_overrides.clear()
    response = client.get("/api/resume/history")
    assert response.status_code == 401


def test_get_resume_history_authenticated(mock_auth):
    """Verifies that authenticated user gets their resume history."""
    mock_supabase = mock_auth

    mock_row = {
        "id": MOCK_ANALYSIS_ID,
        "resume_id": "res-123",
        "ats_score": 78,
        "improved_ats_score": 92,
        "created_at": "2026-09-05T12:00:00Z",
        "resumes": {
            "file_name": "Software_Engineer_Resume.pdf",
            "target_role": "Senior Full-Stack Engineer",
            "career_field": "Technology",
        },
    }

    mock_execute = MagicMock()
    mock_execute.execute.return_value.data = [mock_row]

    mock_order = MagicMock()
    mock_order.order.return_value = mock_execute

    mock_eq = MagicMock()
    mock_eq.eq.return_value = mock_order

    mock_select = MagicMock()
    mock_select.select.return_value = mock_eq

    mock_supabase.from_.return_value = mock_select

    response = client.get("/api/resume/history")
    assert response.status_code == 200

    data = response.json()
    assert "analyses" in data
    assert data["total"] == 1
    assert data["analyses"][0]["id"] == MOCK_ANALYSIS_ID
    assert data["analyses"][0]["file_name"] == "Software_Engineer_Resume.pdf"
    assert data["analyses"][0]["target_role"] == "Senior Full-Stack Engineer"
    assert data["analyses"][0]["ats_score"] == 78
    assert data["analyses"][0]["improved_ats_score"] == 92


def test_get_resume_analysis_detail_unauthenticated():
    """Verifies that accessing single analysis detail without auth returns 401."""
    app.dependency_overrides.clear()
    response = client.get(f"/api/resume/analysis/{MOCK_ANALYSIS_ID}")
    assert response.status_code == 401


def test_get_resume_analysis_detail_authenticated(mock_auth):
    """Verifies that authenticated user can retrieve full saved analysis detail."""
    mock_supabase = mock_auth

    mock_row = {
        "id": MOCK_ANALYSIS_ID,
        "user_id": TEST_USER_ID,
        "ats_score": 82,
        "improved_ats_score": 94,
        "score_breakdown": {"keywordMatch": 80},
        "resumes": {"file_name": "MyResume.docx"},
    }

    mock_execute = MagicMock()
    mock_execute.execute.return_value.data = mock_row

    mock_single = MagicMock()
    mock_single.single.return_value = mock_execute

    mock_eq_user = MagicMock()
    mock_eq_user.eq.return_value = mock_single

    mock_eq_id = MagicMock()
    mock_eq_id.eq.return_value = mock_eq_user

    mock_select = MagicMock()
    mock_select.select.return_value = mock_eq_id

    mock_supabase.from_.return_value = mock_select

    response = client.get(f"/api/resume/analysis/{MOCK_ANALYSIS_ID}")
    assert response.status_code == 200
    data = response.json()
    assert data["id"] == MOCK_ANALYSIS_ID
    assert data["ats_score"] == 82
