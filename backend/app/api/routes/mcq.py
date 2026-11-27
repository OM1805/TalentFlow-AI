"""API routes for Aptitude and Technical MCQ generation.

Endpoints:
- POST /api/mcq/aptitude   (Generate 10-question Aptitude test)
- POST /api/mcq/technical  (Generate 10-question Technical Role test)
"""

from datetime import datetime, timezone
import logging
from typing import Any, List
from fastapi import APIRouter, Depends, HTTPException, status

from app.dependencies import get_authenticated_supabase_client, get_current_user
from app.models.mcq import (
    AptitudeMCQRequest,
    MCQAttemptDetailResponse,
    MCQHistoryItem,
    MCQHistoryResponse,
    MCQResponse,
    MCQSaveRequest,
    MCQSaveResponse,
    TechnicalMCQRequest,
)
from app.services.groq_mcq import GroqMCQService, GroqMCQServiceError, get_groq_mcq_service

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/api/mcq", tags=["MCQ Tests"])


@router.post(
    "/aptitude",
    response_model=MCQResponse,
    status_code=status.HTTP_200_OK,
    summary="Generate 10-question Aptitude MCQ test",
)
@router.post(
    "/generate/aptitude",
    response_model=MCQResponse,
    status_code=status.HTTP_200_OK,
    include_in_schema=False,
)
async def generate_aptitude_mcq(
    payload: AptitudeMCQRequest = AptitudeMCQRequest(),
    service: GroqMCQService = Depends(get_groq_mcq_service),
    current_user: Any = Depends(get_current_user),
):
    """Generates exactly 10 aptitude questions in a single Groq request using GROQ_MCQ_API_KEY."""
    try:
        return await service.generate_aptitude_mcq(difficulty=payload.difficulty)
    except GroqMCQServiceError as err:
        raise HTTPException(status_code=err.status_code, detail=err.message)
    except Exception as err:
        logger.error("Aptitude MCQ generation failure: %s", str(err))
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Could not generate aptitude test questions. Please try again.",
        )


@router.post(
    "/technical",
    response_model=MCQResponse,
    status_code=status.HTTP_200_OK,
    summary="Generate 10-question Technical Role MCQ test",
)
@router.post(
    "/generate/technical",
    response_model=MCQResponse,
    status_code=status.HTTP_200_OK,
    include_in_schema=False,
)
async def generate_technical_mcq(
    payload: TechnicalMCQRequest,
    service: GroqMCQService = Depends(get_groq_mcq_service),
    current_user: Any = Depends(get_current_user),
):
    """Generates exactly 10 technical questions for a job role in a single Groq request using GROQ_MCQ_API_KEY."""
    try:
        return await service.generate_technical_mcq(
            role=payload.role,
            difficulty=payload.difficulty,
            role_description=payload.role_description,
        )
    except GroqMCQServiceError as err:
        raise HTTPException(status_code=err.status_code, detail=err.message)
    except Exception as err:
        logger.error("Technical MCQ generation failure: %s", str(err))
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Could not generate technical test questions. Please try again.",
        )


@router.post(
    "/save",
    response_model=MCQSaveResponse,
    status_code=status.HTTP_200_OK,
    summary="Persist completed MCQ test result",
)
async def save_mcq_result(
    payload: MCQSaveRequest,
    current_user: Any = Depends(get_current_user),
    supabase_client: Any = Depends(get_authenticated_supabase_client),
):
    """Persists completed MCQ attempt to Supabase public.mcq_attempts.

    Guarantees user_id matches authenticated token and adheres to RLS.
    Does NOT call any Groq AI endpoint.
    """
    try:
        user_id = getattr(current_user, "id", None)
        if not user_id and isinstance(current_user, dict):
            user_id = current_user.get("id")
        if not user_id:
            user_id = str(current_user)

        completed_at = payload.completed_at or datetime.now(timezone.utc).isoformat()

        record = {
            "user_id": str(user_id),
            "test_type": payload.test_type,
            "role": payload.role,
            "difficulty": payload.difficulty,
            "questions": payload.questions,
            "answers": list(payload.selected_answers.values()),
            "selected_answers": payload.selected_answers,
            "score": payload.score,
            "total_questions": len(payload.questions),
            "percentage": payload.percentage,
            "time_taken_seconds": payload.time_taken_seconds,
            "completed_at": completed_at,
        }

        response = supabase_client.from_("mcq_attempts").insert(record).execute()
        if not response or not response.data or len(response.data) == 0:
            raise HTTPException(
                status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
                detail="Failed to save MCQ result to database.",
            )

        saved_id = str(response.data[0]["id"])
        return MCQSaveResponse(
            id=saved_id,
            status="saved",
            persisted=True,
            message="MCQ test result successfully recorded",
        )
    except HTTPException:
        raise
    except Exception as err:
        logger.error("Failed to save MCQ result: %s", str(err))
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Could not save MCQ result: {str(err)}",
        )


