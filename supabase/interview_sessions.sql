-- ============================================================================
-- Migration: Create public.interview_sessions table for AI Mock Interview
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.interview_sessions (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    interview_type TEXT NOT NULL CHECK (interview_type IN ('role_based', 'resume_based')),
    role TEXT NOT NULL,
    difficulty TEXT NOT NULL,
    overall_score NUMERIC(5,2) NULL,
    category_scores JSONB NOT NULL DEFAULT '{}'::jsonb,
    questions JSONB NOT NULL DEFAULT '[]'::jsonb,
    final_report JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Indexes for performance & query optimization
CREATE INDEX IF NOT EXISTS idx_interview_sessions_user_id ON public.interview_sessions(user_id);
CREATE INDEX IF NOT EXISTS idx_interview_sessions_created_at ON public.interview_sessions(created_at DESC);

-- Enable Row Level Security (RLS)
ALTER TABLE public.interview_sessions ENABLE ROW LEVEL SECURITY;

-- RLS Policies: Authenticated users can only view, insert, update, and delete their own sessions
DROP POLICY IF EXISTS "interview_sessions_select_own" ON public.interview_sessions;
CREATE POLICY "interview_sessions_select_own" ON public.interview_sessions
    FOR SELECT TO authenticated
    USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "interview_sessions_insert_own" ON public.interview_sessions;
CREATE POLICY "interview_sessions_insert_own" ON public.interview_sessions
    FOR INSERT TO authenticated
    WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "interview_sessions_update_own" ON public.interview_sessions;
CREATE POLICY "interview_sessions_update_own" ON public.interview_sessions
    FOR UPDATE TO authenticated
    USING (auth.uid() = user_id)
    WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "interview_sessions_delete_own" ON public.interview_sessions;
CREATE POLICY "interview_sessions_delete_own" ON public.interview_sessions
    FOR DELETE TO authenticated
    USING (auth.uid() = user_id);
