-- Correcao do OK final (homologacao): erro
--   column reference "d.file_id" is ambiguous
-- ao aprovar em lote (ex.: 46 questoes). A variavel de loop "d"
-- colidia com o alias "d" da subquery final que fecha o arquivo.
-- Aqui a variavel vira dr_row e os alias da subquery viram sel/dq.
-- So recria final_approve_exam_drafts, sem mudar regra nenhuma:
-- publica no quiz da comunidade, substitui versao menos completa,
-- duplicada nao pontua, ponto por questao aprovada.
-- Aplicar SO na homologacao (ref gshegbecgsalstsebqjq), depois da 21.

-- PASSO 2 (OK final): publica os rascunhos conferidos no quiz-coleção
-- público da matéria (cria o quiz se ainda não existir), substitui
-- versão menos completa mantendo histórico, duplicada não pontua e
-- quem mandou ganha ponto por questão nova aprovada.
CREATE OR REPLACE FUNCTION public.final_approve_exam_drafts(p_ids UUID[])
RETURNS TABLE(processed INTEGER, approved INTEGER, replaced INTEGER,
  duplicates INTEGER, points INTEGER, skipped INTEGER)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  dr_row RECORD; v_quiz UUID; v_question UUID; v_pts INTEGER; v_match RECORD;
  n_done INTEGER := 0; n_approved INTEGER := 0; n_replaced INTEGER := 0;
  n_duplicates INTEGER := 0; n_points INTEGER := 0; n_skipped INTEGER := 0;
