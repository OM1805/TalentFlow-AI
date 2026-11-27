# TalentFlow AI — AI Resume Analyzer & Mock Interview Platform

An intelligent, full-stack career preparation platform powered by **FastAPI**, **Vanilla JavaScript**, **Supabase**, and multi-provider AI (**Google Gemini** & **Groq**).

TalentFlow AI provides profession-agnostic resume ATS evaluation, AI-assisted rewrites with strict fact preservation, interactive mock video interviews with real-time speech-to-text, in-browser computer vision proctoring, and timed multiple-choice assessments.

---

## Key Features

### 1. ATS Resume Analyzer & Optimizer
- **Multi-Format Extraction:** High-fidelity parsing of `.pdf` and `.docx` resumes (legacy binary `.doc` gracefully rejected).
- **Explainable ATS Scoring:** Deterministic scoring across 6 key metrics (Keyword Match, Skills Alignment, Experience Relevance, Summary Quality, Quantifiable Achievements, ATS Readability).
- **Strict Fact Preservation:** Multi-attempt correction loop ensuring AI rewrites retain exact historical dates, numbers, metrics, and tools without hallucinations.
- **Keyword Gap Analysis:** Identifies supported skills vs. recommended industry terms tailored to the target role.

### 2. Interactive Mock Interview Coach
- **Dynamic Question Generation:** Role-grounded or resume-grounded 5-question interview sequences generated via Groq (`openai/gpt-oss-20b`).
- **In-Memory Speech-to-Text:** Live voice recording transcribed using Groq Whisper (`whisper-large-v3-turbo`) with zero server audio storage.
- **AI Answer Evaluation:** Structured feedback on clarity, relevance, STAR-method completeness, and actionable improvements.

### 3. Client-Side Video & Proctoring Integrity
- **Camera Controller:** Live video feed preview with camera selector and audio meter.
- **In-Browser Face & Gaze Tracking:** Local computer vision monitoring to detect looking away or leaving the frame.
- **Zero Video Exfiltration:** 100% of video and image frame processing occurs locally inside the browser. No video frames are ever transmitted to the server or third parties.

### 4. Timed MCQ Assessments
- **Adaptive Questions:** 15 technical and aptitude multiple-choice questions dynamically generated for the candidate's career track.
- **Timed Engine:** 10-minute automated countdown with automatic submission.
- **Instant Performance Breakdown:** Detailed scoring with category breakdowns and answer explanations.

### 5. Unified Profile & History
- Comprehensive candidate dashboard tracking past resume analyses, interview scores, and MCQ attempts backed by PostgreSQL Row Level Security (RLS).

---

## Architecture & Technology Stack

| Layer | Technologies |
|---|---|
| **Backend** | Python 3.12, FastAPI, Uvicorn, Pydantic v2, PyPDF, python-docx |
| **Frontend** | Vanilla HTML5, CSS3, ES Modules, Supabase JS Client |
| **Database & Auth** | Supabase (PostgreSQL, Supabase Auth, Supabase Storage, RLS) |
| **AI — Resume Analysis** | Google Gemini (`gemini-3.5-flash` with automatic fallback sequence) |
| **AI — Mock Interview** | Groq (`openai/gpt-oss-20b` for logic, `whisper-large-v3-turbo` for STT) |
| **AI — MCQ Generation** | Groq (`openai/gpt-oss-20b`) |
| **Testing** | Pytest, AnyIO (Backend); Playwright (End-to-End browser tests) |

---

## Directory Structure

```text
ai-resume-analyzer-fastapi/
├── backend/                        # FastAPI application core
│   ├── app/
│   │   ├── api/
│   │   │   └── routes/             # REST endpoints (resume, interview, mcq, profile)
│   │   ├── models/                 # Pydantic data schemas & request/response contracts
│   │   ├── services/               # AI clients (Gemini, Groq, Whisper, Supabase, Parser)
│   │   ├── config.py               # Pydantic Settings & environment variable loading
│   │   ├── dependencies.py         # JWT authentication & client injection
│   │   └── main.py                 # FastAPI application factory & static mounting
│   ├── tests/                      # Pytest unit & integration test suite (130+ tests)
│   ├── requirements.txt            # Python dependencies
│   ├── README.md                   # Backend documentation
│   └── .env.example                # Backend environment configuration template
├── public/                         # Frontend assets (served statically by FastAPI)
│   ├── css/
│   │   └── style.css               # Application stylesheet
│   ├── js/
│   │   ├── interview/              # Camera, face-monitoring, gaze, interview UI controller
│   │   ├── vendor/                 # Bundled third-party libraries (Supabase JS)
│   │   ├── auth.js                 # Client-side session and auth flow
│   │   ├── history.js              # User history view controller
│   │   ├── mcq.js                  # Timed MCQ test flow
│   │   ├── resume-analyzer.js      # Resume upload and analysis UI
│   │   ├── resume-results.js       # ATS report rendering and rewrite display
│   │   └── toast.js                # Notification toast utility
│   ├── *.html                      # User interface pages (landing, login, dashboard, etc.)
│   ├── favicon.ico                 # Application favicon
│   └── robots.txt                  # Search engine crawl instructions
├── supabase/                       # Supabase database schemas & storage policies
│   ├── schema.sql                  # Core PostgreSQL tables, functions & RLS policies
│   ├── interview_sessions.sql      # Interview tables and session tracking
│   ├── mcq_attempts.sql            # MCQ assessment tables and grading
│   ├── parsing.sql                 # Resume parsing triggers
│   └── storage.sql                 # Supabase Storage bucket security policies
├── tests_js/                       # Playwright E2E and browser integration tests
│   ├── fixtures/                   # Sample test resumes (.pdf, .docx, invalid)
│   ├── test_final_full_application_audit.mjs  # Complete E2E audit script
│   └── README.md                   # E2E test runner instructions
├── docs/                           # Technical documentation & project records
│   ├── migration/                  # Architectural migration plan, checklist, and audit reports
│   └── README.md                   # Docs overview
├── .env.example                    # Root environment configuration template
├── .gitignore                      # Git exclusion rules (safeguards secrets & caches)
├── package.json                    # E2E test runner scripts & tooling definitions
└── README.md                       # Project documentation (this file)
```

