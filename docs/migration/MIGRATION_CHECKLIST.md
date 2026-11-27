# Migration Checklist: React/TanStack to Locked FastAPI + Vanilla JS Architecture

> **Notice:** This checklist tracks every stage of the migration to the locked architecture.  
> **Rule:** No migration stage is executed during the audit phase. All boxes remain unchecked until their corresponding execution phase is initiated.

---

## Stage 1: Pre-Migration & Environment Setup
- [x] Establish Python virtual environment (`.venv`) for `ai-resume-analyzer-fastapi`
- [x] Define locked Python dependencies in `requirements.txt` (`fastapi`, `uvicorn`, `pydantic`, `google-genai`, `groq`, `supabase`, `python-docx`, `pypdf`, `python-multipart`, `python-dotenv`)
- [x] Verify Python runtime and test environment (`python -m pytest` / healthcheck)
- [x] Create core FastAPI folder hierarchy (`backend/app/api/`, `backend/app/services/`, `backend/app/models/`)
- [x] Verify `.env` / `.env.local` configuration loading in Python without leaking secrets

## Stage 2: Supabase Integration & Authentication in FastAPI
- [x] Implement Supabase client factory in Python (`backend/app/services/supabase.py`)
- [x] Implement FastAPI authentication dependency (`get_current_user`) validating Bearer JWTs
- [x] Verify FastAPI user authentication against Supabase Auth probe
- [x] Verify Supabase database operations respect Row Level Security (RLS) policies

## Stage 3: Resume Parser Service (Python)
- [x] Implement PDF text extraction engine using `pypdf` with page counting
- [x] Implement DOCX text extraction engine using `python-docx`
- [x] Implement text sanitizer port of `cleanExtractedText` (line break normalization, control character stripping)
- [x] Implement explicit rejection handling for legacy Word 97-2003 `.doc` binary formats
- [x] Implement Supabase Storage download integration in Python
- [x] Create FastAPI endpoint `POST /api/resume/parse`
- [x] Verify parser unit tests against sample PDF and DOCX files

## Stage 4: Resume Analyzer AI Service (Gemini Exclusive)
- [x] Initialize Google Gemini SDK (`google-genai`) in `backend/app/services/gemini_resume.py`
- [x] Configure primary model `gemini-3.5-flash` with fallback sequence (`gemini-3.1-flash-lite`, `gemini-flash-latest`, `gemini-3.7-flash`)
- [x] Define Pydantic response models (`ScoreBreakdown`, `MissingKeyword`, `FactCheckStatus`, `GeminiAtsResponse`, `ResumeAnalysisResult`)
- [x] Port complete system instruction with strict fact-preservation rules (dates, metrics, entity immutability)
- [x] Implement multi-attempt self-correction loop (up to 3 attempts with failure feedback)
- [x] Port `sanitizeDraft` and deterministic fact-checking regex engine (`runFactCheck`)
- [x] Preserve performance fix (fact-check warnings do NOT cascade through fallback models)
- [x] Create FastAPI endpoint `POST /api/resume/analyze`
- [x] Create FastAPI endpoint `GET /api/resume/analysis/{analysisId}` (Persistence phase)
- [x] Create FastAPI endpoint `GET /api/resume/history` (Persistence phase)
- [x] Verify: Gemini is ONLY imported and used in Resume Analyzer (Groq is strictly excluded)

## Stage 5: Mock Interview AI & STT Service (Groq Exclusive)
- [x] Initialize Groq client in `backend/app/services/groq_interview.py`
- [x] Configure model `openai/gpt-oss-20b` for JSON generation
- [x] Implement Groq Whisper audio transcription (`whisper-large-v3-turbo`) in `backend/app/services/groq_transcription.py`
- [x] Ensure audio processing is strictly in-memory (no audio persisted to disk or Supabase storage)
- [x] Implement 5-slot role question generation with blueprints, topic pools, and deterministic fallbacks
- [x] Implement 5-slot resume-grounded question generation with strict fact preservation
- [x] Implement per-answer evaluation endpoint (`POST /api/interview/evaluate` / `POST /api/interview/evaluate-answer`)
- [x] Implement final report generation endpoint (`POST /api/interview/report` / `POST /api/interview/generate-report`)
- [x] Implement session persistence to Supabase `public.interview_sessions` (Frontend integration phase)
- [x] Verify: Groq is ONLY imported and used in Mock Interview (Gemini is strictly excluded)

