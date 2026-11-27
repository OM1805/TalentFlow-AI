-- ==============================================================================
-- TalentFlow AI - Resume Parsing Schema Update (Step 4)
-- Adds columns for extracted text, parsing status, and error logs to public.resumes
-- ==============================================================================

ALTER TABLE public.resumes 
ADD COLUMN IF NOT EXISTS extracted_text TEXT,
ADD COLUMN IF NOT EXISTS parsing_status TEXT DEFAULT 'pending',
ADD COLUMN IF NOT EXISTS parsing_error TEXT;
