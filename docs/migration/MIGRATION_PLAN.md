# Migration Plan: React/TanStack to Locked FastAPI + Vanilla JS Architecture

> **Project:** TalentFlow AI (`ai-resume-analyzer-fastapi`)  
> **Source Baseline:** React 19 + TanStack Start + Nitro + Supabase  
> **Target Locked Architecture:** FastAPI (Python) + Vanilla JS / HTML5 / CSS3 + Supabase  
> **Status:** AUDIT & PLANNING COMPLETE (Execution Not Started)

---

## A. Current Architecture

### 1. High-Level Overview
The application is a full-stack career platform featuring two core capabilities:
1. **Resume Analyzer:** Accepts PDF/DOCX resumes, stores them in private Supabase Storage, extracts text on the server, scores ATS compatibility across 6 dimensions via Google Gemini, fact-checks revisions against original text to prevent hallucination, and generates an ATS-optimized rewrite.
2. **AI Mock Interview:** 5-question spoken technical/behavioral interview practice with client-side MediaPipe vision monitoring (gaze, attention, face presence, blinks), audio capture via MediaRecorder, server-side audio transcription via Groq Whisper (`whisper-large-v3-turbo`), and Groq LLM-driven question generation, per-answer evaluation, and final performance reporting.

### 2. Frontend Technology Stack
- **Framework:** React 19 (`react`, `react-dom`)
- **Routing & SSR/SSG:** TanStack Start (`@tanstack/react-start`), TanStack Router (`@tanstack/react-router`)
- **Styling:** Tailwind CSS v4 (`@tailwindcss/vite`, `tailwindcss`), custom CSS design tokens (`src/styles.css`) using modern `oklch()` color space
- **UI Primitives:** Radix UI (`@radix-ui/react-*`), Lucide Icons (`lucide-react`), Sonner (`sonner` for toast notifications)
- **Validation & State:** Zod (`zod`), standard React hooks (`useState`, `useRef`, `useCallback`, `useEffect`), React Context (`AuthContext`)

### 3. Server / Backend Runtime
- **Engine:** Nitro 3 (`nitro` beta via TanStack Start) running under Node.js / Bun
- **Server RPCs:** TanStack Start `createServerFn` (RPC-style JSON endpoints over HTTP POST)
  - `parseResumeOnServer` (`src/lib/resume-parser.ts`)
  - `analyzeResumeOnServer` (`src/lib/resume-analysis.ts`)
  - `getAnalysisByIdOnServer` (`src/lib/resume-analysis.ts`)
  - `getUserHistoryOnServer` (`src/lib/resume-analysis.ts`)
  - `generateQuestions` (`src/lib/interview/interview.functions.ts`)
  - `evaluateAnswer` (`src/lib/interview/interview.functions.ts`)
  - `generateReport` (`src/lib/interview/interview.functions.ts`)
- **HTTP REST Endpoint:**
  - `POST /api/public/transcribe` (`src/routes/api/public/transcribe.ts`) — Accepts audio blob as `multipart/form-data` and forwards directly in-memory to Groq Whisper STT.

### 4. AI & Vision Integration
- **Resume Analyzer AI:** Google Gemini API (`@google/genai` v2.18.0)
  - Models: Primary `gemini-3.5-flash`, with fallbacks `gemini-3.1-flash-lite`, `gemini-flash-latest`, `gemini-3.7-flash`.
  - Structured output: Enforced via `responseSchema` and Zod parsing (`AiAtsAnalysisSchema`).
  - Validation: Multi-attempt self-correction loop (up to 3 attempts) paired with deterministic sanitizer and regex-based fact-checker.
- **Mock Interview AI:** Groq API (`https://api.groq.com/openai/v1`)
  - Model: `openai/gpt-oss-20b` for JSON generation (questions, evaluations, reports).
  - Speech-to-Text: `whisper-large-v3-turbo` for in-memory audio transcription.
  - Zero cross-contamination: Groq is never used in Resume Analyzer; Gemini is never used in Mock Interview.
- **Vision & Attention Monitoring:**
  - Client-side `@mediapipe/tasks-vision` (FaceLandmarker, running with WASM and GPU delegate).
  - Mathematical gaze estimation (`src/lib/media/gaze.ts`) calculated strictly in-browser without sending video frames or images off-device.

