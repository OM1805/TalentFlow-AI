"""Integration test suite for Accurate Mock Interview Answer Analysis.

Tests:
1. Strict grounding in candidate transcript, role, and question
2. Technical keyword and concept detection
3. Missing technical points and architectural gaps
4. Interviewer-style verdict and model spoken answer
5. Estimated delivery and confidence telemetry compatibility
6. Resume-based grounded evaluation
7. Non-substantive transcript handling
8. Comprehensive final report generation with overall hiring verdict
"""

import pytest
from fastapi.testclient import TestClient
from unittest.mock import patch, MagicMock

from app.main import app
from app.dependencies import get_current_user
from app.models.interview import AnswerEvaluationRequest, FinalReportRequest


@pytest.fixture
def mock_user():
    user = MagicMock()
    user.id = "test-user-uuid-12345"
    user.email = "candidate@proofread.career"
    return user


@pytest.fixture
def client(mock_user):
    app.dependency_overrides[get_current_user] = lambda: mock_user
    yield TestClient(app)
    app.dependency_overrides.clear()


def test_evaluate_answer_grounded_in_transcript(client):
    """Verifies evaluation detects exact spoken technologies and produces grounded strengths, missing points, and verdict."""
    payload = {
        "role": "Backend Developer",
        "difficulty": "Intermediate",
        "question": "How do you design and structure a high-performance REST API in FastAPI?",
        "transcript": "Basically, I use FastAPI with Pydantic for request validation and dependency injection for database sessions. For data persistence, I use PostgreSQL with SQLAlchemy ORM and asyncpg driver. I implement connection pooling with pool size of 20. For background jobs, I use Celery with Redis broker.",
        "questionIndex": 1,
        "questionSlot": "slot_1",
        "interview_mode": "role",
        "resume_context": None,
    }

    response = client.post("/api/interview/evaluate", json=payload)
    assert response.status_code == 200, response.text

    data = response.json()
    assert "scores" in data
    assert "answerScore" in data
    assert "verdict" in data and len(data["verdict"]) > 0
    assert "detectedKeywords" in data
    assert "missingPoints" in data
    assert "strengths" in data and len(data["strengths"]) > 0
    assert "improvements" in data and len(data["improvements"]) > 0
    assert "betterAnswer" in data and len(data["betterAnswer"]) > 20

    # Verify score is non-zero and reasonable for a detailed answer
    assert data["answerScore"] >= 60

    # Verify 6 category scores
    scores = data["scores"]
    for cat in ["englishQuality", "grammar", "sentenceFormation", "clarity", "relevance", "answerQuality"]:
        assert cat in scores
        assert 0 <= scores[cat] <= 100

    # Verify detected keywords include spoken tech stack
    detected_lower = [k.lower() for k in data["detectedKeywords"]]
    found_any = any(tech in detected_lower for tech in ["fastapi", "postgresql", "sqlalchemy", "pydantic", "redis", "celery", "asyncpg"])
    assert found_any, f"Expected detected keywords to contain spoken tech, got {data['detectedKeywords']}"


def test_evaluate_answer_resume_based_grounding(client):
    """Verifies resume-based interview evaluation utilizes resume context."""
    resume_text = "Senior Python Developer with 5 years experience building distributed microservices using FastAPI, Kafka, Docker, and Kubernetes on AWS."
    payload = {
        "role": "Senior Backend Developer",
        "difficulty": "Advanced",
        "question": "Describe how you architected microservices using Kafka and Kubernetes as mentioned in your experience.",
        "transcript": "In my previous project, I designed event-driven microservices with FastAPI producing events to Apache Kafka topics. We deployed the containers to an AWS EKS Kubernetes cluster using Helm charts with autoscaling policies.",
        "questionIndex": 3,
        "questionSlot": "slot_3",
        "interview_mode": "resume",
        "resume_context": resume_text,
    }

    response = client.post("/api/interview/evaluate", json=payload)
    assert response.status_code == 200, response.text

    data = response.json()
    assert data["answerScore"] >= 70
    assert len(data["verdict"]) > 0
    assert len(data["strengths"]) > 0
    assert len(data["betterAnswer"]) > 20


def test_evaluate_answer_non_substantive_transcript(client):
    """Verifies non-substantive transcripts return 0 scores, clear verdict, and model answer."""
    payload = {
        "role": "Frontend Developer",
        "difficulty": "Intermediate",
        "question": "What is the Virtual DOM and how does React reconciliation work?",
        "transcript": "...",
        "questionIndex": 2,
        "questionSlot": "slot_2",
        "interview_mode": "role",
        "resume_context": None,
    }

    response = client.post("/api/interview/evaluate", json=payload)
    assert response.status_code == 200, response.text

    data = response.json()
    assert data["answerScore"] == 0
    assert all(score == 0 for score in data["scores"].values())
    assert "no substantive" in data["verdict"].lower() or "not provided" in data["verdict"].lower() or "did not speak" in data["verdict"].lower()
    assert len(data["betterAnswer"]) > 20


def test_final_report_generation_with_verdict(client):
    """Verifies final report produces cohesive summary, overall verdict, and aggregates question feedback."""
    payload = {
        "role": "Backend Developer",
        "difficulty": "Intermediate",
        "interview_mode": "role",
        "resume_context": None,
        "answers": [
            {
                "question": "How do you design a REST API in FastAPI?",
                "transcript": "I use FastAPI routers, Pydantic schemas for request and response validation, and dependency injection.",
                "status": "answered",
                "scores": {
                    "englishQuality": 85,
                    "grammar": 85,
                    "sentenceFormation": 80,
                    "clarity": 85,
                    "relevance": 90,
                    "answerQuality": 85,
                },
                "verdict": "Clear understanding of core FastAPI patterns.",
                "strengths": ["Mentioned routers and Pydantic validation"],
                "improvements": ["Could elaborate on error handling"],
                "betterAnswer": "I structure FastAPI apps using APIRouter...",
            },
            {
                "question": "How do you handle database migrations?",
                "transcript": "I use Alembic with SQLAlchemy to auto-generate and apply schema migrations.",
                "status": "answered",
                "scores": {
                    "englishQuality": 80,
                    "grammar": 80,
                    "sentenceFormation": 80,
                    "clarity": 80,
                    "relevance": 85,
                    "answerQuality": 80,
                },
                "verdict": "Direct answer identifying standard tooling.",
                "strengths": ["Identified Alembic correctly"],
                "improvements": ["Explain rollback procedures"],
                "betterAnswer": "I maintain schema changes via Alembic...",
            },
        ],
    }

    response = client.post("/api/interview/report", json=payload)
    assert response.status_code == 200, response.text

    data = response.json()
    assert "summary" in data and len(data["summary"]) > 0
    assert "overallVerdict" in data and len(data["overallVerdict"]) > 0
    assert "overallStrengths" in data and len(data["overallStrengths"]) > 0
    assert "overallImprovements" in data and len(data["overallImprovements"]) > 0
    assert "nextSteps" in data and len(data["nextSteps"]) > 0
