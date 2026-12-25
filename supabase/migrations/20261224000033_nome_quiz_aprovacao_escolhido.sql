-- Nome do quiz das questoes aprovadas e escolha do Juliano
-- (homologacao): na aprovacao (OK final) ele escreve o nome que o
-- aluno ve (ex.: "Prova de Nutricao Humana", simulado, revisao).
-- Nome que ja existe junta as questoes naquele quiz; nome novo cria
-- outro quiz; quiz antigo "Banco enviado pelos alunos - ..." e
-- renomeado para o nome escolhido. Existentes com nome automatico
-- ja saem renomeados para "Prova de <materia>" e podem ser
-- renomeados de novo na fila de aprovacao (student_bank_quizzes /
-- rename_student_bank_quiz). A marca from_student_submissions mantem
-- abrir com 25 sorteadas e Gerar mais 25 mesmo com nome trocado.
-- Aplicar SO na homologacao (ref gshegbecgsalstsebqjq), depois da 32.
-- Producao nao.

ALTER TABLE public.quizzes
  ADD COLUMN IF NOT EXISTS from_student_submissions BOOLEAN NOT NULL DEFAULT FALSE;

UPDATE public.quizzes SET from_student_submissions = TRUE
WHERE public.question_bank_normalize(title) LIKE 'banco enviado pelos alunos%';

UPDATE public.quizzes z SET from_student_submissions = TRUE
WHERE EXISTS (
  SELECT 1 FROM public.questions q
  WHERE q.quiz_id = z.id AND q.review_status = 'aprovada'
    AND q.answer_status = 'conferida' AND q.duplicate_of IS NULL
  HAVING count(*) > 25
     AND count(*) FILTER (WHERE q.source_type = 'aluno') * 2 >= count(*));

-- Existentes: sai o nome automatico, entra "Prova de <materia>".
-- Depois o Juliano renomeia para o que quiser na fila de aprovacao.
UPDATE public.quizzes SET title = 'Prova de ' || coalesce(
  nullif(btrim(course), ''),
  nullif(btrim(regexp_replace(title, '^banco enviado pelos alunos\s*[·-]\s*', '', 'i')), ''),
  'questões')
WHERE public.question_bank_normalize(title) LIKE 'banco enviado pelos alunos%';

CREATE OR REPLACE FUNCTION public.student_bank_quizzes()
RETURNS TABLE(id UUID, title TEXT, course TEXT, faculty TEXT,
  question_count BIGINT, created_at TIMESTAMPTZ)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT public.is_app_admin() THEN RAISE EXCEPTION 'acesso restrito ao admin/editor'; END IF;
  RETURN QUERY
  SELECT z.id, z.title, z.course, z.faculty,
    (SELECT count(*) FROM public.questions q WHERE q.quiz_id = z.id),
    z.created_at
  FROM public.quizzes z
  WHERE z.visibility = 'public'
    AND (z.from_student_submissions
         OR public.question_bank_normalize(z.title) LIKE 'banco enviado pelos alunos%')
  ORDER BY z.created_at ASC;
END $$;
REVOKE ALL ON FUNCTION public.student_bank_quizzes() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.student_bank_quizzes() TO authenticated;

CREATE OR REPLACE FUNCTION public.rename_student_bank_quiz(
  p_quiz_id UUID, p_title TEXT)
RETURNS BOOLEAN LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_title TEXT := btrim(coalesce(p_title, ''));
BEGIN
  IF NOT public.is_app_admin() THEN RAISE EXCEPTION 'acesso restrito ao admin/editor'; END IF;
  IF char_length(v_title) < 3 OR char_length(v_title) > 120 THEN
    RAISE EXCEPTION 'nome do quiz precisa de 3 a 120 letras';
  END IF;
  UPDATE public.quizzes SET title = v_title, from_student_submissions = TRUE
  WHERE id = p_quiz_id AND visibility = 'public'
    AND (from_student_submissions
         OR public.question_bank_normalize(title) LIKE 'banco enviado pelos alunos%');
  RETURN FOUND;