### 5. Database, Storage, and Authentication
- **Database:** Supabase PostgreSQL with Row Level Security (RLS)
  - `public.profiles`: User profile metadata linked to `auth.users`.
  - `public.resumes`: Resume records, file metadata, text parsing status, and extracted text.
  - `public.analyses`: ATS scores (before/after), sub-scores, strengths, mistakes, missing info, suggestions, improved resume text.
  - `public.interview_sessions`: Saved mock interview sessions (role, difficulty, scores, questions, answers, evaluations, report).
  - Legacy/Unused: `public.mcq_attempts`, `public.video_interviews`.
- **Storage:** Supabase Storage private bucket `resumes` (20MB limit, mime types: `application/pdf`, `application/msword`, `application/vnd.openxmlformats-officedocument.wordprocessingml.document`).
  - Path pattern: `{user_id}/{unique_uuid}_{sanitized_file_name}`.
- **Auth:** Supabase Auth (`@supabase/supabase-js`) email/password authentication, sessions persisted in `localStorage`.

---

## B. Locked Target Architecture

| Subsystem | Target Technology | Strict Rules & Boundaries |
|---|---|---|
| **Resume Analyzer Frontend** | HTML5, CSS3, Vanilla JavaScript (ES Modules) | No React, no Tailwind, no Radix/shadcn. Standard semantic DOM elements and modular controllers. |
| **Resume Analyzer Backend** | Python 3 + FastAPI | Replaces TanStack Start RPC server functions with clean REST endpoints. |
| **Resume Analyzer AI** | Google Gemini API (Python SDK / REST) | **STRICT ISOLATION:** Gemini is used EXCLUSIVELY for Resume Analyzer. |
| **Resume Parsing** | Python libraries (`pypdf` / `pymupdf` and `python-docx`) | Multi-page PDF and DOCX text extraction with text cleaning and legacy `.doc` rejection. |
| **Mock Interview Frontend** | HTML5, CSS3, Vanilla JavaScript (ES Modules) | Direct WebRTC camera rendering, MediaRecorder audio capture, DOM state transitions. |
| **Mock Interview Backend** | Python 3 + FastAPI | Replaces TanStack Start RPC functions with clean REST endpoints. |
| **Mock Interview AI** | Groq API (`openai/gpt-oss-20b`) | **STRICT ISOLATION:** Groq is used EXCLUSIVELY for Mock Interview AI. |
| **Speech-to-Text** | Groq Whisper (`whisper-large-v3-turbo`) | Audio forwarded directly to Groq Whisper; temporary in-memory processing only. |
| **Face & Camera Monitoring** | MediaPipe FaceLandmarker (Vanilla JS via CDN / ES module) | Client-side only. Zero video frames or facial embeddings transmitted to backend. |
| **Database, Auth & Storage** | Supabase (PostgreSQL, Storage, Auth) | Schema untouched. Supabase JS in browser for Auth/Storage upload; FastAPI for authenticated operations. |

### Forbidden in Target Architecture:
- ❌ React (`react`, `react-dom`)
- ❌ TanStack Start (`@tanstack/react-start`)
- ❌ TanStack Router (`@tanstack/react-router`)
- ❌ Tailwind CSS (`tailwindcss`, `@tailwindcss/vite`)
- ❌ Radix UI (`@radix-ui/*`) and shadcn components
- ❌ Nitro (`nitro`)
- ❌ Node.js backend runtime

---

## C. Resume Analyzer Migration Mapping

### 1. Frontend: Upload & Controls (`src/routes/resume-analyzer.tsx` → `public/resume-analyzer.html` + `public/js/resume-analyzer.js`)
- **File Picker & Drag-and-Drop:**
  - Convert file dropzone to vanilla HTML5 drag-and-drop events (`dragover`, `dragleave`, `drop`) and file `<input type="file" accept=".pdf,.doc,.docx">`.
  - Client-side validation: Max 20MB, format whitelist (`.pdf`, `.docx`, `.doc`).
- **Form Controls:**
  - Native `<input>` for `targetRole`.
  - Native `<select>` or custom styled dropdown for `careerField`.
  - Conditional input for custom career field when "Other" is selected.
  - Native `<textarea>` for optional `professionDescription`.