---

## Getting Started

### 1. Prerequisites
- **Python:** 3.12+ installed
- **Node.js:** 18+ installed (for running E2E tests and formatting)
- **Supabase Account:** Free project from [supabase.com](https://supabase.com)
- **API Keys:**
  - Google Gemini API key from [Google AI Studio](https://aistudio.google.com/)
  - Groq API key from [Groq Console](https://console.groq.com/)

---

### 2. Database & Supabase Setup
1. Create a new project in your Supabase Dashboard.
2. In the **SQL Editor**, run the SQL scripts located in `supabase/` in the following order:
   - `schema.sql` (Creates core profiles, resumes, and analysis tables)
   - `interview_sessions.sql` (Creates interview tracking tables)
   - `mcq_attempts.sql` (Creates MCQ storage tables)
   - `storage.sql` (Configures the private `resumes` storage bucket with RLS)
3. Under **Authentication > URL Configuration**, ensure `http://localhost:8000` is listed in your allowed redirect URLs.

---

### 3. Backend Setup

1. Open a terminal in the project root:
   ```bash
   cd backend
   ```

2. Create and activate a Python virtual environment:
   ```bash
   # Windows (PowerShell):
   python -m venv .venv
   .\.venv\Scripts\Activate.ps1

   # Linux / macOS:
   python -m venv .venv
   source .venv/bin/activate
   ```

3. Install required dependencies:
   ```bash
   pip install -r requirements.txt
   ```

---

### 4. Environment Configuration

Copy `.env.example` to `.env` at the root of the project:

```bash
cp .env.example .env
```

Open `.env` and fill in your keys:

```env
# Supabase
SUPABASE_URL=https://your-project-id.supabase.co
SUPABASE_ANON_KEY=your_supabase_anon_key_here
SUPABASE_SERVICE_ROLE_KEY=your_supabase_service_role_key_here

# AI Services
GEMINI_API_KEY=your_gemini_api_key_here
GROQ_MOCK_INTERVIEW_API_KEY=your_groq_mock_interview_api_key_here
GROQ_MCQ_API_KEY=your_groq_mcq_api_key_here

# Server
PORT=8000
DEBUG=false
```

*(Note: The application automatically discovers `.env` located at either the root or inside `backend/`)*

---

### 5. Running the Application

From the root directory:

```bash
# Using npm:
npm run dev

# Or directly with Uvicorn:
uvicorn app.main:app --app-dir backend --reload --port 8000
```

Once started:
- **Application Web UI:** [http://localhost:8000](http://localhost:8000)
- **Interactive API Documentation (Swagger):** [http://localhost:8000/docs](http://localhost:8000/docs)
- **Alternative API Documentation (ReDoc):** [http://localhost:8000/redoc](http://localhost:8000/redoc)

---

## Running Tests

### Backend Unit & Integration Tests (Pytest)
With your backend virtual environment active:
```bash
# From backend directory:
pytest tests -v

# Or from project root:
npm run test:backend
```

### End-to-End Browser Tests (Playwright)
Ensure the local server is running on `http://localhost:8000`:
```bash
# Install test dependencies:
npm install

# Run the complete full-application audit:
npm run test:e2e
```

---

## Security & Privacy Highlights

- **Dedicated AI Provider Separation:** Google Gemini is strictly isolated to the Resume Analyzer module. Groq is strictly isolated to Mock Interview (questions & Whisper STT) and MCQ generation. Neither service receives data outside its scope.
- **Zero Video Exfiltration:** All camera monitoring, gaze tracking, and facial orientation checks execute entirely within the client's browser using HTML5 Canvas and Web APIs. No video streams are saved or transmitted.
- **Ephemeral Audio Processing:** Voice inputs for mock interview answers are transcribed in memory and immediately discarded. No audio recordings are saved to disk or Supabase storage.
- **Row-Level Security (RLS):** All user data (resumes, analyses, interview sessions, MCQ results) is strictly isolated using PostgreSQL RLS policies governed by Supabase Auth JWTs.

---

## License

This project is licensed under the MIT License.