## Stage 6: Vanilla JS Frontend Foundation
- [x] Create pure CSS3 stylesheet (`public/css/style.css`) preserving all design tokens (`oklch` color system, typography, cards, badges)
- [x] Create common layout shell (header with navigation, responsive mobile drawer, footer) in Vanilla JS
- [x] Create shared Supabase auth client (`public/js/auth.js`) handling signup, login, session persistence, and logout
- [x] Create lightweight notification/toast utility (`public/js/auth.js` / toast banner)
- [x] Create HTML pages: `index.html`, `login.html`, `signup.html`, `profile.html`, `history.html`, `dashboard.html`

## Stage 7: Resume Analyzer Frontend (HTML5 + CSS3 + Vanilla JS)
- [x] Build `public/resume-analyzer.html` with drag-and-drop file dropzone, file input, target role, and career field selectors
- [x] Implement direct Supabase Storage upload script (`public/js/resume-analyzer.js`)
- [x] Implement multi-stage loading indicator ("Uploading resume…", "Parsing resume…", "Analyzing with AI…")
- [x] Build `public/resume-results.html` with SVG/CSS score rings, 6-dimension breakdown bars, and tabbed view
- [x] Implement clipboard copy and plain text download functionality for rewritten resume
- [x] Implement missing keyword badges (`SUPPORTED` vs `POTENTIAL`)

## Stage 8: Mock Interview Frontend (HTML5 + CSS3 + Vanilla JS)
- [x] Build `public/interview.html` with multi-phase view transitions (setup, preparing, interview, analysis, report)
- [x] Implement camera manager (`public/js/interview/camera.js`) using `navigator.mediaDevices.getUserMedia`
- [x] Implement MediaPipe FaceLandmarker in Vanilla JS via official ESM/CDN (`public/js/interview/face-monitor.js`)
- [x] Implement client-side gaze, blink rate, and head pose calculations (`public/js/interview/gaze.js`)
- [x] Implement real-time non-blocking attention warning banners
- [x] Implement audio recording manager (`public/js/interview/recorder.js`) with 90s countdown timer
- [x] Connect answer submission to FastAPI Whisper STT and Groq evaluation endpoints
- [x] Implement report view and historical session re-viewing via URL query parameter (`?sessionId=...`)

## Stage 9: End-to-End Verification & Parity Audit
- [x] Verify Resume Analyzer flow: upload PDF/DOCX → parse → analyze → view results → verify database record in `public.analyses`
- [x] Verify Mock Interview flow: 5 questions → camera tracking → audio STT → per-answer scoring → final report → record in `public.interview_sessions`
- [x] Verify Unified History flow: displays both Resume Analyses and Mock Interview sessions
- [x] Verify Profile flow: user metadata display
- [x] Verify strict AI separation:
  - Assert ZERO Gemini calls or imports in Mock Interview code
  - Assert ZERO Groq calls or imports in Resume Analyzer code
- [x] Verify client-side camera/face privacy: zero video frames or facial coordinates leave the browser
- [x] Verify audio privacy: zero audio recordings written to disk or stored in Supabase

## Stage 10: Cutover & Cleanup
- [x] Configure FastAPI to serve static files from `public/` as root web server
- [x] Verify all routes serve correctly under FastAPI
- [x] Verify complete removal of forbidden frameworks:
  - Remove React (`react`, `react-dom`)
  - Remove TanStack Start & TanStack Router
  - Remove Tailwind CSS & PostCSS
  - Remove Radix UI packages
  - Remove Nitro & Vite server builds
- [x] Remove `src/` directory and legacy build artifacts (`.tanstack`, `.output`, `vite.config.ts`, `tsconfig.json`)
- [x] Final smoke test of the standalone FastAPI application