- **Upload Flow:**
  - Use `@supabase/supabase-js` (via CDN or vanilla bundle) in the browser to upload raw file directly to Supabase private storage `resumes/{user_id}/{filename}`.
  - Insert row in `public.resumes` with `parsing_status = 'pending'`.
  - Send POST request to FastAPI endpoint `/api/resumes/parse-and-analyze` with `resumeId`, `storagePath`, `targetRole`, `careerField`, `professionDescription`, and Supabase bearer token.
  - Display progressive loading status: "Uploading resume…", "Parsing resume…", "Analyzing with AI…".

### 2. Backend: Parsing (`src/lib/resume-parser.ts` → `backend/app/services/resume_parser.py`)
- **Status:** IMPLEMENTED & VERIFIED (Step 4)
- **Module:** `backend/app/services/resume_parser.py`
- **Route:** `POST /api/resume/parse` in `backend/app/api/routes/resume.py`
- **PDF Extraction (`parse_pdf_bytes`):**
  - Uses `pypdf.PdfReader` to extract text from multi-page PDFs, accurately tracking page counts and joining pages with paragraph breaks.
- **DOCX Extraction (`parse_docx_bytes`):**
  - Uses `python-docx` (`docx.Document`) extracting all paragraphs and table contents (joined with ` | ` cell delimiter) into structured plain text.
- **Legacy DOC Handling:**
  - Explicitly rejects `.doc` files with HTTP 400 and user-friendly error message: `"Legacy .doc (Word 97-2003 binary format) is not reliably supported for direct text extraction. Please save or export your resume as .docx or .pdf and upload again."`
- **Empty / Scanned PDF Rejection:**
  - Detects zero-text / scanned PDFs and rejects with HTTP 422: `"The uploaded document contains no readable text. If this is a scanned image or photo PDF, please provide a text-based PDF or DOCX."`
- **Text Cleaning Parity (`clean_extracted_text`):**
  - 100% byte-for-byte verified parity with TypeScript `cleanExtractedText`:
    - Normalizes `\r\n` and `\r` to `\n`
    - Converts non-breaking spaces `\u00A0` to standard space
    - Strips unprintable control characters `[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]` while preserving `\t` and `\n`
    - Trims trailing whitespace per line
    - Collapses 3+ consecutive newlines to 2
    - Trims leading/trailing whitespace
- **In-Memory Security:**
  - Pure in-memory buffer processing; zero disk writes; 20 MB size limit enforced. Zero Gemini or Groq calls.

### 3. Backend: AI ATS Analysis & Fact-Safety (`src/lib/resume-analysis.ts` → `backend/app/services/gemini_resume.py`)
- **Status:** IMPLEMENTED & VERIFIED (Step 5)
- **Module:** `backend/app/services/gemini_resume.py`
- **Models:** `backend/app/models/resume_analysis.py`
- **Route:** `POST /api/resume/analyze` in `backend/app/api/routes/resume.py`
- **Gemini Client:**
  - Python `google-genai` SDK (v2.22.0) initialized with `GEMINI_API_KEY`.
  - Models: Primary `gemini-3.5-flash` with fallback sequence (`gemini-3.1-flash-lite`, `gemini-flash-latest`, `gemini-3.7-flash`).
  - Structured output using Pydantic models (`GeminiAtsResponse`, `ScoreBreakdown`, `MissingKeyword`, `FactCheckStatus`, `ResumeAnalysisResult`).
- **Prompt & System Instructions:**
  - Exact 4-tier context hierarchy preserved: 1. Primary (Original Resume Text), 2. Secondary (Target Role), 3. Supporting (Profession Description), 4. Domain (Career Field).
  - Strict fact-preservation: immutable dates (never replace "Present"/"Current" with guessed year/month), immutable metrics/numbers, no invented availability/shifts, no invented leadership/responsibilities, no unsupported tools injected into resume text.
- **Multi-Attempt Self-Correction Loop:**
  - Up to 3 attempts with automated retry feeding fact-check failure violations directly into prompt correction block.
