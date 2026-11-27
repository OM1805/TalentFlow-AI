"""Pydantic schemas for Resume ATS Analysis.

Exact contract parity with the TypeScript Zod definitions from src/lib/resume-analysis.ts.
"""

from typing import List, Literal, Optional
from pydantic import BaseModel, Field


class MissingKeyword(BaseModel):
    """Schema for a missing keyword assessment."""

    keyword: str = Field(..., min_length=1)
    status: Literal["SUPPORTED", "POTENTIAL"]
    recommendation: str = Field(..., min_length=1)


class ScoreBreakdown(BaseModel):
    """6-dimension explainable ATS sub-scores (0-100)."""

    keywordMatch: float = Field(..., ge=0, le=100)
    skillsAlignment: float = Field(..., ge=0, le=100)
    experienceRelevance: float = Field(..., ge=0, le=100)
    summaryQuality: float = Field(..., ge=0, le=100)
    quantifiableAchievements: float = Field(..., ge=0, le=100)
    atsReadability: float = Field(..., ge=0, le=100)
    # Backwards compatibility aliases
    readability: Optional[float] = Field(None, ge=0, le=100)
    structureFormatting: Optional[float] = Field(None, ge=0, le=100)
    keywordRelevance: Optional[float] = Field(None, ge=0, le=100)
    skillsMatch: Optional[float] = Field(None, ge=0, le=100)
    roleAlignment: Optional[float] = Field(None, ge=0, le=100)
    contentQuality: Optional[float] = Field(None, ge=0, le=100)


class FactCheckStatus(BaseModel):
    """Result of deterministic fact-checking validation."""

    status: Literal["PASS", "FAIL"]
    isFactSafe: bool
    noNewEmployers: bool
    noNewDates: bool
    noInventedMetrics: bool
    fabricatedFacts: List[str] = Field(default_factory=list)
    unsupportedClaims: List[str] = Field(default_factory=list)
    changedDates: List[str] = Field(default_factory=list)
    changedMetrics: List[str] = Field(default_factory=list)
    changedResponsibilities: List[str] = Field(default_factory=list)
    changedEntities: List[str] = Field(default_factory=list)
    notes: str


class GeminiAtsResponse(BaseModel):
    """Direct structured response format requested from Gemini API."""

    ats_score: int = Field(..., ge=0, le=100)
    improved_ats_score: int = Field(..., ge=0, le=100)
    score_breakdown: ScoreBreakdown
    strengths: List[str] = Field(..., min_length=1)
    mistakes: List[str] = Field(..., min_length=1)
    missing_information: List[str] = Field(default_factory=list)
    suggestions: List[str] = Field(..., min_length=1)
    missing_keywords: List[MissingKeyword] = Field(default_factory=list)
    what_ai_improved: List[str] = Field(default_factory=list)
    improved_resume_text: str = Field(..., min_length=10)


class ResumeAnalysisResult(BaseModel):
    """Complete analysis output returned to clients, including fact_check."""

    ats_score: int
    improved_ats_score: int
    score_breakdown: ScoreBreakdown
    strengths: List[str]
    mistakes: List[str]
    missing_information: List[str]
    suggestions: List[str]
    missing_keywords: List[MissingKeyword]
    what_ai_improved: List[str]
    improved_resume_text: str
    fact_check: FactCheckStatus


class ResumeAnalysisRequest(BaseModel):
    """Request payload for POST /api/resume/analyze."""

    resume_text: str = Field(
        ...,
        min_length=10,
        max_length=100000,
        description="Plain text extracted from candidate resume.",
    )
    target_role: Optional[str] = Field(
        default="General Professional",
        max_length=100,
        description="Target job title or role.",
    )
    career_field: Optional[str] = Field(
        default="General",
        max_length=100,
        description="Industry or field.",
    )
    profession_description: Optional[str] = Field(
        default=None,
        max_length=5000,
        description="Optional custom description of profession responsibilities.",
    )


class ResumeSaveRequest(BaseModel):
    """Payload to persist resume analysis result to Supabase."""

    file_name: str
    file_type: Optional[str] = "application/pdf"
    file_size: Optional[int] = 0
    target_role: Optional[str] = "General Role"
    career_field: Optional[str] = "General"
    extracted_text: Optional[str] = ""
    ats_score: Optional[int] = None
    improved_ats_score: Optional[int] = None
    score_breakdown: Optional[dict] = None
    strengths: Optional[List[str]] = None
    mistakes: Optional[List[str]] = None
    missing_information: Optional[List[str]] = None
    suggestions: Optional[List[str]] = None
    missing_keywords: Optional[list] = None
    what_ai_improved: Optional[List[str]] = None
    improved_resume_text: Optional[str] = None
    fact_check: Optional[dict] = None


class ResumeSaveResponse(BaseModel):
    """Response returned after saving resume and analysis."""

    id: str
    resume_id: str
    status: str = "saved"
    persisted: bool = True
    message: str = "Resume analysis successfully saved"

