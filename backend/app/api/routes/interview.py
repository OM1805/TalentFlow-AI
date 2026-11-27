"""Mock Interview API Routes for FastAPI.

Strict AI Isolation:
- GROQ API is used EXCLUSIVELY for all Mock Interview AI and Whisper Speech-to-Text.
- Gemini is NEVER imported or referenced here.

Provides endpoints for:
- POST /api/interview/questions/role      (Role-based 5-slot question generation)
- POST /api/interview/questions/resume    (Resume-grounded 5-slot question generation)
- POST /api/interview/questions           (Alias for role-based question generation)
- POST /api/interview/evaluate            (Per-answer 6-category evaluation)
- POST /api/interview/evaluate-answer     (Alias for answer evaluation)
- POST /api/interview/report              (Final interview performance report)
- POST /api/interview/generate-report     (Alias for report generation)
- POST /api/interview/transcribe          (In-memory Groq Whisper STT)
"""

import logging
from typing import Any, List
from fastapi import APIRouter, Depends, File, HTTPException, UploadFile, status

from app.dependencies import get_authenticated_supabase_client, get_current_user
from app.models.interview import (
    AnswerEvaluationRequest,
    AnswerEvaluationResponse,
    AttentionMetrics,
    FinalReportRequest,
    FinalReportResponse,
    InterviewHistoryItem,
    InterviewHistoryResponse,
    InterviewSessionDetailResponse,
    InterviewSessionSaveRequest,
    InterviewSessionSaveResponse,
    QuestionSetResponse,
    ResumeQuestionRequest,
    RoleQuestionRequest,
    TranscriptionResponse,
)
from app.services.groq_interview import (
    GroqInterviewService,
    GroqServiceError,
    get_groq_interview_service,
)
from app.services.groq_transcription import (
    GroqTranscriptionError,
    GroqTranscriptionService,
    get_groq_transcription_service,
)

logger = logging.getLogger("interview_routes")

router = APIRouter(prefix="/api/interview", tags=["Mock Interview"])


# ==============================================================================
# 1. Question Generation Endpoints
# ==============================================================================

@router.post(
    "/questions/role",
    response_model=QuestionSetResponse,
    status_code=status.HTTP_200_OK,
    summary="Generate 5-slot role-based interview questions",
)
@router.post(
    "/questions",
    response_model=QuestionSetResponse,
    status_code=status.HTTP_200_OK,
    include_in_schema=False,
)
async def generate_role_questions(
    payload: RoleQuestionRequest,
    service: GroqInterviewService = Depends(get_groq_interview_service),
    current_user: Any = Depends(get_current_user),
):
    """Generates exactly 5 structured questions for a role-based interview."""
    try:
        return await service.generate_role_questions(
            role=payload.role,
            difficulty=payload.difficulty,
            role_description=payload.role_description,
        )
    except GroqServiceError as err:
        raise HTTPException(status_code=err.status_code, detail=err.message)
    except Exception as err:
        logger.error("Role question generation failure: %s", str(err))
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Could not prepare interview questions. Please try again.",
        )


@router.post(
    "/questions/resume",
    response_model=QuestionSetResponse,
    status_code=status.HTTP_200_OK,
    summary="Generate 5-slot resume-grounded interview questions",
)
async def generate_resume_questions(
    payload: ResumeQuestionRequest,
    service: GroqInterviewService = Depends(get_groq_interview_service),
    current_user: Any = Depends(get_current_user),
):
    """Generates exactly 5 questions strictly grounded in candidate resume text."""
    if len(payload.resume_text.strip()) < 10:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Resume text is too short to generate interview questions.",
        )

    try:
        return await service.generate_resume_questions(
            resume_text=payload.resume_text,
            target_role=payload.target_role,
            difficulty=payload.difficulty or "Intermediate",
            profession_description=payload.profession_description,
        )
    except GroqServiceError as err:
        raise HTTPException(status_code=err.status_code, detail=err.message)
    except Exception as err:
        logger.error("Resume question generation failure: %s", str(err))
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Could not prepare resume questions. Please try again.",
        )


# ==============================================================================
# 2. Answer Evaluation Endpoints
# ==============================================================================

