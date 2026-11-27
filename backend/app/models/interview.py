"""Pydantic schemas for Mock Interview AI and Speech-to-Text.

Strict parity with TypeScript definitions from src/lib/interview/config.ts
and src/lib/interview/interview.functions.ts.
"""

from typing import Any, Dict, List, Literal, Optional
from pydantic import BaseModel, ConfigDict, Field


ROLES = [
    "Software Engineer",
    "Frontend Developer",
    "Backend Developer",
    "Data Analyst",
    "Data Scientist",
    "Product Manager",
    "Marketing",
    "HR",
    "Finance",
    "Other",
]

DIFFICULTIES = ["Beginner", "Intermediate", "Advanced"]

SCORE_CATEGORY_KEYS = [
    "englishQuality",
    "grammar",
    "sentenceFormation",
    "clarity",
    "relevance",
    "answerQuality",
]

SCORE_CATEGORY_LABELS = {
    "englishQuality": "English Quality",
    "grammar": "Grammar",
    "sentenceFormation": "Sentence Formation",
    "clarity": "Clarity",
    "relevance": "Relevance",
    "answerQuality": "Answer Quality",
}


class EvaluationScores(BaseModel):
    """The six required Mock Interview evaluation dimensions (0-100)."""

    englishQuality: int = Field(..., ge=0, le=100, description="Fluency, vocabulary, and phrasing (0-100)")
    grammar: int = Field(..., ge=0, le=100, description="Grammatical accuracy and verb tenses (0-100)")
    sentenceFormation: int = Field(..., ge=0, le=100, description="Sentence structure, flow, and cohesion (0-100)")
    clarity: int = Field(..., ge=0, le=100, description="Directness and lucidity of expression (0-100)")
    relevance: int = Field(..., ge=0, le=100, description="Directness addressing the interview question (0-100)")
    answerQuality: int = Field(..., ge=0, le=100, description="Depth and technical/domain correctness (0-100)")

    model_config = ConfigDict(populate_by_name=True)


class RoleQuestionRequest(BaseModel):
    """Request payload for role-based question generation."""

    role: str = Field(default="Software Engineer", max_length=100)
    difficulty: str = Field(default="Intermediate", max_length=50)
    role_description: Optional[str] = Field(
        default=None,
        alias="roleDescription",
        max_length=500,
        description="Optional self-described candidate responsibilities or focus areas",
    )

    model_config = ConfigDict(populate_by_name=True)


class ResumeQuestionRequest(BaseModel):
    """Request payload for resume-grounded question generation."""

    resume_text: str = Field(
        ...,
        alias="resumeText",
        min_length=10,
        max_length=100000,
        description="Raw or parsed candidate resume text",
    )
    target_role: Optional[str] = Field(
        default="Software Engineer",
        alias="targetRole",
        max_length=100,
    )
    difficulty: Optional[str] = Field(default="Intermediate", max_length=50)
    profession_description: Optional[str] = Field(
        default=None,
        alias="professionDescription",
        max_length=500,
    )

    model_config = ConfigDict(populate_by_name=True)


class InterviewQuestion(BaseModel):
    """Single interview question item with slot and metadata."""

    index: int = Field(..., ge=1, le=5)
    text: str = Field(..., min_length=5, max_length=500)
    slot: str = Field(..., description="introduction, fundamental, practical, problem_solving, or behavioral")
    category: str = Field(..., description="Human-readable category label")


class QuestionSetResponse(BaseModel):
    """Response containing exactly 5 generated interview questions."""

    questions: List[str] = Field(..., min_length=5, max_length=5)
    details: Optional[List[InterviewQuestion]] = Field(default=None)


class AnswerEvaluationRequest(BaseModel):
    """Request payload for evaluating one candidate answer."""

    role: str = Field(default="Software Engineer", max_length=100)
    difficulty: str = Field(default="Intermediate", max_length=50)
    question: str = Field(..., min_length=1, max_length=2000)
    transcript: str = Field(default="", max_length=20000)
    question_index: Optional[int] = Field(default=None, alias="questionIndex")
    question_slot: Optional[str] = Field(default=None, alias="questionSlot")
    interview_mode: Optional[str] = Field(default="role_based", alias="interviewMode")
    resume_context: Optional[str] = Field(default=None, alias="resumeContext", max_length=10000)

    model_config = ConfigDict(populate_by_name=True)


