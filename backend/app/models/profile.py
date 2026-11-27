"""User Profile Pydantic models for TalentFlow AI.

Step 8E: Supabase Authentication + Main App Foundation.
"""

from typing import Optional
from pydantic import BaseModel, ConfigDict, EmailStr, Field


class UserProfileResponse(BaseModel):
    """Current authenticated user profile data."""

    id: str = Field(..., description="Supabase auth UUID")
    email: Optional[str] = Field(None, description="User email address")
    full_name: Optional[str] = Field(None, description="Candidate full name")
    career_field: Optional[str] = Field(None, description="Selected career discipline")
    target_role: Optional[str] = Field(None, description="Target job title")
    location: Optional[str] = Field(None, description="User location")
    avatar_url: Optional[str] = Field(None, description="Profile avatar URL")
    created_at: Optional[str] = Field(None, description="Creation timestamp")
    updated_at: Optional[str] = Field(None, description="Last update timestamp")

    model_config = ConfigDict(from_attributes=True)


class UserProfileUpdateRequest(BaseModel):
    """Payload for updating user profile attributes."""

    full_name: Optional[str] = Field(None, max_length=150, description="Candidate full name")
    career_field: Optional[str] = Field(None, max_length=100, description="Selected career discipline")
    target_role: Optional[str] = Field(None, max_length=100, description="Target job title")
    location: Optional[str] = Field(None, max_length=150, description="Candidate location")

    model_config = ConfigDict(populate_by_name=True)
