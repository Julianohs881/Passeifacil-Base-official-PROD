-- Duelo: placar sem recontar (teste Juliano x Luan, 26/12/2026).
-- Sintomas: placar 12/10, 18/10, 20/10; pergunta reaparecendo;
-- questões divergentes entre os dois.
-- Causas tratadas aqui:
--  1) finish_quiz_attempt contava TODAS as respostas da tentativa,
--     inclusive de questão fora do duelo acumulada numa reentrada.
--     Agora duelo conta só question_ids do duelo, total = ids
--     distintos do duelo e acertos nunca passam do total.
--  2) answer_duel_question não devolvia correct_index (a tela
--     espera) e contava respostas fora do duelo.
--  3) get_duel_questions/pick_duel_questions podiam entregar a
--     mesma questão com ids diferentes (content_hash igual).
-- Aplicar SÓ no Supabase de HOMOLOGAÇÃO (ref gshegbecgsalstsebqjq).

-- 1) Fechar tentativa: duelo conta só as questões do duelo.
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

  v_dur := GREATEST(1, EXTRACT(EPOCH FROM (now() - a.started_at))::INTEGER);
  UPDATE public.quiz_attempts
     SET finished_at = now(), duration_seconds = v_dur,
         correct_count = v_correct, total_questions = v_total
   WHERE id = p_attempt_id;
  RETURN QUERY SELECT v_correct, v_total, v_dur;
END $$;

-- 2) Travar resposta do duelo: devolve gabarito da questão já
-- travada e conta só respostas das questões do duelo.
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
    (SELECT count(*)::INTEGER
       FROM public.quiz_attempt_answers aa
       JOIN public.duels d ON d.id = a.duel_id
      WHERE aa.attempt_id = p_attempt_id
        AND aa.question_id = ANY(d.question_ids)),
    v_index;
END $$;
GRANT EXECUTE ON FUNCTION public.answer_duel_question(UUID, UUID, INTEGER)
  TO authenticated;

-- 3) Questões do duelo: mesma lista, mesma ordem para os dois,
-- sem repetir a mesma questão com outro id.
CREATE OR REPLACE FUNCTION public.get_duel_questions(p_duel_id UUID)
RETURNS TABLE(id UUID, statement TEXT, options TEXT[], image_url TEXT)
LANGUAGE sql SECURITY DEFINER SET search_path = public AS $$
  SELECT picked.id, picked.statement, picked.options, picked.image_url
  FROM (
    SELECT DISTINCT ON (
             coalesce(nullif(q.content_hash, ''), q.id::text))
           q.id, q.statement, q.options, q.image_url,
           array_position(d.question_ids, q.id) AS pos
      FROM public.duels d
      JOIN public.questions q ON q.id = ANY(d.question_ids)
     WHERE d.id = p_duel_id
       AND d.accepted_at IS NOT NULL
       AND auth.uid() IN (d.creator_id, d.opponent_id)
       AND public.duel_user_can_play(auth.uid(), p_duel_id)
     ORDER BY coalesce(nullif(q.content_hash, ''), q.id::text),
              array_position(d.question_ids, q.id)
  ) picked
  ORDER BY picked.pos
$$;

-- 4) Sorteio da comunidade sem questão repetida (content_hash).
CREATE OR REPLACE FUNCTION public.pick_duel_questions(
  p_subject TEXT, p_creator UUID, p_opponent UUID,
  p_count INTEGER, p_exclude_duel UUID DEFAULT NULL)
RETURNS UUID[] LANGUAGE sql SECURITY DEFINER SET search_path = public AS $$
  WITH pool AS (
    SELECT DISTINCT ON (coalesce(nullif(q.content_hash, ''), q.id::text)) q.id
    FROM public.questions q JOIN public.quizzes z ON z.id = q.quiz_id
    WHERE z.visibility = 'public'
      AND 'faculdade' = ANY(q.product_lines)
      AND q.duplicate_of IS NULL
      AND q.review_status <> 'rejeitada'
      AND q.answer_status NOT IN ('duvidosa','errada')
      AND (p_subject IS NULL OR p_subject = ''
        OR z.course ILIKE '%'||p_subject||'%'
        OR z.title ILIKE '%'||p_subject||'%'
        OR public.question_bank_normalize(q.subject) LIKE '%' || public.question_bank_normalize(p_subject) || '%'
        OR public.question_bank_normalize(q.topic) LIKE '%' || public.question_bank_normalize(p_subject) || '%')
    ORDER BY coalesce(nullif(q.content_hash, ''), q.id::text), q.created_at ASC, q.id ASC
  ), ranked AS (
    SELECT p.id,
      row_number() OVER (
        ORDER BY greatest(
          coalesce(ch.last_seen, '-infinity'::timestamptz),
          coalesce(oh.last_seen, '-infinity'::timestamptz)) ASC,
          (coalesce(ch.seen_count,0) + coalesce(oh.seen_count,0)) ASC,
          random()) AS rn
    FROM pool p
    LEFT JOIN public.duel_question_history(p_creator, p_exclude_duel) ch ON ch.question_id = p.id
    LEFT JOIN public.duel_question_history(p_opponent, p_exclude_duel) oh
      ON p_opponent IS NOT NULL AND oh.question_id = p.id
  )
  SELECT array_agg(id ORDER BY rn) FROM ranked WHERE rn <= p_count
$$;

-- Conferência: tentativas antigas com placar acima do total
-- (saneadas na próxima leitura de finish; front já limita):
SELECT count(*) AS tentativas_duelo_placar_acima_do_total
  FROM public.quiz_attempts a
  JOIN public.duels d ON d.id = a.duel_id
 WHERE a.mode = 'duel' AND a.finished_at IS NOT NULL
   AND a.correct_count > (
     SELECT count(DISTINCT qid) FROM unnest(d.question_ids) AS qid);
