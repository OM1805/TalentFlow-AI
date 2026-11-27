"""User Profile API Routes for FastAPI.

Step 8E: Supabase Authentication + Main App Foundation.
Enforces Supabase Row Level Security (RLS) via caller's Bearer JWT.
"""

import logging
from typing import Any
from fastapi import APIRouter, Depends, HTTPException, status
from supabase import Client

from app.dependencies import get_authenticated_supabase_client, get_current_user
from app.models.profile import UserProfileResponse, UserProfileUpdateRequest

logger = logging.getLogger("profile_routes")

router = APIRouter(prefix="/api/profile", tags=["User Profile"])


@router.get("", response_model=UserProfileResponse)
async def get_current_user_profile(
    user: Any = Depends(get_current_user),
    user_client: Client = Depends(get_authenticated_supabase_client),
):
    """Retrieves the authenticated user's profile record from Supabase under RLS."""
    user_id = str(getattr(user, "id", ""))
    user_email = str(getattr(user, "email", "") or "")
    user_meta = getattr(user, "user_metadata", {}) or {}
    full_name_meta = user_meta.get("full_name") if isinstance(user_meta, dict) else ""

    try:
        response = (
            user_client.from_("profiles")
            .select("*")
            .eq("id", user_id)
            .execute()
        )

        rows = response.data or []
        if rows:
            row = rows[0]
            # Ensure email is populated
            if not row.get("email") and user_email:
                row["email"] = user_email
            return UserProfileResponse(
                id=str(row.get("id")),
                email=row.get("email") or user_email,
                full_name=row.get("full_name") or full_name_meta or "",
                career_field=row.get("career_field"),
                target_role=row.get("target_role"),
                location=row.get("location"),
                avatar_url=row.get("avatar_url"),
                created_at=str(row.get("created_at") or ""),
                updated_at=str(row.get("updated_at") or ""),
            )

        # If profile row does not exist yet, attempt insert under RLS
        new_profile = {
            "id": user_id,
            "email": user_email,
            "full_name": full_name_meta or "",
        }
        try:
            insert_res = user_client.from_("profiles").insert(new_profile).execute()
            if insert_res.data:
                created_row = insert_res.data[0]
                return UserProfileResponse(
                    id=str(created_row.get("id")),
                    email=created_row.get("email") or user_email,
                    full_name=created_row.get("full_name") or full_name_meta or "",
                    career_field=created_row.get("career_field"),
                    target_role=created_row.get("target_role"),
                    location=created_row.get("location"),
                    avatar_url=created_row.get("avatar_url"),
                    created_at=str(created_row.get("created_at") or ""),
                    updated_at=str(created_row.get("updated_at") or ""),
                )
        except Exception as insert_err:
            logger.warning("Could not auto-insert profile row: %s", insert_err)

        return UserProfileResponse(
            id=user_id,
            email=user_email,
            full_name=full_name_meta or "",
            career_field=None,
            target_role=None,
            location=None,
            avatar_url=None,
            created_at=None,
            updated_at=None,
        )

    except Exception as err:
        logger.error("Error retrieving user profile for %s: %s", user_id, err)
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Failed to retrieve user profile: {str(err)}",
        )


@router.put("", response_model=UserProfileResponse)
async def update_user_profile(
    payload: UserProfileUpdateRequest,
    user: Any = Depends(get_current_user),
    user_client: Client = Depends(get_authenticated_supabase_client),
):
    """Updates profile attributes for the authenticated user under RLS."""
    user_id = str(getattr(user, "id", ""))
    user_email = str(getattr(user, "email", "") or "")

    update_data = {}
    if payload.full_name is not None:
        update_data["full_name"] = payload.full_name.strip()
    if payload.career_field is not None:
        update_data["career_field"] = payload.career_field.strip()
    if payload.target_role is not None:
        update_data["target_role"] = payload.target_role.strip()
    if payload.location is not None:
        update_data["location"] = payload.location.strip()

    if not update_data:
        # Return existing profile
        return await get_current_user_profile(user=user, user_client=user_client)

    try:
        # Check if record exists
        existing = (
            user_client.from_("profiles")
            .select("id")
            .eq("id", user_id)
            .execute()
        )

        if existing.data:
            res = (
                user_client.from_("profiles")
                .update(update_data)
                .eq("id", user_id)
                .execute()
            )
            updated_row = res.data[0] if res.data else update_data
        else:
            update_data["id"] = user_id
            update_data["email"] = user_email
            res = user_client.from_("profiles").insert(update_data).execute()
            updated_row = res.data[0] if res.data else update_data

        return UserProfileResponse(
            id=user_id,
            email=updated_row.get("email") or user_email,
            full_name=updated_row.get("full_name") or payload.full_name or "",
            career_field=updated_row.get("career_field"),
            target_role=updated_row.get("target_role"),
            location=updated_row.get("location"),
            avatar_url=updated_row.get("avatar_url"),
            created_at=str(updated_row.get("created_at") or ""),
            updated_at=str(updated_row.get("updated_at") or ""),
        )

    except Exception as err:
        logger.error("Error updating user profile for %s: %s", user_id, err)
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Failed to update profile: {str(err)}",
        )
