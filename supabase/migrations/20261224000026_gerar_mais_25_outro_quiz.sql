-- "Gerar mais 25 questoes novas" abre OUTRO quiz em tela cheia,
-- igual ao que o aluno estava respondendo, com as 25 sorteadas.
-- Nada de responder embutido na tela de resultado.
-- A sessao sorteada passa a guardar o quiz de origem, o front le
-- a sessao do proprio aluno para montar o quiz novo e refazer
-- limpa as respostas da sessao no servidor.
-- Sorteio igual ao de antes: mesma materia, sem repetir historico;
-- zerou, volta para as mais antigas misturadas.
-- So HOMOLOGACAO nesta etapa. Sem IA.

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

  SELECT * INTO r FROM public.start_subject_training(v_subject, 25);
  -- Liga a sessao ao quiz de origem: o front abre outro quiz em
  -- tela cheia (/quiz/:id/mais-25/:sessionId) e confere a origem.
  UPDATE public.subject_training_sessions
  SET source_quiz_id = p_quiz_id
  WHERE id = r.session_id;
  RETURN QUERY SELECT r.session_id, r.subject, r.requested_count,
    r.total, r.new_count, r.repeated_count, r.remaining_new, r.questions;
END $$;
REVOKE ALL ON FUNCTION public.start_quiz_more_questions(UUID,INTEGER) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.start_quiz_more_questions(UUID,INTEGER) TO authenticated;

-- Leitura da sessao de mais 25 do proprio aluno (quiz novo).
CREATE OR REPLACE FUNCTION public.get_quiz_more_session(p_session_id UUID)
RETURNS TABLE(session_id UUID, source_quiz_id UUID, subject TEXT,
  total INTEGER, new_count INTEGER, repeated_count INTEGER,
  question_ids UUID[])
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'login necessario'; END IF;
  RETURN QUERY
  SELECT s.id, s.source_quiz_id, s.subject_label,
         coalesce(cardinality(s.question_ids), 0),
         s.new_count, s.repeated_count, s.question_ids
  FROM public.subject_training_sessions s
  WHERE s.id = p_session_id AND s.user_id = auth.uid();
END $$;
REVOKE ALL ON FUNCTION public.get_quiz_more_session(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_quiz_more_session(UUID) TO authenticated;

-- Refazer (tudo ou so os erros) no quiz de mais 25: limpa as
-- respostas da sessao para ela nao voltar respondida ao reabrir.
CREATE OR REPLACE FUNCTION public.reset_quiz_more_session(
  p_session_id UUID, p_question_ids UUID[] DEFAULT NULL)
RETURNS VOID
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_session UUID;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'login necessario'; END IF;
  SELECT s.id INTO v_session
  FROM public.subject_training_sessions s
  WHERE s.id = p_session_id AND s.user_id = auth.uid()
  FOR UPDATE;
  IF v_session IS NULL THEN RAISE EXCEPTION 'treino nao encontrado'; END IF;

  DELETE FROM public.subject_training_answers a
  WHERE a.session_id = p_session_id
    AND a.user_id = auth.uid()
    AND (p_question_ids IS NULL OR a.question_id = ANY(p_question_ids));

  UPDATE public.subject_training_sessions s SET
    correct_count = (
      SELECT count(*)::INTEGER FROM public.subject_training_answers a
      WHERE a.session_id = p_session_id AND a.is_correct),
    finished_at = CASE
      WHEN (SELECT count(*) FROM public.subject_training_answers a
            WHERE a.session_id = p_session_id)
           >= coalesce(cardinality(s.question_ids), 0)
      THEN s.finished_at ELSE NULL END
  WHERE s.id = p_session_id;
END $$;
REVOKE ALL ON FUNCTION public.reset_quiz_more_session(UUID, UUID[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.reset_quiz_more_session(UUID, UUID[]) TO authenticated;

NOTIFY pgrst, 'reload schema';
