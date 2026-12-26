-- Correções HOMOLOG (26/12/2026): instituições sem duplicar por
-- grafia e meta/sequência de estudos contando questão distinta,
-- incluindo quiz_answers. Aplicar SÓ no Supabase de homologação.
-- Produção não.

-- Rótulo limpo: espaços colapsados e pontas aparadas, sem mudar a grafia.
CREATE OR REPLACE FUNCTION public.clean_label(p_text TEXT)
RETURNS TEXT LANGUAGE sql IMMUTABLE AS $$
  SELECT trim(regexp_replace(coalesce(p_text,''), '\s+', ' ', 'g'))
$$;

-- Backfill leve: só espaço sobrando em instituição/matéria/tópico/banca.
-- Não troca caixa nem acento de ninguém; o dedup é por chave normalizada.
UPDATE public.questions SET
  institution = public.clean_label(institution),
  subject = public.clean_label(subject),
  topic = public.clean_label(topic),
  exam_board = public.clean_label(exam_board)
WHERE institution <> public.clean_label(institution)
   OR subject <> public.clean_label(subject)
   OR topic <> public.clean_label(topic)
   OR exam_board <> public.clean_label(exam_board);

-- Questão nova/editada já nasce com instituição limpa (inclusive a
-- herdada do faculty do quiz). Base: versão de 20261224000018.
CREATE OR REPLACE FUNCTION public.question_bank_before_write()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_course TEXT; v_faculty TEXT; v_title TEXT; v_canonical UUID;
BEGIN
  SELECT coalesce(course,''), coalesce(faculty,''), coalesce(title,'')
    INTO v_course, v_faculty, v_title
  FROM public.quizzes WHERE id = NEW.quiz_id;
  IF coalesce(trim(NEW.subject),'') = '' THEN
    NEW.subject := coalesce(nullif(trim(v_course),''), nullif(trim(v_title),''));
  END IF;
  IF coalesce(trim(NEW.institution),'') = '' THEN NEW.institution := coalesce(v_faculty,''); END IF;
  NEW.institution := public.clean_label(NEW.institution);
  NEW.subject := public.clean_label(NEW.subject);
  NEW.topic := public.clean_label(NEW.topic);
  NEW.exam_board := public.clean_label(NEW.exam_board);
  IF NEW.product_lines IS NULL OR cardinality(NEW.product_lines) = 0 THEN
    NEW.product_lines := ARRAY['faculdade'];
  END IF;
  NEW.normalized_statement := public.question_bank_normalize(NEW.statement);
  NEW.content_hash := public.question_bank_content_hash(NEW.statement, NEW.options);
  NEW.completeness_score := public.question_completeness_score(
    NEW.statement, NEW.options, NEW.correct_index, NEW.explanation);
  NEW.ai_completed := coalesce(cardinality(NEW.ai_completed_fields),0) > 0;
  SELECT q.id INTO v_canonical
  FROM public.questions q
  WHERE q.content_hash = NEW.content_hash AND q.id <> NEW.id
    AND q.duplicate_of IS NULL
  ORDER BY q.created_at ASC, q.id ASC LIMIT 1;
  IF v_canonical IS NOT NULL AND NEW.duplicate_of IS NULL THEN
    NEW.duplicate_of := v_canonical;
    IF NEW.review_status = 'pendente' THEN NEW.review_status := 'duplicada'; END IF;
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS question_bank_before_write_trigger ON public.questions;
CREATE TRIGGER question_bank_before_write_trigger
  BEFORE INSERT OR UPDATE OF statement, options, quiz_id, correct_index,
    explanation, ai_completed_fields, institution, subject, topic, exam_board
  ON public.questions FOR EACH ROW EXECUTE FUNCTION public.question_bank_before_write();

