-- Homologação: cancelar própria chamada, destacar resposta certa após
-- travar a resposta e ranking de duelos da semana. Aditiva, sem apagar dados.

CREATE OR REPLACE FUNCTION public.cancel_duel(p_duel_id UUID)
RETURNS BOOLEAN LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE d public.duels%ROWTYPE;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'login necessario'; END IF;
  SELECT * INTO d FROM public.duels WHERE id = p_duel_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'duelo nao encontrado'; END IF;
  IF d.creator_id <> auth.uid() THEN RAISE EXCEPTION 'so quem chamou pode cancelar'; END IF;
  IF d.accepted_at IS NOT NULL THEN RAISE EXCEPTION 'duelo ja aceito'; END IF;
  UPDATE public.duels SET status = 'expired' WHERE id = p_duel_id;
  RETURN TRUE;
END $$;
GRANT EXECUTE ON FUNCTION public.cancel_duel(UUID) TO authenticated;

-- correct_index só volta depois que a resposta foi travada no servidor.
DROP FUNCTION IF EXISTS public.answer_duel_question(UUID, UUID, INTEGER);
CREATE FUNCTION public.answer_duel_question(
  p_attempt_id UUID, p_question_id UUID, p_selected_option INTEGER)
RETURNS TABLE(is_correct BOOLEAN, answered_count INTEGER, correct_index INTEGER)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE a public.quiz_attempts%ROWTYPE; v_correct BOOLEAN; v_index INTEGER;
BEGIN
  SELECT * INTO a FROM public.quiz_attempts
   WHERE id = p_attempt_id AND user_id = auth.uid() AND mode = 'duel';
  IF NOT FOUND THEN RAISE EXCEPTION 'tentativa nao encontrada'; END IF;
  IF a.finished_at IS NOT NULL THEN RAISE EXCEPTION 'tentativa ja finalizada'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.duels d
                  WHERE d.id = a.duel_id AND p_question_id = ANY(d.question_ids)) THEN
    RAISE EXCEPTION 'questao fora do duelo';
  END IF;
  INSERT INTO public.quiz_attempt_answers(attempt_id, question_id, selected_option, is_correct)
  SELECT p_attempt_id, q.id, p_selected_option, p_selected_option = q.correct_index
    FROM public.questions q WHERE q.id = p_question_id
  ON CONFLICT (attempt_id, question_id) DO NOTHING;
  SELECT aa.is_correct, q.correct_index INTO v_correct, v_index
    FROM public.quiz_attempt_answers aa
    JOIN public.questions q ON q.id = aa.question_id
   WHERE aa.attempt_id = p_attempt_id AND aa.question_id = p_question_id;
  RETURN QUERY SELECT v_correct,
    (SELECT count(*)::INTEGER FROM public.quiz_attempt_answers
      WHERE attempt_id = p_attempt_id),
    v_index;
END $$;
GRANT EXECUTE ON FUNCTION public.answer_duel_question(UUID, UUID, INTEGER) TO authenticated;

-- Ranking da semana: vitórias em duelos terminados pelos dois nos
-- últimos 7 dias. Empate em acertos decide no menor tempo.
CREATE OR REPLACE FUNCTION public.duel_week_ranking(p_limit INTEGER DEFAULT 5)
RETURNS TABLE(user_id UUID, name TEXT, wins BIGINT, duels BIGINT, correct BIGINT)
LANGUAGE sql SECURITY DEFINER SET search_path = public AS $$
  WITH finished AS (
    SELECT a.duel_id, a.user_id, a.correct_count, a.duration_seconds
    FROM public.quiz_attempts a
    WHERE a.mode = 'duel' AND a.finished_at IS NOT NULL
      AND a.finished_at >= now() - interval '7 days'
  ), paired AS (
    SELECT f.user_id, f.correct_count,
      CASE WHEN f.correct_count > o.correct_count
             OR (f.correct_count = o.correct_count
                 AND f.duration_seconds < o.duration_seconds)
           THEN 1 ELSE 0 END AS win
    FROM finished f
    JOIN finished o ON o.duel_id = f.duel_id AND o.user_id <> f.user_id
  )
  SELECT p.user_id, coalesce(pr.name, 'Aluno') AS name,
         sum(p.win)::BIGINT AS wins, count(*)::BIGINT AS duels,
         sum(p.correct_count)::BIGINT AS correct
  FROM paired p LEFT JOIN public.profiles pr ON pr.id = p.user_id
  GROUP BY p.user_id, pr.name
  ORDER BY wins DESC, correct DESC, duels DESC
  LIMIT p_limit
$$;
GRANT EXECUTE ON FUNCTION public.duel_week_ranking(INTEGER) TO authenticated;
