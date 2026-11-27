# TalentFlow AI — FastAPI Backend Foundation

This directory houses the Python + FastAPI backend for the migrated architecture of TalentFlow AI.

> [!IMPORTANT]
> **Migration Status:** Step 3 (FastAPI Supabase Foundation Only).  
> The Resume Analyzer and Mock Interview migrations have **NOT** started yet.  
> This step does **NOT** modify any Supabase database schema, tables, columns, RLS policies, triggers, storage settings, or existing records.

---

## 1. Prerequisites

- Python 3.12+ installed on your system.

---

## 2. Virtual Environment Setup

From the `backend` directory:

```bash
# Create virtual environment
python -m venv .venv

# Activate virtual environment
# Windows (PowerShell):
.\.venv\Scripts\Activate.ps1

# Windows (Command Prompt):
.\.venv\Scripts\activate.bat

# Linux / macOS:
source .venv/bin/activate
```

---

## 3. Install Dependencies

With the virtual environment activated:

```bash
pip install -r requirements.txt
```

---

## 4. Environment Configuration

Copy `.env.example` to `.env` if local override values are needed:

```bash
cp .env.example .env
```

The application automatically reads configuration from `.env`, `.env.local`, or parent directory `.env` files without committing secrets to source control.

Required environment variable names:
- `SUPABASE_URL` (or `VITE_SUPABASE_URL`): Your Supabase project URL.
- `SUPABASE_ANON_KEY` (or `VITE_SUPABASE_ANON_KEY`): Supabase anonymous client API key.
- `SUPABASE_SERVICE_ROLE_KEY`: Optional server-side service role key.
- `GEMINI_API_KEY`: Strictly reserved for Resume Analyzer (Step 5).
- `GROQ_API_KEY`: Strictly reserved for Mock Interview (Step 6).

---

## 5. Supabase Integration & Foundation

The backend integrates with the existing Supabase project via `app/services/supabase.py` and `app/dependencies.py`:
- **Lazy Initialization:** The client is not instantiated at import time; it is created on-demand using cached settings.
- **User-Scoped Client:** Generates a client scoped to the caller's JWT Bearer token so that all database queries and storage downloads automatically obey existing PostgreSQL Row Level Security (RLS) rules.
- **Authentication Dependency (`get_current_user`):** Validates the Bearer token passed in the `Authorization` header via `client.auth.get_user(token)` and yields the authenticated user object to route handlers.
- **Existing Tables:** References existing `profiles`, `resumes`, `analyses`, and `interview_sessions` tables.
- **Existing Storage Bucket:** References the private `resumes` bucket (20 MB limit) for resume documents.

---

## 6. Running the Development Server

From the `backend` directory with the virtual environment active:

```bash
uvicorn app.main:app --reload --port 8000
```

---

## 7. Available Health Endpoints

- **`GET /health`**  
  Returns: `{"status": "ok"}`
- **`GET /api/health`**  
  Returns: `{"status": "ok"}`
- **Interactive Documentation (Swagger):**  
  `http://localhost:8000/docs`
- **Alternative Documentation (ReDoc):**  
  `http://localhost:8000/redoc`

---

## 8. Next Steps in Migration

1. **Step 4:** Resume parser service (PDF/DOCX extraction).
2. **Step 5:** Resume Analyzer Gemini AI service.
3. **Step 6:** Mock Interview Groq AI & Whisper STT service.