@router.post(
    "/evaluate",
    response_model=AnswerEvaluationResponse,
    status_code=status.HTTP_200_OK,
    summary="Evaluate single answer across 6 categories with Groq AI",
)
@router.post(
    "/evaluate-answer",
    response_model=AnswerEvaluationResponse,
    status_code=status.HTTP_200_OK,
    include_in_schema=False,
)
async def evaluate_answer(
    payload: AnswerEvaluationRequest,
    service: GroqInterviewService = Depends(get_groq_interview_service),
    current_user: Any = Depends(get_current_user),
):
    """Evaluates candidate response across 6 scoring dimensions (0-100)."""
    if not payload.question.strip():
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Question is required.",
        )

    try:
        return await service.evaluate_answer(
            role=payload.role,
            difficulty=payload.difficulty,
            question=payload.question,
            transcript=payload.transcript,
            question_slot=payload.question_slot,
            interview_mode=payload.interview_mode,
            resume_context=payload.resume_context,
        )
    except GroqServiceError as err:
        raise HTTPException(status_code=err.status_code, detail=err.message)
    except Exception as err:
        logger.error("Answer evaluation failure: %s", str(err))
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Could not evaluate answer. Please try again.",
        )


# ==============================================================================
# 3. Final Report Endpoints
# ==============================================================================

@router.post(
    "/report",
    response_model=FinalReportResponse,
    status_code=status.HTTP_200_OK,
    summary="Generate aggregated performance report with mathematical scoring",
)
@router.post(
    "/generate-report",
    response_model=FinalReportResponse,
    status_code=status.HTTP_200_OK,
    include_in_schema=False,
)
async def generate_report(
    payload: FinalReportRequest,
    service: GroqInterviewService = Depends(get_groq_interview_service),
    current_user: Any = Depends(get_current_user),
):
    """Generates final performance report, excluding skipped questions from averages."""
    try:
        return await service.generate_final_report(
            role=payload.role,
            difficulty=payload.difficulty,
            answers=payload.answers,
        )
    except GroqServiceError as err:
        raise HTTPException(status_code=err.status_code, detail=err.message)
    except Exception as err:
        logger.error("Final report generation failure: %s", str(err))
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Could not generate final report. Please try again.",
        )


# ==============================================================================
# 4. Speech-to-Text Transcription Endpoint
# ==============================================================================

@router.post(
    "/transcribe",
    response_model=TranscriptionResponse,
    status_code=status.HTTP_200_OK,
    summary="Transcribe spoken audio in-memory with Groq Whisper",
)
async def transcribe_audio(
    file: UploadFile = File(..., description="Spoken audio clip (e.g. webm, wav, mp3)"),
    transcription_service: GroqTranscriptionService = Depends(get_groq_transcription_service),
    current_user: Any = Depends(get_current_user),
):
    """In-memory speech-to-text transcription via Groq Whisper. Zero audio persistence."""
    if not file.filename:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Uploaded audio must have a valid filename.",
        )

    # Read bytes strictly in memory
    audio_content = await file.read()
    if len(audio_content) == 0:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="The recording was empty. Please record your answer again.",
        )

    try:
        transcript_text = await transcription_service.transcribe_audio_bytes(
            audio_bytes=audio_content,
            filename=file.filename,
            content_type=file.content_type,
        )
        return TranscriptionResponse(text=transcript_text)
    except GroqTranscriptionError as err:
        raise HTTPException(status_code=err.status_code, detail=err.message)
    except Exception as err:
        logger.error("Unexpected transcription failure: %s", str(err))
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="We couldn't transcribe your answer. Please try again.",
        )


# ==============================================================================
# 5. Persistence & History Endpoints (Supabase with RLS)
# ==============================================================================

