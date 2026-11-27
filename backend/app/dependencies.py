"""FastAPI dependency providers for TalentFlow AI.

Provides settings, base Supabase client, user Bearer token verification,
and authenticated user-scoped Supabase client dependencies.
"""

from typing import Any, Dict, Optional
from fastapi import Depends, HTTPException, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from supabase import Client
from supabase_auth.errors import AuthApiError

from app.config import Settings, get_settings
from app.services.supabase import (
    SupabaseService,
    get_supabase_client,
    get_supabase_service,
    get_supabase_user_client,
)

# Optional Bearer extractor so unauthenticated routes do not auto-fail
security = HTTPBearer(auto_error=False)


def get_app_settings(settings: Settings = Depends(get_settings)) -> Settings:
    """Dependency provider returning the application settings."""
    return settings


def get_supabase(service: SupabaseService = Depends(get_supabase_service)) -> Client:
    """Dependency provider returning the base Supabase client."""
    return service.get_client()


async def get_current_user(
    credentials: Optional[HTTPAuthorizationCredentials] = Depends(security),
    client: Client = Depends(get_supabase_client),
) -> Any:
    """Validates the Supabase Bearer access token from the Authorization header.

    Returns the authenticated User object from Supabase Auth.
    Raises HTTP 401 Unauthorized if token is missing, expired, or invalid.
    """
    if not credentials or not credentials.credentials:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Missing authentication credentials",
            headers={"WWW-Authenticate": "Bearer"},
        )

    token = credentials.credentials
    try:
        response = client.auth.get_user(token)
        if not response or not response.user:
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="Invalid or expired session token",
                headers={"WWW-Authenticate": "Bearer"},
            )
        return response.user
    except AuthApiError as err:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail=f"Authentication failed: {err.message}",
            headers={"WWW-Authenticate": "Bearer"},
        )
    except HTTPException:
        raise
    except Exception:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Authentication failed: invalid session",
            headers={"WWW-Authenticate": "Bearer"},
        )


async def get_authenticated_supabase_client(
    credentials: Optional[HTTPAuthorizationCredentials] = Depends(security),
) -> Client:
    """Provides a Supabase Client instance scoped to the caller's JWT bearer token.

    Used by future Resume Analyzer and Mock Interview routes so all operations
    enforce the caller's Row Level Security (RLS) policies.
    """
    if not credentials or not credentials.credentials:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Missing authentication credentials",
            headers={"WWW-Authenticate": "Bearer"},
        )
    return get_supabase_user_client(credentials.credentials)
