"""Pydantic schemas for Aptitude and Technical MCQ Tests.

Strictly follows project conventions:
- Exactly 10 questions per test
- Exactly 4 options per question
- Exactly 1 correct answer matching one of the options
- Detailed educational explanation
"""

from typing import Any, Dict, List, Literal, Optional
from pydantic import BaseModel, ConfigDict, Field


class MCQQuestionItem(BaseModel):
    """Single multiple-choice question item."""

    index: int = Field(..., ge=1, le=10, description="Question number from 1 to 10")
    question: str = Field(..., min_length=5, max_length=1000, description="Question stem text")
    options: List[str] = Field(..., min_length=4, max_length=4, description="Exactly 4 distinct choices")
    correct_answer: str = Field(..., min_length=1, max_length=500, description="The exact text of the correct choice")
    explanation: str = Field(..., min_length=5, max_length=2000, description="Educational explanation for why the answer is correct")
    category: Optional[str] = Field(default=None, max_length=100, description="Topic or subfield category")

    model_config = ConfigDict(populate_by_name=True)


class AptitudeMCQRequest(BaseModel):
    """Request payload for Aptitude MCQ generation."""

    difficulty: str = Field(default="Intermediate", max_length=50)

    model_config = ConfigDict(populate_by_name=True)


class TechnicalMCQRequest(BaseModel):
    """Request payload for Technical Role MCQ generation."""

    role: str = Field(default="Software Engineer", max_length=100)
    difficulty: str = Field(default="Intermediate", max_length=50)
    role_description: Optional[str] = Field(
        default=None,
        alias="roleDescription",
        max_length=500,
        description="Optional self-described candidate responsibilities or focus areas",
    )

    model_config = ConfigDict(populate_by_name=True)


class MCQResponse(BaseModel):
    """Authoritative response containing exactly 10 MCQ questions."""

    test_type: Literal["aptitude", "technical"] = Field(..., alias="testType")
    role: Optional[str] = Field(default=None)
    difficulty: str = Field(default="Intermediate")
    total_questions: int = Field(default=10, alias="totalQuestions")
    questions: List[MCQQuestionItem] = Field(..., min_length=10, max_length=10)

    model_config = ConfigDict(populate_by_name=True)


class MCQSaveRequest(BaseModel):
    """Payload to persist completed MCQ test in public.mcq_attempts."""

    test_type: Literal["aptitude", "technical"] = Field(..., alias="testType")
    role: Optional[str] = Field(default=None)
    difficulty: str = Field(default="Intermediate")
    questions: List[Dict[str, Any]] = Field(..., min_length=1)
    selected_answers: Dict[str, Any] = Field(..., alias="selectedAnswers")
    score: float = Field(..., ge=0.0, le=100.0)
    percentage: float = Field(..., ge=0.0, le=100.0)
    time_taken_seconds: Optional[int] = Field(default=None, alias="timeTakenSeconds")
    completed_at: Optional[str] = Field(default=None, alias="completedAt")

    model_config = ConfigDict(populate_by_name=True)


class MCQSaveResponse(BaseModel):
    """Response confirming successful persistence of MCQ test."""

    id: str
    status: str = "saved"
    persisted: bool = True
    message: str = "MCQ test result successfully recorded"


class MCQHistoryItem(BaseModel):
    """Summary representation of a past MCQ attempt for the History page."""

    id: str
    test_type: str = Field(..., alias="testType")
    role: Optional[str] = Field(default=None)
    difficulty: str = Field(default="Intermediate")
    score: float
    percentage: float
    total_questions: int = Field(default=10, alias="totalQuestions")
    completed_at: str = Field(..., alias="completedAt")

    model_config = ConfigDict(populate_by_name=True)


class MCQHistoryResponse(BaseModel):
    """List of authenticated user's past MCQ attempts."""

    attempts: List[MCQHistoryItem] = Field(default_factory=list)
    total: int = 0


class MCQAttemptDetailResponse(BaseModel):
    """Full detail of a saved MCQ attempt for review without AI regeneration."""

    id: str
    user_id: str = Field(..., alias="userId")
    test_type: str = Field(..., alias="testType")
    role: Optional[str] = Field(default=None)
    difficulty: str = Field(default="Intermediate")
    questions: List[Dict[str, Any]]
    selected_answers: Dict[str, Any] = Field(..., alias="selectedAnswers")
    score: float
    percentage: float
    total_questions: int = Field(default=10, alias="totalQuestions")
    completed_at: str = Field(..., alias="completedAt")

    model_config = ConfigDict(populate_by_name=True)