@router.post(
    "/save",
    response_model=InterviewSessionSaveResponse,
    status_code=status.HTTP_201_CREATED,
    summary="Save completed interview session to Supabase with RLS",
)
@router.post(
    "/save-session",
    response_model=InterviewSessionSaveResponse,
    status_code=status.HTTP_201_CREATED,
    include_in_schema=False,
)
@router.post(
    "/session",
    response_model=InterviewSessionSaveResponse,
    status_code=status.HTTP_201_CREATED,
    include_in_schema=False,
)
async def save_interview_session(
    payload: InterviewSessionSaveRequest,
    current_user: Any = Depends(get_current_user),
    supabase_client: Any = Depends(get_authenticated_supabase_client),
):
    """Persists completed interview session to Supabase public.interview_sessions.

    Guarantees user_id matches authenticated token and adheres to RLS.
    """
    try:
        user_id = getattr(current_user, "id", None)
        if not user_id and isinstance(current_user, dict):
            user_id = current_user.get("id")
        if not user_id:
            user_id = str(current_user)

        final_report_dict = dict(payload.final_report)
        if payload.attention is not None:
            final_report_dict["attention"] = payload.attention.model_dump()

        record = {
            "user_id": str(user_id),
            "interview_type": payload.interview_type,
            "role": payload.role,
            "difficulty": payload.difficulty,
            "overall_score": payload.overall_score,
            "category_scores": payload.category_scores,
            "questions": payload.questions,
            "final_report": final_report_dict,
        }

        response = supabase_client.from_("interview_sessions").insert(record).execute()
        if not response or not response.data or len(response.data) == 0:
            raise HTTPException(
                status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
                detail="Failed to save interview session to database.",
            )

        saved_id = str(response.data[0]["id"])
        return InterviewSessionSaveResponse(
            id=saved_id,
            status="saved",
            persisted=True,
            message="Interview session successfully recorded",
        )
    except HTTPException:
        raise
    except Exception as err:
        logger.error("Failed to save interview session: %s", str(err))
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Could not save interview session: {str(err)}",
        )


@router.get(
    "/history",
    response_model=InterviewHistoryResponse,
    status_code=status.HTTP_200_OK,
    summary="Get authenticated user's interview history",
)
async def get_interview_history(
    current_user: Any = Depends(get_current_user),
    supabase_client: Any = Depends(get_authenticated_supabase_client),
):
    """Retrieves all past interview sessions for the authenticated user, newest first."""
    try:
        user_id = getattr(current_user, "id", None)
        if not user_id and isinstance(current_user, dict):
            user_id = current_user.get("id")
        if not user_id:
            user_id = str(current_user)

        response = (
            supabase_client.from_("interview_sessions")
            .select("id, interview_type, role, difficulty, overall_score, category_scores, final_report, created_at")
            .eq("user_id", str(user_id))
            .order("created_at", desc=True)
            .execute()
        )

        items: List[InterviewHistoryItem] = []
        for row in (response.data or []):
            final_rep = row.get("final_report") or {}
            attention_data = final_rep.get("attention") if isinstance(final_rep, dict) else None
            items.append(
                InterviewHistoryItem(
                    id=str(row.get("id")),
                    interview_type=row.get("interview_type", "role_based"),
                    role=row.get("role", "Software Engineer"),
                    difficulty=row.get("difficulty", "Intermediate"),
                    overall_score=row.get("overall_score"),
                    created_at=str(row.get("created_at")),
                    category_scores=row.get("category_scores") or {},
                    attention=attention_data,
                )
            )

        return InterviewHistoryResponse(sessions=items, total=len(items))
    except HTTPException:
        raise
    except Exception as err:
        logger.error("Failed to retrieve interview history: %s", str(err))
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Could not load interview history.",
        )


@router.get(
    "/session/{session_id}",
    response_model=InterviewSessionDetailResponse,
    status_code=status.HTTP_200_OK,
    summary="Get saved interview session detail by ID",
)
async def get_interview_session_detail(
    session_id: str,
    current_user: Any = Depends(get_current_user),
    supabase_client: Any = Depends(get_authenticated_supabase_client),
):
    """Retrieves full saved session detail without triggering AI regeneration."""
    try:
        user_id = getattr(current_user, "id", None)
        if not user_id and isinstance(current_user, dict):
            user_id = current_user.get("id")
        if not user_id:
            user_id = str(current_user)

        response = (
            supabase_client.from_("interview_sessions")
            .select("*")
            .eq("id", session_id)
            .eq("user_id", str(user_id))
            .single()
            .execute()
        )

        if not response or not response.data:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Interview session not found or access denied.",
            )

        data = response.data
        return InterviewSessionDetailResponse(
            id=str(data.get("id")),
            user_id=str(data.get("user_id")),
            interview_type=data.get("interview_type", "role_based"),
            role=data.get("role", "Software Engineer"),
            difficulty=data.get("difficulty", "Intermediate"),
            overall_score=data.get("overall_score"),
            category_scores=data.get("category_scores") or {},
            questions=data.get("questions") or [],
            final_report=data.get("final_report") or {},
            created_at=str(data.get("created_at")),
        )
    except HTTPException:
        raise
    except Exception as err:
        logger.error("Failed to fetch session detail: %s", str(err))
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Could not retrieve interview session.",
        )