END $$;
REVOKE ALL ON FUNCTION public.rename_student_bank_quiz(UUID, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rename_student_bank_quiz(UUID, TEXT) TO authenticated;

DROP FUNCTION IF EXISTS public.final_approve_exam_drafts(UUID[]);
CREATE FUNCTION public.final_approve_exam_drafts(p_ids UUID[], p_quiz_title TEXT DEFAULT NULL)
RETURNS TABLE(processed INTEGER, approved INTEGER, replaced INTEGER,
  duplicates INTEGER, points INTEGER, skipped INTEGER)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  dr_row RECORD; v_quiz UUID; v_question UUID; v_pts INTEGER; v_match RECORD;
  v_draft_id UUID; v_file_id UUID; v_status TEXT; v_stage TEXT;
  v_statement TEXT; v_options TEXT[]; v_correct_index INTEGER;
  v_explanation TEXT; v_subject TEXT; v_topic TEXT; v_institution TEXT;
  v_exam_year INTEGER; v_difficulty TEXT; v_ai_fields TEXT[];
  v_missing_fields TEXT[]; v_notes TEXT; v_score INTEGER; v_replace BOOLEAN;
  v_match_id UUID; v_match_similarity NUMERIC; v_match_score INTEGER;
  v_title TEXT := btrim(coalesce(p_quiz_title, ''));
  n_done INTEGER := 0; n_approved INTEGER := 0; n_replaced INTEGER := 0;
  n_duplicates INTEGER := 0; n_points INTEGER := 0; n_skipped INTEGER := 0;
BEGIN
  IF NOT public.is_app_admin() THEN RAISE EXCEPTION 'acesso restrito ao admin/editor'; END IF;
  IF char_length(v_title) < 3 OR char_length(v_title) > 120 THEN
    RAISE EXCEPTION 'escolhe o nome do quiz na aprovacao (ex.: Prova de materia)';
  END IF;
  FOR dr_row IN
    SELECT dr.*, f.user_id, f.workflow_stage, s.subject, s.institution,
           s.course, s.exam_year
    FROM public.exam_file_draft_questions dr
    JOIN public.exam_submission_files f ON f.id = dr.file_id
    JOIN public.exam_submissions s ON s.id = f.submission_id
    WHERE dr.id = ANY(coalesce(p_ids, ARRAY[]::UUID[]))
    ORDER BY dr.file_id, dr.position
    FOR UPDATE OF dr
  LOOP
    v_draft_id := dr_row.id; v_file_id := dr_row.file_id;
    v_status := dr_row.status; v_stage := dr_row.workflow_stage;
    v_statement := dr_row.statement; v_options := dr_row.options;
    v_correct_index := dr_row.correct_index; v_explanation := dr_row.explanation;
    v_subject := dr_row.subject; v_topic := dr_row.topic;
    v_institution := dr_row.institution; v_exam_year := dr_row.exam_year;
    v_difficulty := dr_row.difficulty; v_ai_fields := dr_row.ai_completed_fields;
    v_missing_fields := dr_row.missing_fields; v_notes := dr_row.completeness_notes;
    v_score := dr_row.completeness_score; v_replace := dr_row.replace_matched;
    IF v_status <> 'aguardando_conferencia'
       OR v_stage <> 'aguardando_conferencia'
       OR char_length(trim(v_statement)) < 10
       OR coalesce(cardinality(v_options),0) < 2
       OR v_correct_index >= cardinality(v_options) THEN
      n_skipped := n_skipped + 1; CONTINUE;
    END IF;
    v_quiz := NULL;
    SELECT * INTO v_match FROM public.find_question_upgrade_match(
      v_statement, v_options, NULL);
    v_match_id := v_match.question_id;
    v_match_similarity := v_match.similarity;
    v_match_score := v_match.completeness_score;
    IF v_match_id IS NOT NULL AND v_replace THEN
      IF v_score <= v_match_score THEN
        UPDATE public.exam_file_draft_questions AS dq_upd SET status='duplicada',
          matched_question_id=v_match_id,
          match_similarity=v_match_similarity,
          reviewed_by=auth.uid(), reviewed_at=now(), updated_at=now()
        WHERE dq_upd.id = v_draft_id;
        n_duplicates := n_duplicates + 1; n_done := n_done + 1; CONTINUE;
      END IF;
      PERFORM public.snapshot_question_version(v_match_id, 'versao_anterior', v_file_id);
      UPDATE public.questions SET
        statement=trim(v_statement), options=v_options,
        correct_index=v_correct_index, explanation=v_explanation,
        subject=v_subject,
        topic=CASE WHEN trim(v_topic)<>'' THEN v_topic ELSE topic END,
        institution=CASE WHEN trim(v_institution)<>'' THEN v_institution ELSE institution END,
        exam_year=coalesce(v_exam_year, exam_year), difficulty=v_difficulty,
        source_type='aluno',
        source_detail='Versao mais completa enviada pelo aluno pelo Mandar questao, transcrita pela IA e conferida',
        answer_status='conferida', review_status='aprovada', duplicate_of=NULL,
        ai_completed_fields=v_ai_fields, missing_fields=v_missing_fields,
        completeness_notes=v_notes,
        question_version=question_version+1,
        reviewed_by=auth.uid(), reviewed_at=now()
      WHERE id = v_match_id;
      PERFORM public.snapshot_question_version(v_match_id, 'substituicao_mais_completa', v_file_id);
      UPDATE public.exam_file_draft_questions AS dq_upd SET status='aprovada',
        approved_question_id=v_match_id,
        replaced_question_id=v_match_id,
        matched_question_id=v_match_id, match_similarity=v_match_similarity,
        reviewed_by=auth.uid(), reviewed_at=now(), updated_at=now()
      WHERE dq_upd.id = v_draft_id;
      UPDATE public.exam_submission_files AS ef_upd SET status='aprovada',
        approved_question_id=coalesce(approved_question_id, v_match_id),
        reviewed_by=auth.uid(), reviewed_at=now()
      WHERE ef_upd.id = v_file_id;
      v_pts := public.award_exam_draft_points(v_draft_id);
      n_points := n_points + v_pts; n_approved := n_approved + 1;
      n_replaced := n_replaced + 1; n_done := n_done + 1; CONTINUE;
    END IF;
    IF v_match_id IS NOT NULL AND v_match_similarity >= 1 THEN
      UPDATE public.exam_file_draft_questions AS dq_upd SET status='duplicada',
        matched_question_id=v_match_id, match_similarity=v_match_similarity,
        reviewed_by=auth.uid(), reviewed_at=now(), updated_at=now()
      WHERE dq_upd.id = v_draft_id;
      n_duplicates := n_duplicates + 1; n_done := n_done + 1; CONTINUE;
    END IF;
    -- Nome escolhido pelo Juliano na aprovacao: nome que ja existe
    -- junta neste quiz; quiz antigo com nome automatico e renomeado
    -- para o nome escolhido; nome novo cria outro quiz (outra prova).
    SELECT z.id INTO v_quiz FROM public.quizzes z
    WHERE z.visibility = 'public'
      AND (z.from_student_submissions
           OR public.question_bank_normalize(z.title) LIKE 'banco enviado pelos alunos%')
      AND public.question_bank_normalize(z.title) =
          public.question_bank_normalize(v_title)
      AND public.question_bank_normalize(coalesce(z.faculty,'')) =
          public.question_bank_normalize(v_institution)
    ORDER BY z.created_at ASC LIMIT 1;
    IF v_quiz IS NULL THEN
      SELECT z.id INTO v_quiz FROM public.quizzes z
      WHERE z.visibility = 'public'
        AND public.question_bank_normalize(z.title) LIKE 'banco enviado pelos alunos%'
        AND public.question_bank_normalize(coalesce(z.course,'')) =
            public.question_bank_normalize(v_subject)
        AND public.question_bank_normalize(coalesce(z.faculty,'')) =
            public.question_bank_normalize(v_institution)
      ORDER BY z.created_at ASC LIMIT 1;
      IF v_quiz IS NOT NULL THEN
        UPDATE public.quizzes SET title = v_title,
          from_student_submissions = TRUE WHERE id = v_quiz;
      END IF;
    END IF;
    IF v_quiz IS NULL THEN
      INSERT INTO public.quizzes(user_id, title, course, faculty, visibility,
        from_student_submissions)
      VALUES (auth.uid(), v_title, v_subject, v_institution, 'public', TRUE)
      RETURNING id INTO v_quiz;
    END IF;
    INSERT INTO public.questions(
      quiz_id, statement, options, correct_index, explanation,
      subject, topic, product_lines, education_level, institution,
      exam_year, difficulty, source_type, source_detail,
      answer_status, review_status, reviewed_by, reviewed_at,
      ai_completed_fields, missing_fields, completeness_notes)
    VALUES (v_quiz, trim(v_statement), v_options, v_correct_index,
      v_explanation, v_subject, v_topic, ARRAY['faculdade'], 'faculdade',
      v_institution, v_exam_year, v_difficulty, 'aluno',
      'Enviada pelo aluno pelo Mandar questao, transcrita pela IA do Criar com IA e conferida no OK final',
      'conferida', 'aprovada', auth.uid(), now(),
      v_ai_fields, v_missing_fields, v_notes)
    RETURNING id INTO v_question;
    PERFORM public.snapshot_question_version(v_question, 'criada', v_file_id);
    UPDATE public.exam_file_draft_questions AS dq_upd SET status='aprovada',
      approved_question_id=v_question, reviewed_by=auth.uid(),
      reviewed_at=now(), updated_at=now()
    WHERE dq_upd.id = v_draft_id;
    UPDATE public.exam_submission_files AS ef_upd SET status='aprovada',
      approved_question_id=coalesce(approved_question_id, v_question),
      reviewed_by=auth.uid(), reviewed_at=now()
    WHERE ef_upd.id = v_file_id;
    v_pts := public.award_exam_draft_points(v_draft_id);
    n_points := n_points + v_pts; n_approved := n_approved + 1; n_done := n_done + 1;
  END LOOP;
  -- Arquivo fecha quando não sobra rascunho aguardando conferência.
  UPDATE public.exam_submission_files ef_close SET workflow_stage='concluida'
  WHERE ef_close.id IN (SELECT DISTINCT sel.file_id FROM public.exam_file_draft_questions sel
                 WHERE sel.id = ANY(coalesce(p_ids, ARRAY[]::UUID[])))
    AND NOT EXISTS (SELECT 1 FROM public.exam_file_draft_questions dq
                    WHERE dq.file_id = ef_close.id AND dq.status='aguardando_conferencia')
    AND ef_close.ai_next_question_start > greatest(ef_close.ai_questions_found, 0);
  RETURN QUERY SELECT n_done, n_approved, n_replaced, n_duplicates, n_points, n_skipped;
END $$;
REVOKE ALL ON FUNCTION public.final_approve_exam_drafts(UUID[], TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.final_approve_exam_drafts(UUID[], TEXT) TO authenticated;


DROP FUNCTION IF EXISTS public.bulk_review_exam_files(UUID[],TEXT,TEXT);
CREATE FUNCTION public.bulk_review_exam_files(
  p_ids UUID[], p_action TEXT, p_notes TEXT DEFAULT NULL)
RETURNS TABLE(processed INTEGER, approved INTEGER, replaced INTEGER,
  duplicates INTEGER, points INTEGER, skipped INTEGER)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  f RECORD; v_quiz UUID; v_question UUID; v_pts INTEGER;
  v_match RECORD; v_score INTEGER;
  n_done INTEGER := 0; n_approved INTEGER := 0; n_replaced INTEGER := 0;
  n_duplicates INTEGER := 0; n_points INTEGER := 0; n_skipped INTEGER := 0;
BEGIN
  IF NOT public.is_app_admin() THEN RAISE EXCEPTION 'acesso restrito ao admin/editor'; END IF;
  IF p_action NOT IN ('aprovar','rejeitar','duplicada','reabrir') THEN
    RAISE EXCEPTION 'acao invalida';
  END IF;
  FOR f IN
    SELECT ef.*, s.subject, s.institution, s.course, s.exam_year
    FROM public.exam_submission_files ef
    JOIN public.exam_submissions s ON s.id = ef.submission_id
    WHERE ef.id = ANY(coalesce(p_ids, ARRAY[]::UUID[]))
    ORDER BY ef.created_at ASC
    FOR UPDATE OF ef
  LOOP
    IF p_action = 'aprovar' THEN
      IF f.status <> 'pendente'
         OR char_length(trim(f.statement)) < 10
         OR coalesce(cardinality(f.options),0) < 2
         OR f.correct_index >= cardinality(f.options) THEN
        n_skipped := n_skipped + 1;
        CONTINUE;
      END IF;
      v_score := public.question_completeness_score(
        f.statement, f.options, f.correct_index, f.explanation);
      SELECT * INTO v_match FROM public.find_question_upgrade_match(
        f.statement, f.options, NULL);
      -- Mesma questão e admin confirmou substituir na fila.
      IF v_match.question_id IS NOT NULL AND f.replace_matched THEN
        IF v_score <= v_match.completeness_score THEN
          UPDATE public.exam_submission_files SET status='duplicada',
            duplicate_of_question = v_match.question_id,
            matched_question_id = v_match.question_id,
            match_similarity = v_match.similarity,
            completeness_score = v_score,
            duplicate_reason = 'ja existe versao igual ou mais completa no banco ('
              || v_match.completeness_score || ' x ' || v_score || ')',
            reviewed_by=auth.uid(), reviewed_at=now(),
            review_notes=coalesce(nullif(trim(p_notes),''), review_notes)
          WHERE id = f.id;
          n_duplicates := n_duplicates + 1;
          n_done := n_done + 1;
          CONTINUE;
        END IF;
        PERFORM public.snapshot_question_version(
          v_match.question_id, 'versao_anterior', f.id);
        UPDATE public.questions SET
          statement = trim(f.statement), options = f.options,
          correct_index = f.correct_index, explanation = f.explanation,
          subject = f.subject,
          topic = CASE WHEN trim(f.topic) <> '' THEN f.topic ELSE topic END,
          institution = CASE WHEN trim(f.institution) <> ''
                             THEN f.institution ELSE institution END,
          exam_year = coalesce(f.exam_year, exam_year),
          difficulty = f.difficulty, source_type = 'aluno',
          source_detail = 'Versao mais completa enviada pelo aluno pelo Mandar prova',
          answer_status = 'conferida', review_status = 'aprovada',
          duplicate_of = NULL,
          original_completeness_score = f.original_completeness_score,
          ai_completed_fields = f.ai_completed_fields,
          missing_fields = f.missing_fields,
          completeness_notes = f.completeness_notes,
          question_version = question_version + 1,
          reviewed_by = auth.uid(), reviewed_at = now()
        WHERE id = v_match.question_id;
        PERFORM public.snapshot_question_version(
          v_match.question_id, 'substituicao_mais_completa', f.id);
        INSERT INTO public.question_review_log(question_id, actor_id, action, details)
        VALUES (v_match.question_id, auth.uid(), 'substituicao_mais_completa',
          jsonb_build_object('exam_file_id', f.id,
            'score_anterior', v_match.completeness_score,
            'score_novo', v_score,
            'ai_completed_fields', f.ai_completed_fields));
        UPDATE public.exam_submission_files SET status='aprovada',
          approved_question_id=v_match.question_id,
          replaced_question_id=v_match.question_id,
          matched_question_id=v_match.question_id,
          match_similarity=v_match.similarity,
          completeness_score=v_score,
          reviewed_by=auth.uid(), reviewed_at=now(),
          review_notes=coalesce(nullif(trim(p_notes),''), review_notes)
        WHERE id = f.id;
        v_pts := public.award_exam_submission_points(f.id);
        n_points := n_points + v_pts;
        n_approved := n_approved + 1;
        n_replaced := n_replaced + 1;
        n_done := n_done + 1;
        CONTINUE;
      END IF;
      -- Hash exato já no banco sem substituir: duplicada, sem ponto.
      IF v_match.question_id IS NOT NULL AND v_match.similarity >= 1 THEN
        UPDATE public.exam_submission_files SET status='duplicada',
          duplicate_of_question = v_match.question_id,
          matched_question_id = v_match.question_id,
          match_similarity = v_match.similarity,
          completeness_score = v_score,
          duplicate_reason = 'questao ja esta no banco',
          reviewed_by=auth.uid(), reviewed_at=now()
        WHERE id = f.id;
        n_duplicates := n_duplicates + 1;
        n_done := n_done + 1;
        CONTINUE;
      END IF;
      SELECT z.id INTO v_quiz FROM public.quizzes z
      WHERE z.visibility = 'public'
        AND (z.from_student_submissions
             OR public.question_bank_normalize(z.title) LIKE 'banco enviado pelos alunos%')
        AND public.question_bank_normalize(coalesce(z.course,'')) =
            public.question_bank_normalize(f.subject)
        AND public.question_bank_normalize(coalesce(z.faculty,'')) =
            public.question_bank_normalize(f.institution)
      ORDER BY z.created_at ASC LIMIT 1;
      IF v_quiz IS NULL THEN
        INSERT INTO public.quizzes(user_id, title, course, faculty, visibility,
          from_student_submissions)
        VALUES (auth.uid(), 'Prova de ' || f.subject,
                f.subject, f.institution, 'public', TRUE)
        RETURNING id INTO v_quiz;
      END IF;
      INSERT INTO public.questions(
        quiz_id, statement, options, correct_index, explanation,
        subject, topic, product_lines, education_level, institution,
        exam_year, difficulty, source_type, source_detail,
        answer_status, review_status, reviewed_by, reviewed_at,
        original_completeness_score, ai_completed_fields, missing_fields,
        completeness_notes)
      VALUES (v_quiz, trim(f.statement), f.options, f.correct_index,
        f.explanation, f.subject, f.topic, ARRAY['faculdade'], 'faculdade',
        f.institution, f.exam_year, f.difficulty, 'aluno',
        CASE WHEN f.ai_completed
          THEN 'Enviada pelo aluno pelo Mandar prova, completada pela IA e conferida'
          ELSE 'Enviada pelo aluno pelo Mandar prova' END,
        'conferida', 'aprovada', auth.uid(), now(),
        f.original_completeness_score, f.ai_completed_fields,
        f.missing_fields, f.completeness_notes)
      RETURNING id INTO v_question;
      PERFORM public.snapshot_question_version(v_question, 'criada', f.id);
      UPDATE public.exam_submission_files SET status='aprovada',
        approved_question_id=v_question, completeness_score=v_score,
        reviewed_by=auth.uid(), reviewed_at=now(),
        review_notes=coalesce(nullif(trim(p_notes),''), review_notes)
      WHERE id = f.id;
      v_pts := public.award_exam_submission_points(f.id);
      n_points := n_points + v_pts;
      n_approved := n_approved + 1;
    ELSIF p_action = 'reabrir' THEN
      UPDATE public.exam_submission_files SET status='pendente',
        reviewed_by=auth.uid(), reviewed_at=now()
      WHERE id = f.id AND status IN ('rejeitada','duplicada');
      IF NOT FOUND THEN n_skipped := n_skipped + 1; CONTINUE; END IF;
    ELSE
      UPDATE public.exam_submission_files SET
        status = CASE p_action WHEN 'rejeitar' THEN 'rejeitada' ELSE 'duplicada' END,
        duplicate_reason = CASE WHEN p_action='duplicada'
          THEN coalesce(nullif(trim(p_notes),''), 'marcada duplicada na revisao')
          ELSE duplicate_reason END,
        reviewed_by=auth.uid(), reviewed_at=now(),
        review_notes=coalesce(nullif(trim(p_notes),''), review_notes)
      WHERE id = f.id AND status = 'pendente';
      IF NOT FOUND THEN n_skipped := n_skipped + 1; CONTINUE; END IF;
    END IF;
    n_done := n_done + 1;
  END LOOP;
  RETURN QUERY SELECT n_done, n_approved, n_replaced, n_duplicates,
    n_points, n_skipped;
END $$;
REVOKE ALL ON FUNCTION public.bulk_review_exam_files(UUID[],TEXT,TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.bulk_review_exam_files(UUID[],TEXT,TEXT) TO authenticated;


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
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'login necessario'; END IF;

  SELECT z.title, z.course, coalesce(z.from_student_submissions, FALSE)
    INTO v_title, v_course, v_from_students
  FROM public.quizzes z WHERE z.id = p_quiz_id;
  IF NOT FOUND THEN
    RETURN QUERY SELECT FALSE, NULL::UUID, NULL::TEXT, 0::BIGINT,
      ARRAY[]::UUID[];
    RETURN;
  END IF;
  v_title_key := public.question_bank_normalize(coalesce(v_title, ''));
  v_course_key := public.question_bank_normalize(coalesce(v_course, ''));

  -- Quiz-colecao do banco: titulo criado pelo OK final, ou quiz com
  -- mais de 25 questoes aprovadas majoritariamente enviadas por aluno.
  v_is_bank := v_from_students
    OR v_title_key LIKE 'banco enviado pelos alunos%'
    OR EXISTS (
      SELECT 1 FROM public.questions q
      WHERE q.quiz_id = p_quiz_id
        AND q.review_status = 'aprovada'
        AND q.answer_status = 'conferida'
        AND q.duplicate_of IS NULL
      HAVING count(*) > 25
         AND count(*) FILTER (WHERE q.source_type = 'aluno') * 2 >= count(*)
    );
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


SELECT title, course, faculty, from_student_submissions
FROM public.quizzes
WHERE from_student_submissions
ORDER BY created_at ASC;

NOTIFY pgrst, 'reload schema';