class AnswerEvaluationResponse(BaseModel):
    """Evaluation output for one candidate answer."""

    scores: EvaluationScores
    strengths: List[str] = Field(..., min_length=1)
    improvements: List[str] = Field(..., min_length=1)
    betterAnswer: str = Field(..., min_length=10, max_length=2000)
    answerScore: int = Field(..., ge=0, le=100, description="Arithmetic mean of the 6 category scores")
    verdict: Optional[str] = Field(default=None, description="Concise interviewer-style verdict on the response")
    missingPoints: Optional[List[str]] = Field(default_factory=list, description="Specific concepts or expected points omitted from the transcript")
    detectedKeywords: Optional[List[str]] = Field(default_factory=list, description="Verified concepts and technologies recognized in the transcript")

    model_config = ConfigDict(populate_by_name=True)


class AnswerRecordInput(BaseModel):
    """Answer record representation for final report computation."""

    question: str
    transcript: str = ""
    status: Literal["answered", "skipped"] = "answered"
    scores: Optional[Dict[str, float]] = None
    strengths: Optional[List[str]] = None
    improvements: Optional[List[str]] = None
    verdict: Optional[str] = None
    betterAnswer: Optional[str] = None


class FinalReportRequest(BaseModel):
    """Request payload for generating the final interview report."""

    role: str = Field(default="Software Engineer", max_length=100)
    difficulty: str = Field(default="Intermediate", max_length=50)
    answers: List[AnswerRecordInput] = Field(..., min_length=1, max_length=10)


class FinalReportResponse(BaseModel):
    """Complete aggregated mock interview final report."""

    overallScore: Optional[int] = None
    categoryScores: Optional[Dict[str, int]] = None
    overallStrengths: List[str] = Field(default_factory=list)
    overallImprovements: List[str] = Field(default_factory=list)
    nextSteps: List[str] = Field(default_factory=list)
    summary: str = ""
    allSkipped: bool = False
    overallVerdict: Optional[str] = Field(default=None, description="Executive interviewer hiring verdict")

    model_config = ConfigDict(populate_by_name=True)


class AttentionMetrics(BaseModel):
    """Real attention telemetry captured during interview monitoring."""

    attentionPercentage: int = Field(default=100, ge=0, le=100)
    lookAwayIncidents: int = Field(default=0, ge=0)
    finalWarningCount: str = Field(default="0 / 2")
    attentionStatus: str = Field(default="Good Attention")
    monitoredMs: Optional[int] = Field(default=0)
    attentionMs: Optional[int] = Field(default=0)
    awayMs: Optional[int] = Field(default=0)
    blinkCount: Optional[int] = Field(default=0)


class InterviewSessionSaveRequest(BaseModel):
    """Payload to persist completed interview session in public.interview_sessions."""

    user_id: Optional[str] = Field(default=None, description="Supabase user ID if authenticated")
    interview_type: Literal["role_based", "resume_based"] = "role_based"
    role: str = Field(default="Frontend Developer", max_length=100)
    difficulty: str = Field(default="Intermediate", max_length=50)
    overall_score: Optional[float] = Field(default=None, ge=0, le=100)
    category_scores: Dict[str, Any] = Field(default_factory=dict)
    questions: List[Dict[str, Any]] = Field(default_factory=list)
    final_report: Dict[str, Any] = Field(default_factory=dict)
    attention: Optional[AttentionMetrics] = Field(default=None)


class InterviewSessionSaveResponse(BaseModel):
    """Response returned upon persisting interview session."""

    id: str
    status: str = "saved"
    persisted: bool = True
    message: str = "Interview session successfully recorded"


class InterviewHistoryItem(BaseModel):
    """Summary item representing one saved interview session in history."""

    id: str
    interview_type: str
    role: str
    difficulty: str
    overall_score: Optional[float] = None
    created_at: str
    category_scores: Dict[str, Any] = Field(default_factory=dict)
    attention: Optional[Dict[str, Any]] = None


class InterviewHistoryResponse(BaseModel):
    """Response payload containing list of user's past interview sessions."""

    sessions: List[InterviewHistoryItem] = Field(default_factory=list)
    total: int = 0


class InterviewSessionDetailResponse(BaseModel):
    """Full detail of a saved interview session and its final report."""

    id: str
    user_id: str
    interview_type: str
    role: str
    difficulty: str
    overall_score: Optional[float] = None
    category_scores: Dict[str, Any] = Field(default_factory=dict)
    questions: List[Dict[str, Any]] = Field(default_factory=list)
    final_report: Dict[str, Any] = Field(default_factory=dict)
    created_at: str


class TranscriptionResponse(BaseModel):
    """Response payload for Groq Whisper transcription."""

    text: str = Field(..., description="Transcribed spoken audio text")

