"""Resume routes for FastAPI.

Provides endpoints for:
- POST /api/resume/parse   (Resume text extraction)
- POST /api/resume/analyze (Gemini ATS analysis, scoring, and fact-checking)
"""

import logging
from typing import Any, Dict, List, Optional
from fastapi import APIRouter, Depends, File, HTTPException, UploadFile, status
from pydantic import BaseModel

from app.dependencies import get_authenticated_supabase_client, get_current_user
from app.models.resume_analysis import (
    ResumeAnalysisRequest,
    ResumeAnalysisResult,
)
from app.services.gemini_resume import (
    GeminiResumeAnalyzer,
    GeminiServiceError,
    get_gemini_analyzer,
)
from app.services.resume_parser import (
    MAX_RESUME_SIZE_BYTES,
    ResumeParserError,
    parse_resume_bytes,
)

logger = logging.getLogger("resume_routes")

router = APIRouter(prefix="/api/resume", tags=["Resume"])


class ResumeParseResponse(BaseModel):
    """Structured response model for resume parsing."""

    filename: str
    file_type: str
    text: str
    character_count: int
    page_count: int


class ResumeHistoryItem(BaseModel):
    """Summary item for user's past resume analyses."""

    id: str
    resume_id: Optional[str] = None
    file_name: str
    target_role: str
    career_field: Optional[str] = None
    ats_score: Optional[int] = None
    improved_ats_score: Optional[int] = None
    created_at: str


class ResumeHistoryResponse(BaseModel):
    """Response model for list of resume analyses."""

    analyses: List[ResumeHistoryItem]
    total: int



@router.post(
    "/parse",
    response_model=ResumeParseResponse,
    status_code=status.HTTP_200_OK,
    summary="Parse resume text from PDF or DOCX",
    description=(
        "Accepts a resume document as multipart/form-data, extracts plain text, "
        "and normalizes whitespace. Temporary in-memory processing only."
    ),
)
async def parse_resume(
    file: UploadFile = File(...),
    current_user: Any = Depends(get_current_user),
):
    """Parses text from an uploaded PDF or DOCX file."""
    if not file.filename:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Uploaded file must have a valid filename.",
        )

    # Read bytes into memory
    content = await file.read()

    if len(content) > MAX_RESUME_SIZE_BYTES:
        raise HTTPException(
            status_code=status.HTTP_413_REQUEST_ENTITY_TOO_LARGE,
            detail="File size exceeds the 20 MB limit.",
        )

    try:
        result = parse_resume_bytes(
            file_bytes=content,
            file_name=file.filename,
            file_type=file.content_type,
        )
        return result
    except ResumeParserError as err:
        raise HTTPException(
            status_code=err.status_code,
            detail=err.message,
        )
    except Exception as err:
        logger.error("Unexpected parsing failure: %s", str(err))
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"An unexpected parsing error occurred: {str(err)}",
        )


@router.post(
    "/analyze",
    response_model=ResumeAnalysisResult,
    status_code=status.HTTP_200_OK,
    summary="Analyze resume with Google Gemini ATS auditor",
    description=(
        "Evaluates resume text against a target role, computes ATS compatibility scores, "
        "identifies missing keywords, generates a fact-safe rewrite, and runs deterministic "
        "sanitization and fact-checking."
    ),
)
async def analyze_resume(
    payload: ResumeAnalysisRequest,
    analyzer: GeminiResumeAnalyzer = Depends(get_gemini_analyzer),
    current_user: Any = Depends(get_current_user),
):
    """Performs AI-powered ATS analysis using Google Gemini with strict fact-preservation."""
    resume_text = payload.resume_text.strip()
    if not resume_text or len(resume_text) < 10:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Resume text is empty or too short to analyze.",
        )

    try:
        result = await analyzer.analyze_resume(
            resume_text=resume_text,
            target_role=payload.target_role,
            career_field=payload.career_field,
            profession_description=payload.profession_description,
        )
        return result
    except GeminiServiceError as err:
        raise HTTPException(
            status_code=err.status_code,
            detail=err.message,
        )
    except Exception as err:
        logger.error("Analysis execution failure: %s", str(err))
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="An error occurred during resume analysis. Please try again.",
        )


@router.get(
    "/history",
    response_model=ResumeHistoryResponse,
    status_code=status.HTTP_200_OK,
    summary="Get authenticated user's resume analysis history",
    description="Fetches user's saved resume analyses from Supabase scoped to authenticated user ID.",
)
async def get_resume_history(
    current_user: Any = Depends(get_current_user),
    supabase_client: Any = Depends(get_authenticated_supabase_client),
):
    """Retrieves chronological list of saved resume analyses for the current user."""
    try:
        user_id = getattr(current_user, "id", None)
        if not user_id and isinstance(current_user, dict):
            user_id = current_user.get("id")
        if not user_id:
            user_id = str(current_user)

        response = (
            supabase_client.from_("analyses")
            .select("id, resume_id, ats_score, improved_ats_score, created_at, resumes(file_name, target_role, career_field)")
            .eq("user_id", str(user_id))
            .order("created_at", desc=True)
            .execute()
        )

        items: List[ResumeHistoryItem] = []
        for row in (response.data or []):
            resume_info = row.get("resumes") or {}
            if isinstance(resume_info, list) and len(resume_info) > 0:
                resume_info = resume_info[0]
            elif not isinstance(resume_info, dict):
                resume_info = {}

            items.append(
                ResumeHistoryItem(
                    id=str(row.get("id")),
                    resume_id=str(row.get("resume_id")) if row.get("resume_id") else None,
                    file_name=resume_info.get("file_name") or "Resume Document",
                    target_role=resume_info.get("target_role") or "General Role",
                    career_field=resume_info.get("career_field"),
                    ats_score=row.get("ats_score"),
                    improved_ats_score=row.get("improved_ats_score"),
                    created_at=str(row.get("created_at")),
                )
            )

        return ResumeHistoryResponse(analyses=items, total=len(items))
    except HTTPException:
        raise
    except Exception as err:
        logger.error("Failed to retrieve resume history: %s", str(err))
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Could not load resume analysis history.",
        )


@router.get(
    "/analysis/{analysis_id}",
    status_code=status.HTTP_200_OK,
    summary="Get saved resume analysis detail by ID",
    description="Retrieves a full saved resume analysis with joined resume metadata.",
)
async def get_resume_analysis_detail(
    analysis_id: str,
    current_user: Any = Depends(get_current_user),
    supabase_client: Any = Depends(get_authenticated_supabase_client),
):
    """Retrieves full saved analysis detail for the authenticated user without regenerating."""
    try:
        user_id = getattr(current_user, "id", None)
        if not user_id and isinstance(current_user, dict):
            user_id = current_user.get("id")
        if not user_id:
            user_id = str(current_user)

        response = (
            supabase_client.from_("analyses")
            .select("*, resumes(*)")
            .eq("id", analysis_id)
            .eq("user_id", str(user_id))
            .single()
            .execute()
        )

        if not response or not response.data:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Resume analysis not found or access denied.",
            )

        return response.data
    except HTTPException:
        raise
    except Exception as err:
        err_dict = err.args[0] if err.args and isinstance(err.args[0], dict) else {}
        if getattr(err, "code", None) == "PGRST116" or err_dict.get("code") == "PGRST116" or "0 rows" in str(err):
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Resume analysis not found or access denied.",
            )
        logger.error("Failed to fetch resume analysis detail: %s", str(err))
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Could not retrieve resume analysis.",
        )

