-- Gerar mais 25: rodada nova zerada, sem respostas herdadas.
CREATE OR REPLACE FUNCTION public.start_quiz_more_questions(
  p_quiz_id UUID, p_count INTEGER DEFAULT 25)
RETURNS TABLE(session_id UUID, subject TEXT, requested_count INTEGER,
  total INTEGER, new_count INTEGER, repeated_count INTEGER,
  remaining_new BIGINT, questions JSONB)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_subject TEXT;
  v_title_key TEXT;
  v_course_key TEXT;
  r RECORD;
  v_open RECORD;
  v_open_found BOOLEAN := FALSE;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'login necessario'; END IF;
  IF coalesce(p_count, 25) <> 25 THEN
    RAISE EXCEPTION 'gerar mais 25 questoes novas';
  END IF;
  IF NOT public.duel_user_is_premium(auth.uid()) THEN
    RAISE EXCEPTION 'premium necessario para gerar mais questoes';
  END IF;

  SELECT public.question_bank_normalize(coalesce(z.title, '')),
         public.question_bank_normalize(coalesce(z.course, ''))
    INTO v_title_key, v_course_key
  FROM public.quizzes z WHERE z.id = p_quiz_id;

  -- 1) Materia aprovada mais frequente entre as questoes deste quiz.
  SELECT pool.subject INTO v_subject
  FROM public.training_question_pool(auth.uid()) pool
  JOIN public.questions qq ON qq.id = pool.id
  WHERE qq.quiz_id = p_quiz_id
  GROUP BY pool.subject, pool.subject_key
  ORDER BY count(*) DESC
  LIMIT 1;

  -- 2) Materia das questoes deste quiz (mesmo antigas/sem aprovacao)
  --    casando com materia aprovada do banco.
  IF v_subject IS NULL THEN
    SELECT pool.subject INTO v_subject
    FROM public.questions qq
    JOIN public.training_question_pool(auth.uid()) pool
      ON pool.subject_key = public.question_bank_normalize(coalesce(qq.subject, ''))
    WHERE qq.quiz_id = p_quiz_id
      AND trim(coalesce(qq.subject, '')) <> ''
    GROUP BY pool.subject, pool.subject_key
    ORDER BY count(*) DESC
    LIMIT 1;
  END IF;

  -- 3) Course do quiz igual a materia aprovada.
  IF v_subject IS NULL AND v_course_key <> '' THEN
    SELECT pool.subject INTO v_subject
    FROM public.training_question_pool(auth.uid()) pool
    WHERE pool.subject_key = v_course_key
    LIMIT 1;
  END IF;

  -- 4) Titulo/course do quiz contem a materia aprovada, ou o
  --    contrario (ex.: quiz "Nutricao Humana - prova 1").
  IF v_subject IS NULL THEN
    SELECT pool.subject INTO v_subject
    FROM (SELECT DISTINCT pool2.subject, pool2.subject_key
          FROM public.training_question_pool(auth.uid()) pool2) pool
    WHERE length(pool.subject_key) >= 4
      AND ((v_title_key <> '' AND (position(pool.subject_key in v_title_key) > 0
                                   OR position(v_title_key in pool.subject_key) > 0))
        OR (v_course_key <> '' AND (position(pool.subject_key in v_course_key) > 0
                                    OR position(v_course_key in pool.subject_key) > 0)))
    ORDER BY length(pool.subject_key) DESC
    LIMIT 1;
  END IF;

  IF v_subject IS NULL THEN
    RAISE EXCEPTION 'materia sem questao aprovada ainda';
  END IF;

  -- Rodada nova do Gerar mais comeca zerada: so reaproveita a
  -- sessao sorteada que ainda nao foi aberta/respondida (clique
  -- de novo no aviso de quantidade). Sessao com resposta e rodada
  -- anterior: sorteia outra, sem herdar respostas.
  SELECT s.id, s.subject_label, s.requested_count, s.question_ids,
         s.new_count, s.repeated_count
    INTO v_open
  FROM public.subject_training_sessions s
  WHERE s.user_id = auth.uid()
    AND s.source_quiz_id = p_quiz_id
    AND s.session_kind = 'mais_25'
    AND s.created_at > now() - interval '7 days'
    AND NOT EXISTS (SELECT 1 FROM public.subject_training_answers a
         WHERE a.session_id = s.id)
  ORDER BY s.created_at DESC
  LIMIT 1;
  v_open_found := FOUND;
  IF v_open_found THEN
    RETURN QUERY SELECT v_open.id, v_open.subject_label,
      v_open.requested_count,
      coalesce(cardinality(v_open.question_ids), 0),
      v_open.new_count, v_open.repeated_count, 0::BIGINT,
      coalesce((
        SELECT jsonb_agg(jsonb_build_object(
                 'id', q.id, 'statement', q.statement,
                 'options', q.options, 'image_url', q.image_url,
                 'topic', q.topic, 'difficulty', q.difficulty,
                 'institution', q.institution)
               ORDER BY array_position(v_open.question_ids, q.id))
        FROM public.questions q WHERE q.id = ANY(v_open.question_ids)
      ), '[]'::jsonb);
    RETURN;
  END IF;

  SELECT * INTO r FROM public.start_subject_training(v_subject, 25);
  -- Liga a sessao ao quiz de origem: o front abre outro quiz em
  -- tela cheia (/quiz/:id/mais-25/:sessionId) e confere a origem.
  -- session_kind separa do banco_inicial: abertura do quiz nunca
  -- reaproveita sessao de mais 25.
  UPDATE public.subject_training_sessions
  SET source_quiz_id = p_quiz_id, session_kind = 'mais_25'
  WHERE id = r.session_id;
  RETURN QUERY SELECT r.session_id, r.subject, r.requested_count,
    r.total, r.new_count, r.repeated_count, r.remaining_new, r.questions;
END $$;
REVOKE ALL ON FUNCTION public.start_quiz_more_questions(UUID,INTEGER) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.start_quiz_more_questions(UUID,INTEGER) TO authenticated;
NOTIFY pgrst, 'reload schema';
