"""Groq Whisper Speech-to-Text Service.

Strict Speech-to-Text Constraints:
- GROQ WHISPER ONLY (whisper-large-v3-turbo)
- Memory-only processing: audio bytes streamed directly to Groq API
- Zero audio persistence: NEVER saved to local disk, NEVER uploaded to Supabase Storage, NEVER stored in database
- Gemini is NEVER imported or referenced here
"""

import logging
from typing import Optional
from groq import Groq

from app.config import Settings, get_settings

logger = logging.getLogger("groq_transcription")

TRANSCRIBE_MODEL = "whisper-large-v3-turbo"
MAX_AUDIO_BYTES = 25 * 1024 * 1024  # 25 MB max upload limit


class GroqTranscriptionError(Exception):
    """Exception raised for transcription validation or API errors."""

    def __init__(self, message: str, status_code: int = 500):
        super().__init__(message)
        self.message = message
        self.status_code = status_code


class GroqTranscriptionService:
    """Service wrapping Groq Whisper Speech-to-Text with strict in-memory execution."""

    def __init__(self, settings: Optional[Settings] = None):
        self._settings = settings or get_settings()
        self._client: Optional[Groq] = None

    @property
    def _api_key(self) -> Optional[str]:
        return getattr(self._settings, "groq_mock_interview_api_key", None) or getattr(self._settings, "groq_api_key", None)

    @property
    def is_configured(self) -> bool:
        """Returns True if Mock Interview Groq credential is configured for Whisper."""
        return bool(self._api_key)

    def _get_client(self) -> Groq:
        """Lazily creates the Groq Client."""
        if self._client is not None:
            return self._client

        if not self.is_configured:
            raise GroqTranscriptionError(
                "Audio transcription service is not configured. Please ensure GROQ_MOCK_INTERVIEW_API_KEY is set on the server.",
                status_code=500,
            )

        self._client = Groq(api_key=self._api_key)
        return self._client

    async def transcribe_audio_bytes(
        self,
        audio_bytes: bytes,
        filename: str = "answer.webm",
        content_type: Optional[str] = None,
    ) -> str:
        """Transcribes temporary audio bytes using Groq Whisper.

        Guarantees:
        - In-memory only: zero disk write, zero cloud storage.
        - Strict size limits: rejects empty or >25MB payloads.
        - Clean error messaging without leaking keys or stack traces.
        """
        if not audio_bytes or len(audio_bytes) == 0:
            raise GroqTranscriptionError(
                "The recording was empty. Please record your answer again.",
                status_code=400,
            )

        if len(audio_bytes) > MAX_AUDIO_BYTES:
            raise GroqTranscriptionError(
                "The recording is too long to process (exceeds 25 MB). Please keep answers shorter.",
                status_code=413,
            )

        client = self._get_client()
        safe_filename = filename if filename and "." in filename else "answer.webm"

        try:
            logger.info("Submitting %d bytes of audio to Groq Whisper (%s)", len(audio_bytes), TRANSCRIBE_MODEL)
            # Send in-memory tuple (filename, bytes) directly to Groq Whisper
            transcription = client.audio.transcriptions.create(
                file=(safe_filename, audio_bytes),
                model=TRANSCRIBE_MODEL,
                temperature=0.0,
            )
            raw_text = (transcription.text or "").strip()
            if not raw_text:
                raise GroqTranscriptionError(
                    "We couldn't hear any speech in that recording. Please try answering again.",
                    status_code=422,
                )
            return raw_text
        except GroqTranscriptionError:
            raise
        except Exception as err:
            logger.error("Groq Whisper transcription API failure: %s", str(err))
            raise GroqTranscriptionError(
                "We couldn't transcribe your answer. Please check your microphone and try again.",
                status_code=502,
            )


_transcription_service: Optional[GroqTranscriptionService] = None


def get_groq_transcription_service() -> GroqTranscriptionService:
    """Singleton getter for GroqTranscriptionService."""
    global _transcription_service
    if _transcription_service is None:
        _transcription_service = GroqTranscriptionService()
    return _transcription_service