- **Sanitizer & Fact-Checker:**
  - `sanitize_draft`: Restores "Present"/"Current" for active positions where end dates were hallucinated, strips `AVAILABILITY` section headers and standalone availability lines, collapses whitespace.
  - `run_fact_check`: Evaluates years, month-year dates, percentages, currency metrics, numbers, availability patterns, inflation phrases, and popular software tools.
- **Performance Fix Preserved:**
  - Fact-check warnings (`FAIL` status) do NOT trigger fallback models. Fallbacks are strictly reserved for genuine API/network/timeout/quota exceptions.
- **Strict AI Isolation:**
  - Zero Groq imports, references, or calls in Resume Analyzer. Verified by unit tests.
- **Persistence (Upcoming):**
  - Insert record into `public.analyses` using authenticated Supabase client during end-to-end frontend wiring.

### 4. Frontend: Results Display (`src/routes/resume-results.tsx` → `public/resume-results.html` + `public/js/resume-results.js`)
- **Score Displays:**
  - Replace `ScoreRing` React component with pure SVG circle stroke-dashoffset animation or CSS conic-gradient.
  - Before vs. After ATS Score cards.
  - 6-dimension score breakdown bars (Keyword Match, Skills Alignment, Experience Relevance, Summary Quality, Quantifiable Achievements, ATS Readability).
- **Tabbed Interface:**
  - Vanilla JS tab switcher (Overview, Strengths & Mistakes, Missing Keywords, Improved Resume Draft).
- **Interactive Tools:**
  - Copy improved resume text to clipboard with notification tooltip/toast.
  - Download improved resume as plain text (`.txt`) file.
  - Keyword badges with status indicators (`SUPPORTED` vs `POTENTIAL`).

---

## D. Mock Interview Migration Mapping

### 1. Frontend: Setup & Navigation (`src/components/interview/SetupScreen.tsx` → `public/interview.html` + `public/js/interview/setup.js`)
- **Role Selection:**
  - Native select / radio buttons for available roles (`Software Engineer`, `Frontend Developer`, `Backend Developer`, `Full Stack Developer`, `Data Scientist`, `Product Manager`, `UX/UI Designer`, `DevOps Engineer`, `Business Analyst`, `Marketing Manager`, `Project Manager`, etc.).
  - Auto-populated default role descriptions.
- **Difficulty Selection:**
  - Beginner, Intermediate, Advanced options.
- **Pre-flight Device Check:**
  - Request camera permission via `navigator.mediaDevices.getUserMedia({ video: true })`.
  - Request microphone permission via `navigator.mediaDevices.getUserMedia({ audio: true })`.

### 2. Frontend: Camera & Vision Attention Tracking (`src/lib/media/*` → `public/js/interview/media/*`)
- **Camera Stream (`useCamera.ts` → `camera.js`):**
  - Manage `MediaStream` assigned to HTML `<video autoplay playsinline muted>`.
  - Clean start/stop lifecycle stopping media tracks on exit.
- **Face & Gaze Monitoring (`useFaceMonitor.ts`, `gaze.ts` → `face-monitor.js`, `gaze.js`):**
  - Load `@mediapipe/tasks-vision` via ES module / CDN:
    `https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@1.0.1/wasm` and model `face_landmarker.task`.
  - In-browser loop running `detectForVideo(videoElement, timestamp)`.
  - Port pure geometric gaze estimation (`gaze.ts`), calculating iris offsets, eye aspect ratio (EAR) for blinks, and head pose yaw/pitch/roll.
  - Real-time warnings (looking away, face missing, multiple faces) rendered as non-blocking DOM banners.
  - **Zero video data leaves the browser.**

### 3. Frontend: Voice Capture (`useRecorder.ts` → `recorder.js`)
- **Audio Capture:**
  - `MediaRecorder` targeting `audio/webm` or `audio/mp4`.
  - Store chunks in memory only during recording.
  - On stop, construct `Blob` and pass directly to STT API.
  - 90-second countdown timer with auto-stop on timeout.

### 4. Backend: Speech-to-Text (`/api/public/transcribe` → FastAPI `/api/interview/transcribe`)
- **Status:** IMPLEMENTED & VERIFIED (Step 6)
- **Module:** `backend/app/services/groq_transcription.py`
- **Endpoint:** `POST /api/interview/transcribe`
- **Payload:** `multipart/form-data` with `file: UploadFile`.
- **Validation:** Enforces non-empty file, max audio limit (25MB), supported audio MIME types.
- **Groq Whisper Call:**
  - Official Groq Python SDK (`groq.Groq`) in-memory streaming:
    `client.audio.transcriptions.create(file=(filename, audio_bytes), model="whisper-large-v3-turbo")`
  - Zero disk storage, zero database storage, zero Supabase Storage upload. Returns `{ "text": "..." }`.

