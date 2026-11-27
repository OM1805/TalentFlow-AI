from functools import lru_cache
from typing import List, Optional
from pydantic import AliasChoices, Field, field_validator
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    """Central application settings loaded from environment variables.

    Secrets are kept server-side and never printed or exposed in logs.
    """

    # Application settings
    app_name: str = "TalentFlow AI API"
    app_version: str = "0.1.0"
    debug: bool = False
    port: int = 8000

    # Centralized CORS origins for local development
    cors_origins: List[str] = [
        "http://localhost:3000",
        "http://127.0.0.1:3000",
        "http://localhost:5173",
        "http://127.0.0.1:5173",
        "http://localhost:8000",
        "http://127.0.0.1:8000",
        "http://localhost:8080",
        "http://127.0.0.1:8080",
    ]

    # Supabase Configuration
    supabase_url: Optional[str] = Field(
        default=None,
        validation_alias=AliasChoices("SUPABASE_URL", "VITE_SUPABASE_URL"),
    )
    supabase_anon_key: Optional[str] = Field(
        default=None,
        validation_alias=AliasChoices("SUPABASE_ANON_KEY", "VITE_SUPABASE_ANON_KEY"),
    )
    supabase_service_role_key: Optional[str] = Field(
        default=None,
        validation_alias=AliasChoices("SUPABASE_SERVICE_ROLE_KEY"),
    )

    # Dedicated AI Separation:
    # GEMINI_API_KEY is strictly for Resume Analyzer
    gemini_api_key: Optional[str] = Field(
        default=None,
        validation_alias=AliasChoices("GEMINI_API_KEY", "GOOGLE_API_KEY"),
    )

    # Dedicated Groq Credential for Mock Interview (Chat AI + Whisper STT)
    groq_mock_interview_api_key: Optional[str] = Field(
        default=None,
        validation_alias=AliasChoices("GROQ_MOCK_INTERVIEW_API_KEY", "GROQ_API_KEY"),
    )

    # Dedicated Groq Credential for future MCQ Tests (Aptitude + Technical) - NOT used yet
    groq_mcq_api_key: Optional[str] = Field(
        default=None,
        validation_alias=AliasChoices("GROQ_MCQ_API_KEY"),
    )

    @property
    def groq_api_key(self) -> Optional[str]:
        """Backward-compatible property returning the mock interview credential."""
        return self.groq_mock_interview_api_key

    @field_validator(
        "groq_mock_interview_api_key",
        "groq_mcq_api_key",
        "gemini_api_key",
        "supabase_url",
        "supabase_anon_key",
        "supabase_service_role_key",
        mode="before",
    )
    @classmethod
    def empty_str_to_none(cls, v: Optional[str]) -> Optional[str]:
        if isinstance(v, str) and not v.strip():
            return None
        return v

    model_config = SettingsConfigDict(
        env_file=(".env", ".env.local", "../.env", "../.env.local"),
        env_file_encoding="utf-8",
        extra="ignore",
    )


@lru_cache()
def get_settings() -> Settings:
    """Cached settings singleton."""
    return Settings()