@router.get(
    "/history",
    response_model=MCQHistoryResponse,
    status_code=status.HTTP_200_OK,
    summary="Get authenticated user's MCQ history",
)
async def get_mcq_history(
    current_user: Any = Depends(get_current_user),
    supabase_client: Any = Depends(get_authenticated_supabase_client),
):
    """Retrieves all past MCQ attempts for the authenticated user, newest first."""
    try:
        user_id = getattr(current_user, "id", None)
        if not user_id and isinstance(current_user, dict):
            user_id = current_user.get("id")
        if not user_id:
            user_id = str(current_user)

        response = (
            supabase_client.from_("mcq_attempts")
            .select("id, test_type, role, difficulty, score, percentage, total_questions, completed_at, created_at")
            .eq("user_id", str(user_id))
            .order("created_at", desc=True)
            .execute()
        )

        items: List[MCQHistoryItem] = []
        for row in (response.data or []):
            completed = row.get("completed_at") or row.get("created_at") or ""
            items.append(
                MCQHistoryItem(
                    id=str(row.get("id")),
                    test_type=row.get("test_type") or "aptitude",
                    role=row.get("role"),
                    difficulty=row.get("difficulty") or "Intermediate",
                    score=float(row.get("score") or 0.0),
                    percentage=float(row.get("percentage") or 0.0),
                    total_questions=int(row.get("total_questions") or 10),
                    completed_at=str(completed),
                )
            )

        return MCQHistoryResponse(attempts=items, total=len(items))
    except HTTPException:
        raise
    except Exception as err:
        logger.error("Failed to retrieve MCQ history: %s", str(err))
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Could not load MCQ history.",
        )


@router.get(
    "/attempt/{attempt_id}",
    response_model=MCQAttemptDetailResponse,
    status_code=status.HTTP_200_OK,
    summary="Get saved MCQ attempt detail by ID",
)
async def get_mcq_attempt_detail(
    attempt_id: str,
    current_user: Any = Depends(get_current_user),
    supabase_client: Any = Depends(get_authenticated_supabase_client),
):
    """Retrieves full saved MCQ attempt detail without AI regeneration."""
    try:
        user_id = getattr(current_user, "id", None)
        if not user_id and isinstance(current_user, dict):
            user_id = current_user.get("id")
        if not user_id:
            user_id = str(current_user)

        response = (
            supabase_client.from_("mcq_attempts")
            .select("*")
            .eq("id", attempt_id)
            .eq("user_id", str(user_id))
            .single()
            .execute()
        )

        if not response or not response.data:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="MCQ attempt not found or access denied.",
            )

        data = response.data
        completed = data.get("completed_at") or data.get("created_at") or ""
        selected = data.get("selected_answers") or {}

        return MCQAttemptDetailResponse(
            id=str(data.get("id")),
            user_id=str(data.get("user_id")),
            test_type=data.get("test_type") or "aptitude",
            role=data.get("role"),
            difficulty=data.get("difficulty") or "Intermediate",
            questions=data.get("questions") or [],
            selected_answers=selected,
            score=float(data.get("score") or 0.0),
            percentage=float(data.get("percentage") or 0.0),
            total_questions=int(data.get("total_questions") or 10),
            completed_at=str(completed),
        )
    except HTTPException:
        raise
    except Exception as err:
        logger.error("Failed to retrieve MCQ attempt detail: %s", str(err))
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Could not load MCQ attempt detail.",
        )