### 5. Backend: Question Generation (`roleQuestions.ts`, `roleBlueprints.ts` → `backend/app/services/groq_interview.py`)
- **Status:** IMPLEMENTED & VERIFIED (Step 6)
- **Module:** `backend/app/services/groq_interview.py` and `backend/app/services/interview_pools.py`
- **Endpoints:**
  - `POST /api/interview/questions/role`
  - `POST /api/interview/questions/resume`
- **Slot Architecture (5 Questions):**
  1. Introduction / Background
  2. Core Fundamentals (shuffled from role blueprint)
  3. Practical Application / Architecture (shuffled from role blueprint)
  4. Problem Solving / Scenario Debugging (shuffled from role blueprint)
  5. Behavioral / Situational Collaboration (filtered from behavioral pool)
- **Resume-Grounded Architecture (5 Questions):**
  1. Introduction / Background overview
  2. Important verified resume skill / technology
  3. Project implementation & technical decisions
  4. Project challenge & resolution
  5. Real-world problem solving & differentiation
  - Strict fact preservation: Groq must NEVER invent companies, projects, tools, or metrics. Sparse resumes use safe generic questions without hallucinations.
- **Groq LLM Generation:**
  - Model: `openai/gpt-oss-20b` via Groq API.
  - Deterministic fallbacks for all slots and roles on transient API errors.

### 6. Backend: Answer Evaluation & Final Report (`interview.functions.ts` → `backend/app/services/groq_interview.py`)
- **Status:** IMPLEMENTED & VERIFIED (Step 6)
- **Module:** `backend/app/services/groq_interview.py`
- **Answer Evaluation:**
  - `POST /api/interview/evaluate` (alias `POST /api/interview/evaluate-answer`)
  - Payload: `{ role, difficulty, question, transcript }`
  - Model: Groq `openai/gpt-oss-20b` with JSON response mode.
  - Returns 6 score categories (0-100): `englishQuality`, `grammar`, `sentenceFormation`, `clarity`, `relevance`, `answerQuality`.
  - Computes `answerScore` as the arithmetic mean of the six scores.
  - Returns concrete `strengths` (2-4), `improvements` (2-4), and `betterAnswer` (50-100 words, max 120 words with sentence-boundary trimming).
- **Report Generation:**
  - `POST /api/interview/report` (alias `POST /api/interview/generate-report`)
  - Computes deterministic score averages across answered questions.
  - Skipped questions are completely excluded from averages.
  - If all questions were skipped: returns deterministic empty report (`overallScore: null`, `categoryScores: null`, `allSkipped: true`) without calling AI.
  - If answered: calls Groq `openai/gpt-oss-20b` for `summary`, `overallStrengths`, `overallImprovements`, `nextSteps`.
- **Strict AI Isolation:**
  - Zero Gemini imports or calls in Mock Interview services. Zero Groq imports or calls in Resume Analyzer services. Verified by automated tests.

---

## E. API & Data-Flow Mapping

