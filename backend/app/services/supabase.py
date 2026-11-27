"""Supabase Service Layer for TalentFlow AI.

Provides safe, lazily-initialized Supabase clients, database access foundation,
and storage helpers. Credentials are read strictly from configuration and are
never logged or printed.
"""

from typing import Optional
from supabase import Client, ClientOptions, create_client
from app.config import Settings, get_settings


class SupabaseService:
    """Service wrapper for Supabase database and storage interactions."""

    def __init__(self, settings: Optional[Settings] = None):
        self._settings = settings or get_settings()
        self._client: Optional[Client] = None

    @property
    def is_configured(self) -> bool:
        """Returns True if the minimum required Supabase variables are set."""
        return bool(self._settings.supabase_url and self._settings.supabase_anon_key)

    def get_client(self) -> Client:
        """Lazily creates and caches the base Supabase client.

        Raises RuntimeError if required configuration is missing.
        """
        if self._client is not None:
            return self._client

        if not self.is_configured:
            raise RuntimeError(
                "Supabase is not configured. Ensure SUPABASE_URL and SUPABASE_ANON_KEY are set."
            )

        # Base client using anon key
        key = self._settings.supabase_anon_key
        self._client = create_client(self._settings.supabase_url, key)
        return self._client

    def get_user_client(self, access_token: str) -> Client:
        """Creates a Supabase client scoped to an authenticated user's JWT bearer token.

        All PostgreSQL queries and Storage operations executed via this client
        automatically adhere to Supabase Row Level Security (RLS) policies.
        """
        if not self.is_configured:
            raise RuntimeError("Supabase is not configured.")

        options = ClientOptions(
            headers={"Authorization": f"Bearer {access_token}"}
        )
        return create_client(
            self._settings.supabase_url,
            self._settings.supabase_anon_key,
            options=options,
        )

    def check_database_connectivity(self) -> bool:
        """Harmless read-only connectivity probe against the existing 'profiles' table.

        Does not modify or write any data. Returns True if database responds cleanly.
        """
        if not self.is_configured:
            return False

        try:
            client = self.get_client()
            # Harmless limit-0 or limit-1 read check
            response = client.from_("profiles").select("id").limit(1).execute()
            return response is not None and isinstance(response.data, list)
        except Exception:
            return False

    def check_storage_bucket_access(self, bucket_name: str = "resumes") -> bool:
        """Verifies that the target storage bucket can be referenced.

        Does not modify or delete any files.
        """
        if not self.is_configured:
            return False

        try:
            client = self.get_client()
            bucket = client.storage.from_(bucket_name)
            return bucket.id == bucket_name
        except Exception:
            return False

    def download_resume_file(
        self,
        storage_path: str,
        client: Optional[Client] = None,
    ) -> bytes:
        """Reusable foundation for downloading a resume file buffer from storage.

        Will be utilized by the future resume parsing service in Step 4.
        """
        target_client = client or self.get_client()
        response = target_client.storage.from_("resumes").download(storage_path)
        if not response:
            raise FileNotFoundError(f"File not found in storage: {storage_path}")
        return response


# Global service instance with lazy initialization
_supabase_service: Optional[SupabaseService] = None


def get_supabase_service() -> SupabaseService:
    """Returns the singleton SupabaseService instance."""
    global _supabase_service
    if _supabase_service is None:
        _supabase_service = SupabaseService()
    return _supabase_service


def get_supabase_client() -> Client:
    """Dependency helper returning the base Supabase client."""
    return get_supabase_service().get_client()


def get_supabase_user_client(access_token: str) -> Client:
    """Helper returning a Supabase client scoped to an authenticated user's token."""
    return get_supabase_service().get_user_client(access_token)
