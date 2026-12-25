-- Correcao 2 do OK final (homologacao): erro de coluna ambigua
-- persistiu apos a migration 22. A 22 corrigiu final_approve_exam_drafts,
-- mas o caminho do OK final tambem chama award_exam_draft_points
-- (pontuacao), que ainda tinha a variavel de registro de um caractere
-- com campo dentro de SQL. A fila exam_submission_queue tambem usava
-- esse alias nas contagens de rascunhos.
-- Aqui: award reescrita com variaveis nomeadas e escalares extraidos
-- fora do SQL; final_approve recriada extraindo todos os campos do
-- rascunho para escalares antes de qualquer SQL (nenhum campo de
-- registro dentro de consulta) e updates qualificados com alias;
-- fila com alias dq_cnt. Nenhuma regra muda: publica no quiz da
-- comunidade, substitui versao menos completa, duplicada nao pontua,
-- ponto por questao aprovada respeitando tetos.
-- Aplicar SO na homologacao (ref gshegbecgsalstsebqjq), depois da 22.

CREATE OR REPLACE FUNCTION public.award_exam_draft_points(p_draft UUID)
RETURNS INTEGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  cfg_row public.community_points_settings%ROWTYPE;
  draft_row public.exam_file_draft_questions%ROWTYPE;
  file_row public.exam_submission_files%ROWTYPE;
  v_amount INTEGER; v_draft_id UUID; v_file_id UUID; v_user_id UUID;
  v_balance_cap INTEGER; v_daily_cap INTEGER; v_points_cfg INTEGER;
BEGIN
  SELECT * INTO cfg_row FROM public.community_points_settings AS cfg_tbl WHERE cfg_tbl.id = 1;
  SELECT * INTO draft_row FROM public.exam_file_draft_questions AS dq_tbl WHERE dq_tbl.id = p_draft;
  IF NOT FOUND OR draft_row.status <> 'aprovada' OR draft_row.approved_question_id IS NULL THEN
    RETURN 0;
  END IF;
  v_draft_id := draft_row.id; v_file_id := draft_row.file_id;
  v_balance_cap := cfg_row.balance_cap; v_daily_cap := cfg_row.daily_cap;
  v_points_cfg := cfg_row.exam_submission_points;
  SELECT * INTO file_row FROM public.exam_submission_files AS ef_tbl WHERE ef_tbl.id = v_file_id;
  IF NOT FOUND THEN RETURN 0; END IF;
  v_user_id := file_row.user_id;
  v_amount := least(v_points_cfg,
    v_balance_cap - public.community_points_balance(v_user_id),
    v_daily_cap - public.community_points_daily_earned(v_user_id));
  IF v_amount <= 0 THEN RETURN 0; END IF;
  INSERT INTO public.community_points_ledger(
    user_id, answer_id, exam_file_id, exam_draft_id, kind, points)
  VALUES (v_user_id, NULL, v_file_id, v_draft_id, 'exam_submission', v_amount)
  ON CONFLICT DO NOTHING;
  IF NOT FOUND THEN RETURN 0; END IF;
  UPDATE public.exam_file_draft_questions AS dq_upd
    SET points_awarded = v_amount WHERE dq_upd.id = v_draft_id;
  UPDATE public.exam_submission_files AS ef_upd
    SET points_awarded = ef_upd.points_awarded + v_amount WHERE ef_upd.id = v_file_id;
  RETURN v_amount;