| Action | Current Implementation | Target FastAPI Endpoint | Method | Request Payload | Response Payload |
|---|---|---|---|---|---|
| **Parse Resume** | `createServerFn` (`parseResumeOnServer`) | `/api/resumes/parse` | POST | `{ resumeId, storagePath, fileName, fileType }` (Bearer Auth) | `{ success, resumeId, extractedLength, pageCount }` |
| **Analyze Resume** | `createServerFn` (`analyzeResumeOnServer`) | `/api/resumes/analyze` | POST | `{ resumeId, targetRole, careerField, professionDescription }` (Bearer Auth) | `{ success, analysisId, analysis: {...} }` |
| **Get Analysis** | `createServerFn` (`getAnalysisByIdOnServer`) | `/api/resumes/analysis/{analysisId}` | GET | URL param + Bearer Auth header | `{ success, analysis: {...} }` |
| **Get History** | `createServerFn` (`getUserHistoryOnServer`) | `/api/history` | GET | Query params + Bearer Auth header | `{ success, history: [...] }` |
| **Transcribe Audio** | `/api/public/transcribe` (TanStack handler) | `/api/interview/transcribe` | POST | `multipart/form-data` (`file`) (Bearer Auth) | `{ text: "..." }` |
| **Generate Questions**| `createServerFn` (`generateQuestions`) | `/api/interview/questions` | POST | `{ role, difficulty, roleDescription }` (Bearer Auth) | `{ ok: true, data: [...] }` |
| **Evaluate Answer** | `createServerFn` (`evaluateAnswer`) | `/api/interview/evaluate-answer` | POST | `{ role, difficulty, question, transcript }` (Bearer Auth) | `{ ok: true, data: {...} }` |
| **Generate Report** | `createServerFn` (`generateReport`) | `/api/interview/generate-report` | POST | `{ role, difficulty, answers: [...] }` (Bearer Auth) | `{ ok: true, data: {...} }` |

---

## F. Supabase Integration Mapping

### 1. Database Schema
No database schema alterations are required. The existing Supabase schema contains all needed tables, indexes, functions, triggers, and RLS policies:
- `public.profiles`
- `public.resumes` (with `extracted_text`, `parsing_status`, `parsing_error`)
- `public.analyses`
- `public.interview_sessions`

### 2. Authentication Flow
- **Browser (Frontend):**
  - Supabase JavaScript Client library loaded via ESM/CDN (`@supabase/supabase-js` v2).
  - Handles `signUp({ email, password, options: { data: { full_name } } })`.
  - Handles `signInWithPassword({ email, password })`.
  - Handles `signOut()`.
  - Session listener `supabase.auth.onAuthStateChange((event, session) => {...})` stores JWT access token in browser.
  - Protects authenticated pages by redirecting unauthenticated users to `/login.html`.
- **FastAPI (Backend):**
  - FastAPI dependency extracts `Authorization: Bearer <token>` from HTTP headers.
  - Verifies token via Supabase Auth API (`client.auth.get_user(token)`) or Supabase JWT public key.
  - Scopes database operations to `user.id` ensuring compliance with existing PostgreSQL Row Level Security (RLS).

### 3. Supabase Storage
- **Bucket:** `resumes` (Private, 20MB limit).
- **Upload:** Direct client-to-storage upload from the browser using user's authenticated Supabase client:
  ```javascript
  const { data, error } = await supabase.storage
    .from('resumes')
    .upload(`${userId}/${uniqueFileName}`, file, { cacheControl: '3600', upsert: false });
  ```
- **Backend Download:** FastAPI server downloads the file buffer using the user's bearer token or Supabase service/anon client to perform parsing, exactly mirroring the current TypeScript behavior.

---

## G. Environment-Variable Mapping

| Variable Name | Current Location | Usage in Target Architecture |
|---|---|---|
| `VITE_SUPABASE_URL` | `.env` | Used in frontend (`config.js`) and backend (`SUPABASE_URL`) for Supabase API requests. |
| `VITE_SUPABASE_ANON_KEY`| `.env` | Used in frontend (`config.js`) and backend (`SUPABASE_ANON_KEY`) for public client requests. |
| `GEMINI_API_KEY` | `.env` | **Backend only:** Used exclusively by FastAPI Resume Analyzer service. |
| `GROQ_API_KEY` | `.env.local` | **Backend only:** Used exclusively by FastAPI Mock Interview service (Chat + Whisper). |
| `SUPABASE_SERVICE_ROLE_KEY`| *Optional* | Backend only (if service-level bypass is needed; otherwise user token is passed). |
| `PORT` | *Default 8000* | Backend server port for FastAPI/Uvicorn. |

---

## H. Dependencies That Will Eventually Be Replaced

