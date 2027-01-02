-- Duda nos flashcards (homologação, teste do Juliano em
-- 29/12/2026). Registro mínimo do erro no cartão para o servidor
-- liberar a explicação só depois do Errei, igual ao quiz.
-- Aplicar SÓ na homologação (ref gshegbecgsalstsebqjq).
-- Independente da migration 000006: pode aplicar antes ou depois.

CREATE TABLE IF NOT EXISTS public.flashcard_attempts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  question_id UUID NOT NULL,
  quiz_id UUID,
  is_correct BOOLEAN NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE public.flashcard_attempts ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "flashcard_attempts_insert_own" ON public.flashcard_attempts;
CREATE POLICY "flashcard_attempts_insert_own"
  ON public.flashcard_attempts FOR INSERT TO authenticated
  WITH CHECK (user_id = auth.uid());

DROP POLICY IF EXISTS "flashcard_attempts_select_own" ON public.flashcard_attempts;
CREATE POLICY "flashcard_attempts_select_own"
  ON public.flashcard_attempts FOR SELECT TO authenticated
  USING (user_id = auth.uid());

CREATE INDEX IF NOT EXISTS flashcard_attempts_user_question_idx
  ON public.flashcard_attempts (user_id, question_id, created_at DESC);

-- Cache da explicação padrão do cartão usa selected_index = -1.
ALTER TABLE public.question_doubt_cache
  DROP CONSTRAINT IF EXISTS question_doubt_cache_selected_index_check;
ALTER TABLE public.question_doubt_cache
  ADD CONSTRAINT question_doubt_cache_selected_index_check
  CHECK (selected_index >= -1);
