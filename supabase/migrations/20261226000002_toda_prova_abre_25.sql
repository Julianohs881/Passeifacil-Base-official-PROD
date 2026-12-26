-- Homologacao Passei Facil (ref gshegbecgsalstsebqjq) somente.
-- Toda prova da comunidade/entrada de quiz com mais de 25 questoes
-- abre com sessao inicial de 25 sorteadas. A sessao marca historico,
-- entao Gerar mais questoes sorteia novas sem repetir as primeiras.
-- Regra gratuita/Premium do Gerar mais nao muda. Producao intocavel.

CREATE OR REPLACE FUNCTION public.start_quiz_bank_questions(p_quiz_id UUID)
RETURNS TABLE(is_bank BOOLEAN, session_id UUID, subject TEXT,
  total_pool BIGINT, question_ids UUID[])
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_title TEXT;
  v_course TEXT;
  v_title_key TEXT;
  v_course_key TEXT;
  v_is_bank BOOLEAN := FALSE;
  v_subject TEXT;
  v_subject_key TEXT;
  v_total_pool BIGINT := 0;
  v_session UUID;
  v_ids UUID[];
  v_valid_ids UUID[];
  v_extra_ids UUID[];
  v_new INTEGER := 0;
  v_answered_all BOOLEAN := FALSE;
  v_wanted INTEGER;
  v_from_students BOOLEAN := FALSE;
  v_visibility TEXT;
  v_owner UUID;
  v_question_count BIGINT := 0;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'login necessario'; END IF;

  SELECT z.title, z.course, coalesce(z.from_student_submissions, FALSE),
         z.visibility, z.user_id
    INTO v_title, v_course, v_from_students, v_visibility, v_owner
  FROM public.quizzes z WHERE z.id = p_quiz_id;
  IF NOT FOUND THEN
    RETURN QUERY SELECT FALSE, NULL::UUID, NULL::TEXT, 0::BIGINT,
      ARRAY[]::UUID[];
    RETURN;
  END IF;
  v_title_key := public.question_bank_normalize(coalesce(v_title, ''));
  v_course_key := public.question_bank_normalize(coalesce(v_course, ''));

  -- Toda prova acessivel com mais de 25 questoes abre com 25
  -- sorteadas, nao so quiz-colecao do banco. Ex.: Alimentos
  -- Funcionais com 47. Prova privada de outro aluno nao entra.
  SELECT count(*) INTO v_question_count
  FROM public.questions q WHERE q.quiz_id = p_quiz_id;
  v_is_bank := (v_visibility = 'public' OR v_owner = auth.uid()
                OR public.is_app_admin())
    AND (v_from_students
      OR v_title_key LIKE 'banco enviado pelos alunos%'
      OR v_question_count > 25);
  IF NOT v_is_bank THEN
    RETURN QUERY SELECT FALSE, NULL::UUID, NULL::TEXT, 0::BIGINT,
      ARRAY[]::UUID[];
    RETURN;
  END IF;

  -- Materia aprovada deste quiz (mesma resolucao do Gerar mais 25).
  SELECT pool.subject, pool.subject_key INTO v_subject, v_subject_key
  FROM public.training_question_pool(auth.uid()) pool
  JOIN public.questions qq ON qq.id = pool.id
  WHERE qq.quiz_id = p_quiz_id
  GROUP BY pool.subject, pool.subject_key
  ORDER BY count(*) DESC
  LIMIT 1;

  IF v_subject IS NULL THEN
    SELECT pool.subject, pool.subject_key INTO v_subject, v_subject_key
    FROM public.questions qq
    JOIN public.training_question_pool(auth.uid()) pool
      ON pool.subject_key = public.question_bank_normalize(coalesce(qq.subject, ''))
    WHERE qq.quiz_id = p_quiz_id
      AND trim(coalesce(qq.subject, '')) <> ''
    GROUP BY pool.subject, pool.subject_key
    ORDER BY count(*) DESC
    LIMIT 1;
  END IF;

  IF v_subject IS NULL AND v_course_key <> '' THEN
    SELECT pool.subject, pool.subject_key INTO v_subject, v_subject_key
    FROM public.training_question_pool(auth.uid()) pool
    WHERE pool.subject_key = v_course_key
    LIMIT 1;
  END IF;

  IF v_subject IS NULL THEN
    SELECT pool.subject, pool.subject_key INTO v_subject, v_subject_key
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
    RETURN QUERY SELECT TRUE, NULL::UUID, NULL::TEXT, 0::BIGINT,
      ARRAY[]::UUID[];
    RETURN;
  END IF;

  SELECT count(*) INTO v_total_pool
  FROM public.training_question_pool(auth.uid()) pool
  WHERE pool.subject_key = v_subject_key;
  v_wanted := least(25, v_total_pool::INTEGER);

  -- Uma sessao inicial por aluno/quiz, mesmo abrindo em duas abas.
  PERFORM pg_advisory_xact_lock(
    hashtextextended(auth.uid()::TEXT || ':' || p_quiz_id::TEXT, 0));

  -- So a sessao INICIAL do banco: sessao de "mais 25" tem o mesmo
  -- source_quiz_id e nao pode virar a abertura do quiz (era isso
  -- que fazia o proximo Gerar mais 25 sair 0 novas/25 revisao).
  SELECT s.id, s.question_ids INTO v_session, v_ids
  FROM public.subject_training_sessions s
  WHERE s.user_id = auth.uid()
    AND s.source_quiz_id = p_quiz_id
    AND s.session_kind = 'banco_inicial'
  ORDER BY s.created_at DESC
  LIMIT 1
  FOR UPDATE;

  IF v_session IS NOT NULL THEN
    SELECT coalesce(array_agg(pool.id ORDER BY array_position(v_ids, pool.id)),
                    ARRAY[]::UUID[])
      INTO v_valid_ids
    FROM public.training_question_pool(auth.uid()) pool
    WHERE pool.subject_key = v_subject_key
      AND pool.id = ANY(coalesce(v_ids, ARRAY[]::UUID[]));

    v_valid_ids := coalesce(v_valid_ids[1:25], ARRAY[]::UUID[]);

    SELECT coalesce(cardinality(v_valid_ids), 0) > 0 AND NOT EXISTS (
      SELECT 1 FROM unnest(v_valid_ids) AS vid
      WHERE NOT EXISTS (
        SELECT 1 FROM public.quiz_answers qa
        WHERE qa.user_id = auth.uid() AND qa.question_id = vid)
      AND NOT EXISTS (
        SELECT 1 FROM public.subject_training_answers ta
        WHERE ta.user_id = auth.uid() AND ta.question_id = vid)
    ) INTO v_answered_all;

    -- Completa ate 25 se alguma questao saiu do banco e o aluno
    -- ainda nao terminou; terminou, mantem as mesmas 25 e o
    -- resultado oferece Gerar mais 25.
    IF coalesce(cardinality(v_valid_ids), 0) < v_wanted
       AND NOT v_answered_all THEN
      WITH pool AS (
        SELECT pool2.id FROM public.training_question_pool(auth.uid()) pool2
        WHERE pool2.subject_key = v_subject_key
          AND NOT (pool2.id = ANY(v_valid_ids))
      ), ranked AS (
        SELECT pool.id,
               row_number() OVER (
                 ORDER BY coalesce(h.last_seen, '-infinity'::timestamptz) ASC,
                          coalesce(h.seen_count, 0) ASC,
                          random()) AS rn
        FROM pool
        LEFT JOIN public.training_question_history(auth.uid()) h
          ON h.question_id = pool.id
      )
      SELECT coalesce(array_agg(id ORDER BY rn), ARRAY[]::UUID[])
        INTO v_extra_ids
      FROM ranked
      WHERE rn <= v_wanted - coalesce(cardinality(v_valid_ids), 0);

      v_valid_ids := v_valid_ids || coalesce(v_extra_ids, ARRAY[]::UUID[]);
      UPDATE public.subject_training_sessions
      SET question_ids = v_valid_ids
      WHERE id = v_session;
    END IF;

    RETURN QUERY SELECT TRUE, v_session, v_subject, v_total_pool, v_valid_ids;
    RETURN;
  END IF;

  WITH pool AS (
    SELECT pool2.id FROM public.training_question_pool(auth.uid()) pool2
    WHERE pool2.subject_key = v_subject_key
  ), ranked AS (
    SELECT pool.id,
           (h.question_id IS NULL) AS is_new,
           row_number() OVER (
             ORDER BY coalesce(h.last_seen, '-infinity'::timestamptz) ASC,
                      coalesce(h.seen_count, 0) ASC,
                      random()) AS rn
    FROM pool
    LEFT JOIN public.training_question_history(auth.uid()) h
      ON h.question_id = pool.id
  )
  SELECT coalesce(array_agg(id ORDER BY rn), ARRAY[]::UUID[]),
         count(*) FILTER (WHERE is_new)::INTEGER
    INTO v_ids, v_new
  FROM ranked WHERE rn <= 25;

  INSERT INTO public.subject_training_sessions(
    user_id, subject_key, subject_label, requested_count, question_ids,
    new_count, repeated_count, source_quiz_id, session_kind)
  VALUES (auth.uid(), v_subject_key, v_subject, 25, v_ids,
          v_new, coalesce(cardinality(v_ids), 0) - v_new, p_quiz_id,
          'banco_inicial')
  RETURNING id INTO v_session;

  RETURN QUERY SELECT TRUE, v_session, v_subject, v_total_pool, v_ids;
END $$;
REVOKE ALL ON FUNCTION public.start_quiz_bank_questions(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.start_quiz_bank_questions(UUID) TO authenticated;

SELECT proname FROM pg_proc
WHERE pronamespace = 'public'::regnamespace
  AND proname = 'start_quiz_bank_questions';

NOTIFY pgrst, 'reload schema';