### Frontend / Node packages to decommission:
- `@radix-ui/*` (all 20+ packages) → Replaced by native semantic HTML5 tags (`<dialog>`, `<details>`, `<summary>`, `<nav>`, `<select>`, `<button>`) + CSS.
- `react`, `react-dom` → Replaced by Vanilla JS DOM manipulation and native events.
- `@tanstack/react-router`, `@tanstack/react-start`, `@tanstack/router-plugin` → Replaced by standard multi-page HTML or hash/path vanilla router and FastAPI endpoints.
- `tailwindcss`, `@tailwindcss/vite`, `tw-animate-css` → Replaced by pure CSS3 stylesheets using modern variables, Flexbox, and Grid.
- `class-variance-authority`, `clsx`, `tailwind-merge` → Replaced by standard DOM `classList`.
- `sonner` → Replaced by lightweight Vanilla JS toast component.
- `recharts` → Replaced by lightweight SVG or CSS bar charts.
- `lucide-react` → Replaced by inline SVG icons or SVG sprite sheet.
- `mammoth`, `unpdf` (Node versions) → Replaced by Python parsing libraries (`python-docx`, `pypdf`/`pymupdf`).
- `nitro` → Replaced by FastAPI + Uvicorn.

---

## I. Dependencies That Must Remain

### 1. Target Backend (Python)
- `fastapi` & `uvicorn` (core HTTP server framework)
- `pydantic` (schema validation and data serialization)
- `supabase` (Supabase Python client for DB and Storage interaction)
- `google-genai` (Google Gemini SDK for Resume Analyzer)
- `groq` (Groq SDK / HTTP client for Mock Interview LLM and Whisper STT)
- `pypdf` or `pymupdf` (PDF text extraction)
- `python-docx` (Word DOCX text extraction)
- `python-multipart` (for multipart form-data audio upload parsing)
- `python-dotenv` (for loading `.env` variables)

### 2. Target Frontend (Browser Vanilla JS)
- `@supabase/supabase-js` (via ESM CDN or standalone minified script) for Auth and Storage uploads.
- `@mediapipe/tasks-vision` (via ESM CDN `https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@1.0.1/wasm`) for camera face landmarker.

---

## J. Files / Components That Can Be Reused Conceptually

| Source File | Conceptual Logic to Retain & Port | Target Destination |
|---|---|---|
| `src/lib/resume-analysis.ts` | Complete ATS prompt, fact-checking rules, scoring math, sanitize routines, JSON schema | `app/services/ats_analyzer.py` |
| `src/lib/resume-parser.ts` | Text extraction rules, whitespace cleaning regex, `.doc` rejection message | `app/services/parser.py` |
| `src/lib/interview/config.ts` | Role lists, difficulties, score weights, prompt thresholds, constants | `app/core/config.py` & `public/js/interview/config.js` |
| `src/lib/interview/generators/roleQuestions.ts` | 5-slot interview structure, role blueprints, fallback questions | `app/services/interview_ai.py` |
| `src/lib/interview/pools/*` | Curated behavioral questions, role-specific topics and blueprints | `app/data/interview_pools.py` |
| `src/lib/media/gaze.ts` | Coarse geometric gaze, EAR blink detection, head pose normalization | `public/js/interview/media/gaze.js` |
| `src/styles.css` | Color palette (`oklch`), radius tokens, hero gradients, typography scales | `public/css/style.css` |
| `src/types/database.types.ts` | Schema types and table shapes | `app/schemas/` (Pydantic models) |

---

## K. Files That Must Be Rewritten for Vanilla JS / FastAPI

### 1. Frontend Pages (to be written as HTML5 + CSS3 + Vanilla JS):
- `src/routes/index.tsx` → `public/index.html` + `public/js/home.js`
- `src/routes/resume-analyzer.tsx` → `public/resume-analyzer.html` + `public/js/resume-analyzer.js`
- `src/routes/resume-results.tsx` → `public/resume-results.html` + `public/js/resume-results.js`
- `src/routes/interview.tsx` + `src/components/interview/*` → `public/interview.html` + `public/js/interview/*`
- `src/routes/history.tsx` → `public/history.html` + `public/js/history.js`
- `src/routes/profile.tsx` → `public/profile.html` + `public/js/profile.js`
- `src/routes/login.tsx` → `public/login.html` + `public/js/login.js`
- `src/routes/signup.tsx` → `public/signup.html` + `public/js/signup.js`

