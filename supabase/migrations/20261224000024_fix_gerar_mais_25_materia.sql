-- Correcao do "Gerar mais 25 questoes novas" no resultado do quiz.
-- A materia aprovada (ex.: 46 questoes de Nutricao Humana aprovadas
-- pelo OK final) precisa ser encontrada mesmo quando o quiz aberto
-- e um quiz antigo da mesma materia: course/title podem vir com
-- texto a mais, e as questoes antigas podem nao estar aprovadas.
-- Tambem nao bloqueia questao aprovada/conferida sem a etiqueta
-- de produto preenchida. So HOMOLOGACAO nesta etapa. Sem IA.

CREATE OR REPLACE FUNCTION public.training_question_pool(p_user UUID)
RETURNS TABLE(id UUID, subject TEXT, subject_key TEXT)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT q.id, q.subject, public.question_bank_normalize(q.subject)
  FROM public.questions q
  JOIN public.quizzes z ON z.id = q.quiz_id
  WHERE (q.product_lines IS NULL OR cardinality(q.product_lines) = 0
         OR 'faculdade' = ANY(q.product_lines))
    AND q.review_status = 'aprovada'
    AND q.answer_status = 'conferida'
    AND q.duplicate_of IS NULL
    AND trim(coalesce(q.subject, '')) <> ''
    AND (z.visibility = 'public' OR z.user_id = p_user OR public.is_app_admin())
$$;
REVOKE ALL ON FUNCTION public.training_question_pool(UUID) FROM PUBLIC, anon, authenticated;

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

  RETURN QUERY SELECT * FROM public.start_subject_training(v_subject, 25);
END $$;
REVOKE ALL ON FUNCTION public.start_quiz_more_questions(UUID,INTEGER) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.start_quiz_more_questions(UUID,INTEGER) TO authenticated;

NOTIFY pgrst, 'reload schema';
