-- ==============================================================================
-- TalentFlow AI — Supabase Schema & RLS for Skill MCQ Attempts
-- ==============================================================================

-- 1. Create table for storing completed MCQ tests
CREATE TABLE IF NOT EXISTS public.mcq_attempts (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    test_type TEXT NOT NULL CHECK (test_type IN ('aptitude', 'technical')),
    role TEXT,
    difficulty TEXT NOT NULL DEFAULT 'Intermediate',
    career_field TEXT,
    questions JSONB DEFAULT '[]'::jsonb NOT NULL,
    answers JSONB DEFAULT '[]'::jsonb NOT NULL,
    selected_answers JSONB DEFAULT '{}'::jsonb NOT NULL,
    score NUMERIC(5,2) NOT NULL,
    total_questions INTEGER NOT NULL DEFAULT 10,
    percentage NUMERIC(5,2) NOT NULL,
    time_taken_seconds INTEGER,
    completed_at TIMESTAMPTZ DEFAULT now() NOT NULL,
    created_at TIMESTAMPTZ DEFAULT now() NOT NULL
);

-- 2. Ensure columns exist if table was already created in prior revisions
ALTER TABLE public.mcq_attempts ADD COLUMN IF NOT EXISTS test_type TEXT;
ALTER TABLE public.mcq_attempts ADD COLUMN IF NOT EXISTS difficulty TEXT DEFAULT 'Intermediate';
ALTER TABLE public.mcq_attempts ADD COLUMN IF NOT EXISTS selected_answers JSONB DEFAULT '{}'::jsonb;
ALTER TABLE public.mcq_attempts ADD COLUMN IF NOT EXISTS completed_at TIMESTAMPTZ DEFAULT now();

-- 3. Row Level Security (RLS)
ALTER TABLE public.mcq_attempts ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "mcq_attempts_select_own" ON public.mcq_attempts;
CREATE POLICY "mcq_attempts_select_own" ON public.mcq_attempts
    FOR SELECT TO authenticated
    USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "mcq_attempts_insert_own" ON public.mcq_attempts;
CREATE POLICY "mcq_attempts_insert_own" ON public.mcq_attempts
    FOR INSERT TO authenticated
    WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "mcq_attempts_update_own" ON public.mcq_attempts;
CREATE POLICY "mcq_attempts_update_own" ON public.mcq_attempts
    FOR UPDATE TO authenticated
    USING (auth.uid() = user_id)
    WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "mcq_attempts_delete_own" ON public.mcq_attempts;
CREATE POLICY "mcq_attempts_delete_own" ON public.mcq_attempts
    FOR DELETE TO authenticated
    USING (auth.uid() = user_id);

-- 4. Performance Indexes
CREATE INDEX IF NOT EXISTS idx_mcq_attempts_user_id ON public.mcq_attempts(user_id);
CREATE INDEX IF NOT EXISTS idx_mcq_attempts_created_at ON public.mcq_attempts(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_mcq_attempts_completed_at ON public.mcq_attempts(completed_at DESC);