END $$;
REVOKE ALL ON FUNCTION public.award_exam_draft_points(UUID) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.final_approve_exam_drafts(p_ids UUID[])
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
    SELECT z.id INTO v_quiz FROM public.quizzes z
    WHERE z.user_id = auth.uid() AND z.visibility = 'public'
      AND public.question_bank_normalize(z.title) =
          public.question_bank_normalize('Banco enviado pelos alunos · ' || v_subject)
      AND public.question_bank_normalize(coalesce(z.faculty,'')) =
          public.question_bank_normalize(v_institution)
    ORDER BY z.created_at ASC LIMIT 1;
    IF v_quiz IS NULL THEN
      INSERT INTO public.quizzes(user_id, title, course, faculty, visibility)
      VALUES (auth.uid(), 'Banco enviado pelos alunos · ' || v_subject,
              v_subject, v_institution, 'public')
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
REVOKE ALL ON FUNCTION public.final_approve_exam_drafts(UUID[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.final_approve_exam_drafts(UUID[]) TO authenticated;

DROP FUNCTION IF EXISTS public.exam_submission_queue(TEXT,TEXT,INTEGER);
CREATE FUNCTION public.exam_submission_queue(
  p_status TEXT DEFAULT 'pendente', p_search TEXT DEFAULT NULL,
  p_limit INTEGER DEFAULT 50)
RETURNS TABLE(id UUID, submission_id UUID, user_id UUID, student_name TEXT,
  subject TEXT, institution TEXT, course TEXT, exam_year INTEGER,
  storage_path TEXT, file_name TEXT, mime_type TEXT, file_size BIGINT,
  extracted_text TEXT, status TEXT, duplicate_reason TEXT,
  statement TEXT, options TEXT[], correct_index INTEGER, explanation TEXT,
  topic TEXT, difficulty TEXT, points_awarded INTEGER,
  approved_question_id UUID, review_notes TEXT, created_at TIMESTAMPTZ,
  subject_suspect BOOLEAN, suspect_reason TEXT, suggested_subject TEXT,
  completeness_score INTEGER, original_completeness_score INTEGER,
  ai_completed BOOLEAN, ai_completed_fields TEXT[], missing_fields TEXT[],
  completeness_notes TEXT, possible_upgrade BOOLEAN,
  upgrade_candidate_reason TEXT, matched_question_id UUID,
  match_similarity NUMERIC, replace_matched BOOLEAN,
  replaced_question_id UUID, matched_statement TEXT,
  matched_completeness_score INTEGER, matched_ai_completed BOOLEAN,
  upgrade_verdict TEXT, workflow_stage TEXT, ai_error TEXT, ai_model TEXT,
  ai_summary TEXT, ai_questions_found INTEGER, ai_next_question_start INTEGER,
  draft_total BIGINT, draft_pending BIGINT, draft_approved BIGINT)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT public.is_app_admin() THEN RAISE EXCEPTION 'acesso restrito ao admin/editor'; END IF;
  RETURN QUERY
  SELECT f.id, f.submission_id, f.user_id, coalesce(p.name,'Aluno'),
    s.subject, s.institution, s.course, s.exam_year,
    f.storage_path, f.file_name, f.mime_type, f.file_size,
    f.extracted_text, f.status, f.duplicate_reason,
    f.statement, f.options, f.correct_index, f.explanation,
    f.topic, f.difficulty, f.points_awarded,
    f.approved_question_id, f.review_notes, f.created_at,
    f.subject_suspect, f.suspect_reason, f.suggested_subject,
    f.completeness_score, f.original_completeness_score,
    f.ai_completed, f.ai_completed_fields, f.missing_fields,
    f.completeness_notes, f.possible_upgrade,
    f.upgrade_candidate_reason, f.matched_question_id,
    f.match_similarity, f.replace_matched,
    f.replaced_question_id, mq.statement,
    mq.completeness_score, mq.ai_completed,
    CASE
      WHEN f.workflow_stage='aguardando_foto' THEN 'passo 1: aprovar a foto para a IA transcrever'
      WHEN f.workflow_stage='erro_ia' THEN 'IA nao conseguiu: tentar de novo'
      WHEN f.workflow_stage='aguardando_conferencia' THEN 'passo 2: conferir gabarito e dar o OK final'
      WHEN mq.id IS NULL THEN 'questao nova no banco'
      ELSE 'conferir na fila'
    END,
    f.workflow_stage, f.ai_error, f.ai_model, f.ai_summary,
    f.ai_questions_found, f.ai_next_question_start,
    (SELECT count(*) FROM public.exam_file_draft_questions dq_cnt WHERE dq_cnt.file_id=f.id),
    (SELECT count(*) FROM public.exam_file_draft_questions dq_cnt WHERE dq_cnt.file_id=f.id AND dq_cnt.status='aguardando_conferencia'),
    (SELECT count(*) FROM public.exam_file_draft_questions dq_cnt WHERE dq_cnt.file_id=f.id AND dq_cnt.status='aprovada')
  FROM public.exam_submission_files f
  JOIN public.exam_submissions s ON s.id = f.submission_id
  LEFT JOIN public.profiles p ON p.id = f.user_id
  LEFT JOIN public.questions mq ON mq.id = f.matched_question_id
  WHERE (coalesce(p_status,'pendente') = 'todas' OR f.status = p_status
      OR (p_status='pendente' AND f.workflow_stage='aguardando_conferencia'))
    AND (nullif(trim(coalesce(p_search,'')),'') IS NULL
      OR public.question_bank_normalize(s.subject || ' ' || s.institution || ' ' || f.file_name)
         LIKE '%' || public.question_bank_normalize(p_search) || '%')
  ORDER BY f.subject_suspect DESC, f.created_at ASC
  LIMIT greatest(1, least(coalesce(p_limit,50), 100));
END $$;
REVOKE ALL ON FUNCTION public.exam_submission_queue(TEXT,TEXT,INTEGER) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.exam_submission_queue(TEXT,TEXT,INTEGER) TO authenticated;

NOTIFY pgrst, 'reload schema';
