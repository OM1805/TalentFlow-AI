# End-to-End & Browser Test Suite (Playwright)

This directory contains integration and end-to-end tests for TalentFlow AI using Playwright and Node.js.

## Prerequisites

- Node.js 18+ installed
- Dependencies installed from root: `npm install`
- Local FastAPI backend running: `uvicorn app.main:app --reload` (from `backend/` directory or root)

## Key Test Suites

- **Full Application Audit (`test_final_full_application_audit.mjs`):**  
  Comprehensive test covering all user flows: authentication, navigation, resume upload & analysis, mock interview with camera & audio, MCQ tests, and history verification.  
  Run via:
  ```bash
  npm run test:e2e
  # or
  node tests_js/test_final_full_application_audit.mjs
  ```

- **Resume Analyzer E2E (`test_resume_analyzer_live.mjs`):**  
  Tests document parsing (PDF/DOCX), validation, ATS scoring, and error handling.

- **Mock Interview & Camera Monitoring (`test_camera_monitoring.mjs`, `test_interview_live.mjs`):**  
  Validates camera controller, face detection, gaze tracking, and zero-network-exfiltration guarantees.

- **MCQ Flow (`test_mcq_frontend_flow.mjs`, `test_mcq_persistence_history_live.mjs`):**  
  Tests question generation, timer countdown, submission, and score persistence.

- **Auth & Session Refresh (`test_jwt_refresh_flow.mjs`, `test_step8e_auth_live.mjs`):**  
  Tests JWT bearer handling, session recovery, and token refresh.

## Test Fixtures (`fixtures/`)

- `sample_resume.pdf` — Sample valid PDF resume for upload testing.
- `sample_resume.docx` — Sample valid DOCX resume for upload testing.
- `invalid_resume.exe` — Mock invalid binary file for file validation rejection tests.