-- Facets sem duplicar grafia: agrupa pela chave normalizada
-- (sem acento/caixa/pontuação), soma os totais e mostra a grafia
-- mais frequente. "UNICESUMAR" + "Unicesumar " viram uma linha só.
CREATE OR REPLACE FUNCTION public.question_bank_facets(p_product TEXT DEFAULT 'faculdade')
RETURNS TABLE(kind TEXT, value TEXT, total BIGINT)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'login necessario'; END IF;
  RETURN QUERY
  SELECT 'subject',
         mode() WITHIN GROUP (ORDER BY public.clean_label(q.subject)),
         count(*)
    FROM public.questions q
   WHERE coalesce(p_product,'faculdade') = ANY(q.product_lines)
     AND public.clean_label(q.subject) <> '' AND q.duplicate_of IS NULL
   GROUP BY public.question_bank_normalize(q.subject)
  UNION ALL
  SELECT 'topic',
         mode() WITHIN GROUP (ORDER BY public.clean_label(q.topic)),
         count(*)
    FROM public.questions q
   WHERE coalesce(p_product,'faculdade') = ANY(q.product_lines)
     AND public.clean_label(q.topic) <> '' AND q.duplicate_of IS NULL
   GROUP BY public.question_bank_normalize(q.topic)
  UNION ALL
  SELECT 'institution',
         mode() WITHIN GROUP (ORDER BY public.clean_label(q.institution)),
         count(*)
    FROM public.questions q
   WHERE coalesce(p_product,'faculdade') = ANY(q.product_lines)
     AND public.clean_label(q.institution) <> '' AND q.duplicate_of IS NULL
   GROUP BY public.question_bank_normalize(q.institution)
  UNION ALL
  SELECT 'exam_board',
         mode() WITHIN GROUP (ORDER BY public.clean_label(q.exam_board)),
         count(*)
    FROM public.questions q
   WHERE coalesce(p_product,'faculdade') = ANY(q.product_lines)
     AND public.clean_label(q.exam_board) <> '' AND q.duplicate_of IS NULL
   GROUP BY public.question_bank_normalize(q.exam_board)
  UNION ALL
  SELECT 'exam_year', q.exam_year::text, count(*) FROM public.questions q
   WHERE coalesce(p_product,'faculdade') = ANY(q.product_lines) AND q.exam_year IS NOT NULL AND q.duplicate_of IS NULL
   GROUP BY q.exam_year
  UNION ALL
  SELECT 'difficulty', q.difficulty, count(*) FROM public.questions q
   WHERE coalesce(p_product,'faculdade') = ANY(q.product_lines) AND q.duplicate_of IS NULL
   GROUP BY q.difficulty
  ORDER BY 1, 3 DESC, 2;
END $$;
REVOKE ALL ON FUNCTION public.question_bank_facets(TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.question_bank_facets(TEXT) TO authenticated;

-- Meta/sequência de estudos: questão DISTINTA por dia, juntando a
-- resposta normal do quiz (quiz_answers, updated_at) com a da
-- tentativa cronometrada/duelo (quiz_attempt_answers). Antes contava
-- linha repetida da mesma questão e ignorava quiz_answers, então
-- responder no quiz normal não movia a meta.
CREATE OR REPLACE FUNCTION public.my_study_streak()
RETURNS TABLE(streak_days INTEGER, answered_today INTEGER, daily_goal INTEGER)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_today DATE := (now() AT TIME ZONE 'America/Sao_Paulo')::DATE;
  v_day DATE;
  v_streak INTEGER := 0;
  v_answered INTEGER := 0;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'login necessario'; END IF;

  WITH activity AS (
    SELECT aa.question_id,
           (aa.answered_at AT TIME ZONE 'America/Sao_Paulo')::DATE AS day
      FROM public.quiz_attempt_answers aa
      JOIN public.quiz_attempts t ON t.id = aa.attempt_id
     WHERE t.user_id = v_uid
    UNION
    SELECT qa.question_id,
           (qa.updated_at AT TIME ZONE 'America/Sao_Paulo')::DATE AS day
      FROM public.quiz_answers qa
     WHERE qa.user_id = v_uid
  ), per_day AS (
    SELECT day, count(DISTINCT question_id)::INTEGER AS total
      FROM activity GROUP BY day
  )
  SELECT coalesce((SELECT total FROM per_day WHERE day = v_today), 0)
    INTO v_answered;

  -- Hoje ainda sem resposta não quebra a sequência de ontem.
  v_day := v_today;
  IF v_answered = 0 THEN v_day := v_day - 1; END IF;
  WHILE EXISTS (
    SELECT 1 FROM (
      SELECT (aa.answered_at AT TIME ZONE 'America/Sao_Paulo')::DATE AS day
        FROM public.quiz_attempt_answers aa
        JOIN public.quiz_attempts t ON t.id = aa.attempt_id
       WHERE t.user_id = v_uid
      UNION
      SELECT (qa.updated_at AT TIME ZONE 'America/Sao_Paulo')::DATE AS day
        FROM public.quiz_answers qa
       WHERE qa.user_id = v_uid
    ) d WHERE d.day = v_day
  ) LOOP
    v_streak := v_streak + 1;
    v_day := v_day - 1;
  END LOOP;

  RETURN QUERY SELECT v_streak, v_answered, 10;
END $$;
REVOKE ALL ON FUNCTION public.my_study_streak() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.my_study_streak() TO authenticated;
