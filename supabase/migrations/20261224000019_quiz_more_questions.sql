-- "Gerar mais 25 questões novas" dentro do resultado do quiz.
-- Sem aba Treinar separada: melhora o quiz que já existe.
-- Resolve a matéria a partir do próprio quiz (matéria aprovada mais
-- frequente nas questões dele; senão o course do quiz casando com o
-- banco) e sorteia do banco sem repetir o histórico do aluno.
-- Zerou a matéria, volta para as mais antigas, misturadas
-- (regra já vive em start_subject_training, migration 17).
-- Só HOMOLOGAÇÃO nesta etapa. Sem IA.

CREATE OR REPLACE FUNCTION public.start_quiz_more_questions(
  p_quiz_id UUID, p_count INTEGER DEFAULT 25)
RETURNS TABLE(session_id UUID, subject TEXT, requested_count INTEGER,
  total INTEGER, new_count INTEGER, repeated_count INTEGER,
  remaining_new BIGINT, questions JSONB)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_subject TEXT;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'login necessario'; END IF;
  IF coalesce(p_count, 25) <> 25 THEN
    RAISE EXCEPTION 'gerar mais 25 questoes novas';
  END IF;
  IF NOT public.duel_user_is_premium(auth.uid()) THEN
    RAISE EXCEPTION 'premium necessario para gerar mais questoes';
  END IF;

  -- 1) Matéria aprovada mais frequente entre as questões deste quiz.
  SELECT p.subject INTO v_subject
  FROM public.training_question_pool(auth.uid()) p
  JOIN public.questions q ON q.id = p.id
  WHERE q.quiz_id = p_quiz_id
  GROUP BY p.subject, p.subject_key
  ORDER BY count(*) DESC
  LIMIT 1;

  -- 2) Senão, o course do quiz casando com matéria aprovada do banco.
  IF v_subject IS NULL THEN
    SELECT p.subject INTO v_subject
    FROM public.quizzes z
    JOIN public.training_question_pool(auth.uid()) p
      ON p.subject_key = public.question_bank_normalize(coalesce(z.course, ''))
    WHERE z.id = p_quiz_id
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
