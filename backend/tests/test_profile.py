"""Test suite for Profile API endpoints.

Step 8E: Supabase Authentication + Main App Foundation.
Verifies:
1. GET /api/profile unauthenticated returns 401 Unauthorized
2. PUT /api/profile unauthenticated returns 401 Unauthorized
3. GET /api/profile authenticated returns user profile data
4. PUT /api/profile updates profile data under RLS
"""

from unittest.mock import MagicMock
import pytest
from fastapi.testclient import TestClient

from app.dependencies import get_authenticated_supabase_client, get_current_user
from app.main import app

client = TestClient(app)

TEST_USER_ID = "11111111-2222-3333-4444-555555555555"
TEST_USER_EMAIL = "candidate@proofread.career"


class MockUser:
    def __init__(self, user_id=TEST_USER_ID, email=TEST_USER_EMAIL):
        self.id = user_id
        self.email = email
        self.user_metadata = {"full_name": "Test Candidate"}


@pytest.fixture
def mock_auth():
    """Overrides authentication dependencies for testing."""
    mock_user = MockUser()
    mock_client = MagicMock()

    app.dependency_overrides[get_current_user] = lambda: mock_user
    app.dependency_overrides[get_authenticated_supabase_client] = lambda: mock_client

    yield mock_client

    app.dependency_overrides.clear()


def test_get_profile_unauthenticated():
    """Unauthenticated GET /api/profile returns 401."""
    app.dependency_overrides.clear()
    res = client.get("/api/profile")
    assert res.status_code == 401


def test_put_profile_unauthenticated():
    """Unauthenticated PUT /api/profile returns 401."""
    app.dependency_overrides.clear()
    res = client.put("/api/profile", json={"full_name": "Hacker"})
    assert res.status_code == 401


def test_get_profile_authenticated(mock_auth):
    """Authenticated GET /api/profile returns current user profile."""
    mock_auth.from_().select().eq().execute.return_value = MagicMock(
        data=[
            {
                "id": TEST_USER_ID,
                "email": TEST_USER_EMAIL,
                "full_name": "Test Candidate",
                "career_field": "Software Engineering",
                "target_role": "Full Stack Developer",
                "location": "San Francisco, CA",
                "avatar_url": None,
                "created_at": "2026-03-01T12:00:00Z",
                "updated_at": "2026-03-01T12:00:00Z",
            }
        ]
    )

    res = client.get("/api/profile")
    assert res.status_code == 200
    data = res.json()
    assert data["id"] == TEST_USER_ID
    assert data["email"] == TEST_USER_EMAIL
    assert data["full_name"] == "Test Candidate"
    assert data["target_role"] == "Full Stack Developer"


def test_update_profile_authenticated(mock_auth):
    """Authenticated PUT /api/profile updates user attributes."""
    # Existing record check
    mock_auth.from_().select().eq().execute.return_value = MagicMock(
        data=[{"id": TEST_USER_ID}]
    )
    # Update return
    mock_auth.from_().update().eq().execute.return_value = MagicMock(
        data=[
            {
                "id": TEST_USER_ID,
                "email": TEST_USER_EMAIL,
                "full_name": "Jane Doe",
                "career_field": "Frontend Engineering",
                "target_role": "Senior React Developer",
                "location": "New York, NY",
                "avatar_url": None,
                "created_at": "2026-03-01T12:00:00Z",
                "updated_at": "2026-03-01T12:30:00Z",
            }
        ]
    )

    payload = {
        "full_name": "Jane Doe",
        "career_field": "Frontend Engineering",
        "target_role": "Senior React Developer",
        "location": "New York, NY",
    }
    res = client.put("/api/profile", json=payload)
    assert res.status_code == 200
    data = res.json()
    assert data["full_name"] == "Jane Doe"
    assert data["target_role"] == "Senior React Developer"
    assert data["location"] == "New York, NY"