BEGIN
  IF NOT public.is_app_admin() THEN RAISE EXCEPTION 'acesso restrito ao admin/editor'; END IF;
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
    IF dr_row.status <> 'aguardando_conferencia'
       OR dr_row.workflow_stage <> 'aguardando_conferencia'
       OR char_length(trim(dr_row.statement)) < 10
       OR coalesce(cardinality(dr_row.options),0) < 2
       OR dr_row.correct_index >= cardinality(dr_row.options) THEN
      n_skipped := n_skipped + 1; CONTINUE;
    END IF;
    SELECT * INTO v_match FROM public.find_question_upgrade_match(
      dr_row.statement, dr_row.options, NULL);
    IF v_match.question_id IS NOT NULL AND dr_row.replace_matched THEN
      IF dr_row.completeness_score <= v_match.completeness_score THEN
        UPDATE public.exam_file_draft_questions SET status='duplicada',
          matched_question_id=v_match.question_id,
          match_similarity=v_match.similarity,
          reviewed_by=auth.uid(), reviewed_at=now(), updated_at=now()
        WHERE id = dr_row.id;
        n_duplicates := n_duplicates + 1; n_done := n_done + 1; CONTINUE;
      END IF;
      PERFORM public.snapshot_question_version(v_match.question_id, 'versao_anterior', dr_row.file_id);
      UPDATE public.questions SET
        statement=trim(dr_row.statement), options=dr_row.options,
        correct_index=dr_row.correct_index, explanation=dr_row.explanation,
        subject=dr_row.subject,
        topic=CASE WHEN trim(dr_row.topic)<>'' THEN dr_row.topic ELSE topic END,
        institution=CASE WHEN trim(dr_row.institution)<>'' THEN dr_row.institution ELSE institution END,
        exam_year=coalesce(dr_row.exam_year, exam_year), difficulty=dr_row.difficulty,
        source_type='aluno',
        source_detail='Versao mais completa enviada pelo aluno pelo Mandar questao, transcrita pela IA e conferida',
        answer_status='conferida', review_status='aprovada', duplicate_of=NULL,
        ai_completed_fields=dr_row.ai_completed_fields, missing_fields=dr_row.missing_fields,
        completeness_notes=dr_row.completeness_notes,
        question_version=question_version+1,
        reviewed_by=auth.uid(), reviewed_at=now()
      WHERE id = v_match.question_id;
      PERFORM public.snapshot_question_version(v_match.question_id, 'substituicao_mais_completa', dr_row.file_id);
      UPDATE public.exam_file_draft_questions SET status='aprovada',
        approved_question_id=v_match.question_id,
        replaced_question_id=v_match.question_id,
        matched_question_id=v_match.question_id, match_similarity=v_match.similarity,
        reviewed_by=auth.uid(), reviewed_at=now(), updated_at=now()
      WHERE id = dr_row.id;
      UPDATE public.exam_submission_files SET status='aprovada',
        approved_question_id=coalesce(approved_question_id, v_match.question_id),
        reviewed_by=auth.uid(), reviewed_at=now()
      WHERE id = dr_row.file_id;
      v_pts := public.award_exam_draft_points(dr_row.id);
      n_points := n_points + v_pts; n_approved := n_approved + 1;
      n_replaced := n_replaced + 1; n_done := n_done + 1; CONTINUE;
    END IF;
    IF v_match.question_id IS NOT NULL AND v_match.similarity >= 1 THEN
      UPDATE public.exam_file_draft_questions SET status='duplicada',
        matched_question_id=v_match.question_id, match_similarity=v_match.similarity,
        reviewed_by=auth.uid(), reviewed_at=now(), updated_at=now()
      WHERE id = dr_row.id;
      n_duplicates := n_duplicates + 1; n_done := n_done + 1; CONTINUE;
    END IF;
    SELECT z.id INTO v_quiz FROM public.quizzes z
    WHERE z.user_id = auth.uid() AND z.visibility = 'public'
      AND public.question_bank_normalize(z.title) =
          public.question_bank_normalize('Banco enviado pelos alunos · ' || dr_row.subject)
      AND public.question_bank_normalize(coalesce(z.faculty,'')) =
          public.question_bank_normalize(dr_row.institution)
    ORDER BY z.created_at ASC LIMIT 1;
    IF v_quiz IS NULL THEN
      INSERT INTO public.quizzes(user_id, title, course, faculty, visibility)
      VALUES (auth.uid(), 'Banco enviado pelos alunos · ' || dr_row.subject,
              dr_row.subject, dr_row.institution, 'public')
      RETURNING id INTO v_quiz;
    END IF;
    INSERT INTO public.questions(
      quiz_id, statement, options, correct_index, explanation,
      subject, topic, product_lines, education_level, institution,
      exam_year, difficulty, source_type, source_detail,
      answer_status, review_status, reviewed_by, reviewed_at,
      ai_completed_fields, missing_fields, completeness_notes)
    VALUES (v_quiz, trim(dr_row.statement), dr_row.options, dr_row.correct_index,
      dr_row.explanation, dr_row.subject, dr_row.topic, ARRAY['faculdade'], 'faculdade',
      dr_row.institution, dr_row.exam_year, dr_row.difficulty, 'aluno',
      'Enviada pelo aluno pelo Mandar questao, transcrita pela IA do Criar com IA e conferida no OK final',
      'conferida', 'aprovada', auth.uid(), now(),
      dr_row.ai_completed_fields, dr_row.missing_fields, dr_row.completeness_notes)
    RETURNING id INTO v_question;
    PERFORM public.snapshot_question_version(v_question, 'criada', dr_row.file_id);
    UPDATE public.exam_file_draft_questions SET status='aprovada',
      approved_question_id=v_question, reviewed_by=auth.uid(),
      reviewed_at=now(), updated_at=now()
    WHERE id = dr_row.id;
    UPDATE public.exam_submission_files SET status='aprovada',
      approved_question_id=coalesce(approved_question_id, v_question),
      reviewed_by=auth.uid(), reviewed_at=now()
    WHERE id = dr_row.file_id;
    v_pts := public.award_exam_draft_points(dr_row.id);
    n_points := n_points + v_pts; n_approved := n_approved + 1; n_done := n_done + 1;
  END LOOP;
  -- Arquivo fecha quando não sobra rascunho aguardando conferência.
  UPDATE public.exam_submission_files f SET workflow_stage='concluida'
  WHERE f.id IN (SELECT DISTINCT sel.file_id FROM public.exam_file_draft_questions sel
                 WHERE sel.id = ANY(coalesce(p_ids, ARRAY[]::UUID[])))
    AND NOT EXISTS (SELECT 1 FROM public.exam_file_draft_questions dq
                    WHERE dq.file_id = f.id AND dq.status='aguardando_conferencia')
    AND f.ai_next_question_start > greatest(f.ai_questions_found, 0);
  RETURN QUERY SELECT n_done, n_approved, n_replaced, n_duplicates, n_points, n_skipped;
END $$;
REVOKE ALL ON FUNCTION public.final_approve_exam_drafts(UUID[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.final_approve_exam_drafts(UUID[]) TO authenticated;

NOTIFY pgrst, 'reload schema';