### 2. Backend Services (to be written in Python / FastAPI):
- `src/server.ts`, `src/start.ts` → `app/main.py`
- `src/lib/resume-parser.ts` → `app/services/parser.py`
- `src/lib/resume-analysis.ts` → `app/services/ats_analyzer.py`
- `src/lib/interview/ai.server.ts` → `app/services/interview_ai.py`
- `src/lib/interview/interview.functions.ts` → `app/api/endpoints/interview.py`
- `src/routes/api/public/transcribe.ts` → `app/api/endpoints/transcribe.py`

---

## L. Risks and Compatibility Concerns

1. **AI Strict Separation Enforcement:**
   - *Risk:* Accidental cross-calling or shared client instantiation between Gemini and Groq.
   - *Mitigation:* Explicit, separate service modules (`ats_analyzer.py` importing only `google.genai`, `interview_ai.py` importing only `groq`). Add unit tests that assert no Groq import in ATS service and no Gemini import in interview service.
2. **Text Parsing Discrepancies:**
   - *Risk:* Differences in plain text extraction between Node `unpdf`/`mammoth` and Python `pypdf`/`python-docx` could affect ATS scoring.
   - *Mitigation:* Implement rigorous text normalization (collapsing extra newlines, normalizing unicode spaces) in Python to match `cleanExtractedText`.
3. **MediaPipe in Vanilla JS:**
   - *Risk:* Bundling `@mediapipe/tasks-vision` without a module bundler like Vite.
   - *Mitigation:* Use official Google MediaPipe vision task CDN via standard browser ES module import (`import { FilesetResolver, FaceLandmarker } from "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@1.0.1/wasm"`).
4. **Supabase Client in Vanilla JS:**
   - *Risk:* Missing React contexts for auth management.
   - *Mitigation:* Create a small, robust `auth.js` module in Vanilla JS exposing `getCurrentUser()`, `getAccessToken()`, and `onAuthStateChange()` to manage auth headers and session state across all pages.
5. **Audio Transcription Format Handling:**
   - *Risk:* Browser `MediaRecorder` generates `audio/webm;codecs=opus`. Groq Whisper requires clean handling of multipart file streams.
   - *Mitigation:* Ensure FastAPI correctly passes the file stream with filename `answer.webm` and correct content type header to Groq's transcription endpoint.
6. **Fact-Checking Regex Porting:**
   - *Risk:* Discrepancies between JavaScript and Python regex engines when verifying dates and metrics.
   - *Mitigation:* Thoroughly test fact-checking edge cases (e.g. `Present` vs specific dates, percentage patterns) using Python's `re` module.

---

## M. Safe Migration Order

To guarantee zero downtime and no accidental destruction of existing functionality, migration must proceed through distinct, non-destructive phases:

1. **Phase 1: Project Skeleton & Python Environment (Non-Destructive)**
   - Create `requirements.txt` and Python virtual environment.
   - Set up FastAPI app structure (`app/main.py`, `app/api/`, `app/services/`, `app/core/`).
   - Create `public/` static directory for HTML/CSS/JS without touching `src/`.
2. **Phase 2: Authentication & Supabase Service in FastAPI**
   - Implement Supabase JWT verification dependency in FastAPI.
   - Connect FastAPI to existing Supabase tables.
3. **Phase 3: Resume Analyzer Backend Migration**
   - Implement `parser.py` (PDF/DOCX extraction).
   - Implement `ats_analyzer.py` (Gemini API integration, ATS scoring, fact-checker).
   - Test endpoints independently against mock resumes.
4. **Phase 4: Mock Interview Backend Migration**
   - Implement Groq Whisper STT endpoint (`/api/interview/transcribe`).
   - Implement Groq question generation, answer evaluation, and final report endpoints.
5. **Phase 5: Vanilla JS Frontend Implementation**
   - Build pure CSS3 design system based on `src/styles.css`.
   - Build HTML pages: Landing, Login, Signup, Resume Analyzer, Resume Results, Interview, History, Profile.
   - Implement MediaPipe vision tracker in Vanilla JS.
   - Implement audio recording and answer submission.
6. **Phase 6: Feature Parity & Verification**
   - Run parallel tests comparing React output vs. Vanilla JS / FastAPI output.
   - Verify 100% adherence to AI strict separation rules.
7. **Phase 7: Controlled Cutover & Cleanup**
   - Switch serving to FastAPI static files.
   - Remove obsolete React/TanStack dependencies and configuration files.
