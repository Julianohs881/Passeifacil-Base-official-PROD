-- Cronometro do quiz pausa ao sair e continua ao voltar.
-- Aplicar SO no Supabase de HOMOLOGACAO (ref gshegbecgsalstsebqjq).
-- Acumula so trechos com a tela aberta e visivel. Duelo nao muda.

ALTER TABLE public.quiz_attempts
  ADD COLUMN IF NOT EXISTS accumulated_seconds NUMERIC NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS segment_started_at TIMESTAMPTZ DEFAULT now();

-- Tentativas ja abertas: preserva o tempo ate aqui e pausa daqui
-- para frente passa a valer.
UPDATE public.quiz_attempts
   SET accumulated_seconds = GREATEST(0, EXTRACT(EPOCH FROM (now() - started_at))),
       segment_started_at = now()
 WHERE finished_at IS NULL AND mode <> 'duel';

CREATE OR REPLACE FUNCTION public.pause_quiz_attempt(p_attempt_id UUID)
RETURNS VOID
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  UPDATE public.quiz_attempts
     SET accumulated_seconds = coalesce(accumulated_seconds, 0) +
           GREATEST(0, EXTRACT(EPOCH FROM (now() - segment_started_at))),
         segment_started_at = NULL
   WHERE id = p_attempt_id AND user_id = auth.uid()
     AND finished_at IS NULL AND mode <> 'duel'
     AND segment_started_at IS NOT NULL;
END $$;

CREATE OR REPLACE FUNCTION public.resume_quiz_attempt(p_attempt_id UUID)
RETURNS VOID
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  -- Se o trecho ficou aberto por queda/fechamento brusco, conta
  -- no maximo o heartbeat de 15s mais folga, nunca o tempo fora.
  UPDATE public.quiz_attempts
     SET accumulated_seconds = coalesce(accumulated_seconds, 0) +
           CASE WHEN segment_started_at IS NULL THEN 0
                ELSE LEAST(30, GREATEST(0, EXTRACT(EPOCH FROM (now() - segment_started_at)))) END,
         segment_started_at = now()
   WHERE id = p_attempt_id AND user_id = auth.uid()
     AND finished_at IS NULL AND mode <> 'duel';
END $$;

GRANT EXECUTE ON FUNCTION public.pause_quiz_attempt(UUID),
  public.resume_quiz_attempt(UUID) TO authenticated;

CREATE OR REPLACE FUNCTION public.finish_quiz_attempt(p_attempt_id UUID, p_answers JSONB)
RETURNS TABLE(correct_count INTEGER, total_questions INTEGER, duration_seconds INTEGER)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  a public.quiz_attempts%ROWTYPE;
  v_correct INTEGER; v_total INTEGER; v_dur INTEGER;
  v_ids UUID[];
BEGIN
  SELECT * INTO a FROM public.quiz_attempts
   WHERE id = p_attempt_id AND user_id = auth.uid();
  IF NOT FOUND THEN RAISE EXCEPTION 'tentativa nao encontrada'; END IF;

  IF a.mode = 'duel' AND a.duel_id IS NOT NULL THEN
    SELECT d.question_ids INTO v_ids FROM public.duels d WHERE d.id = a.duel_id;
  END IF;

  IF a.finished_at IS NOT NULL THEN
    -- Já fechada: devolve placar saneado, sem recontar nem somar.
    IF v_ids IS NOT NULL THEN
      SELECT count(DISTINCT qid)::INTEGER INTO v_total
        FROM unnest(v_ids) AS qid;
      SELECT count(*) FILTER (WHERE aa.is_correct)::INTEGER INTO v_correct
        FROM public.quiz_attempt_answers aa
       WHERE aa.attempt_id = p_attempt_id
         AND aa.question_id = ANY(v_ids);
      v_correct := least(coalesce(v_correct, 0), v_total);
      IF a.correct_count IS DISTINCT FROM v_correct
         OR a.total_questions IS DISTINCT FROM v_total THEN
        UPDATE public.quiz_attempts
           SET correct_count = v_correct, total_questions = v_total
         WHERE id = p_attempt_id;
      END IF;
      RETURN QUERY SELECT v_correct, v_total, a.duration_seconds;
    ELSE
      RETURN QUERY SELECT a.correct_count, a.total_questions, a.duration_seconds;
    END IF;
    RETURN;
  END IF;

  INSERT INTO public.quiz_attempt_answers(attempt_id, question_id, selected_option, is_correct)
  SELECT p_attempt_id, q.id, (e->>'selected_option')::INTEGER,
         (e->>'selected_option')::INTEGER = q.correct_index
  FROM jsonb_array_elements(p_answers) e
  JOIN public.questions q ON q.id = (e->>'question_id')::UUID
  WHERE v_ids IS NULL OR q.id = ANY(v_ids)
  ON CONFLICT (attempt_id, question_id) DO NOTHING;

  IF v_ids IS NOT NULL THEN
    SELECT count(DISTINCT qid)::INTEGER INTO v_total
      FROM unnest(v_ids) AS qid;
    SELECT count(*) FILTER (WHERE aa.is_correct)::INTEGER INTO v_correct
      FROM public.quiz_attempt_answers aa
     WHERE aa.attempt_id = p_attempt_id
       AND aa.question_id = ANY(v_ids);
    v_correct := least(coalesce(v_correct, 0), v_total);
  ELSE
    SELECT count(*) FILTER (WHERE is_correct), count(*)
      INTO v_correct, v_total
      FROM public.quiz_attempt_answers WHERE attempt_id = p_attempt_id;
  END IF;

  -- Quiz normal: só tempo com a tela aberta e visível.
  -- Duelo mantém o relógio próprio, sem pausa.
  IF a.mode = 'duel' THEN
    v_dur := GREATEST(1, EXTRACT(EPOCH FROM (now() - a.started_at))::INTEGER);
  ELSE
    v_dur := GREATEST(1, CEIL(
      coalesce(a.accumulated_seconds, 0) +
      CASE WHEN a.segment_started_at IS NULL THEN 0
           ELSE EXTRACT(EPOCH FROM (now() - a.segment_started_at)) END
    )::INTEGER);
  END IF;
  UPDATE public.quiz_attempts
     SET finished_at = now(), duration_seconds = v_dur, segment_started_at = NULL,
         correct_count = v_correct, total_questions = v_total
   WHERE id = p_attempt_id;
  RETURN QUERY SELECT v_correct, v_total, v_dur;
END $$;
