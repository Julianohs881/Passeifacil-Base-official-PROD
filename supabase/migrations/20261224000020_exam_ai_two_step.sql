-- Mandar questão em 2 passos (homologação): 1) admin aprova a foto/PDF;
-- a MESMA IA do Criar com IA (Edge Function generate-question, mesma
-- OPENAI_API_KEY, gpt-5-mini na visão e no texto) transcreve e
-- completa o que falta; 2) admin confere enunciado, alternativas e
-- gabarito dos rascunhos e só o OK final publica no quiz da comunidade
-- e pontua quem mandou. Nada vai para o aluno sem o passo 2.
-- Aplicar SÓ na homologação (ref gshegbecgsalstsebqjq), depois da 19.

ALTER TABLE public.exam_submission_files
  ADD COLUMN IF NOT EXISTS workflow_stage TEXT NOT NULL DEFAULT 'aguardando_foto'
    CHECK (workflow_stage IN ('aguardando_foto','aprovada_para_ia','transcrevendo',
      'aguardando_conferencia','erro_ia','concluida')),
  ADD COLUMN IF NOT EXISTS ai_approved_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS ai_approved_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS ai_started_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS ai_finished_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS ai_error TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS ai_model TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS ai_summary TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS ai_questions_found INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS ai_next_question_start INTEGER NOT NULL DEFAULT 1;

-- Rascunhos transcritos pela IA: um arquivo (PDF) pode virar várias
-- questões. Rascunho NÃO é questão do banco: só vira no OK final.
CREATE TABLE IF NOT EXISTS public.exam_file_draft_questions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  file_id UUID NOT NULL REFERENCES public.exam_submission_files(id) ON DELETE CASCADE,
  position INTEGER NOT NULL DEFAULT 1,
  statement TEXT NOT NULL DEFAULT '',
  options TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  correct_index INTEGER NOT NULL DEFAULT 0 CHECK (correct_index >= 0),
  explanation TEXT NOT NULL DEFAULT '',
  topic TEXT NOT NULL DEFAULT '',
  difficulty TEXT NOT NULL DEFAULT 'media' CHECK (difficulty IN ('facil','media','dificil')),
  completeness_score INTEGER NOT NULL DEFAULT 0 CHECK (completeness_score BETWEEN 0 AND 100),
  ai_completed BOOLEAN NOT NULL DEFAULT false,
  ai_completed_fields TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  missing_fields TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  completeness_notes TEXT NOT NULL DEFAULT '',
  replace_matched BOOLEAN NOT NULL DEFAULT true,
  status TEXT NOT NULL DEFAULT 'aguardando_conferencia'
    CHECK (status IN ('aguardando_conferencia','aprovada','duplicada','rejeitada')),
  approved_question_id UUID REFERENCES public.questions(id) ON DELETE SET NULL,
  replaced_question_id UUID REFERENCES public.questions(id) ON DELETE SET NULL,
  matched_question_id UUID REFERENCES public.questions(id) ON DELETE SET NULL,
  match_similarity NUMERIC(5,4),
  points_awarded INTEGER NOT NULL DEFAULT 0 CHECK (points_awarded >= 0),
  reviewed_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  reviewed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_exam_drafts_file
  ON public.exam_file_draft_questions(file_id, position);
CREATE INDEX IF NOT EXISTS idx_exam_drafts_status
  ON public.exam_file_draft_questions(status, created_at);
ALTER TABLE public.exam_file_draft_questions ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Admin ve rascunhos da prova enviada" ON public.exam_file_draft_questions;
CREATE POLICY "Admin ve rascunhos da prova enviada" ON public.exam_file_draft_questions
  FOR SELECT USING (public.is_app_admin());
-- Sem INSERT/UPDATE direto: tudo passa pelas RPCs abaixo.

-- Ponto por questão aprovada (PDF com 10 questões rende por questão,
-- respeitando teto de saldo e teto diário já existentes).
ALTER TABLE public.community_points_ledger
  ADD COLUMN IF NOT EXISTS exam_draft_id UUID
    REFERENCES public.exam_file_draft_questions(id) ON DELETE CASCADE;
DROP INDEX IF EXISTS public.uq_community_points_exam_file;
CREATE UNIQUE INDEX IF NOT EXISTS uq_community_points_exam_file_legacy
  ON public.community_points_ledger(exam_file_id)
  WHERE kind = 'exam_submission' AND exam_draft_id IS NULL;
CREATE UNIQUE INDEX IF NOT EXISTS uq_community_points_exam_draft
  ON public.community_points_ledger(exam_draft_id)
  WHERE kind = 'exam_submission' AND exam_draft_id IS NOT NULL;

-- Transcrição manual antiga já conferida vira rascunho aguardando o
-- OK final, para não perder trabalho nem furar os 2 passos.
INSERT INTO public.exam_file_draft_questions(
  file_id, position, statement, options, correct_index, explanation,
  topic, difficulty, completeness_score, ai_completed, ai_completed_fields,
  missing_fields, completeness_notes, replace_matched)
SELECT f.id, 1, f.statement, f.options, f.correct_index, f.explanation,
  f.topic, f.difficulty, f.completeness_score, f.ai_completed,
  f.ai_completed_fields, f.missing_fields, f.completeness_notes, f.replace_matched
FROM public.exam_submission_files f
WHERE f.status = 'pendente' AND char_length(trim(f.statement)) >= 10
  AND coalesce(cardinality(f.options),0) >= 2
  AND NOT EXISTS (SELECT 1 FROM public.exam_file_draft_questions d WHERE d.file_id = f.id);
UPDATE public.exam_submission_files f SET workflow_stage = 'aguardando_conferencia'
WHERE f.status = 'pendente' AND f.workflow_stage = 'aguardando_foto'
  AND EXISTS (SELECT 1 FROM public.exam_file_draft_questions d WHERE d.file_id = f.id);

-- PASSO 1: aprovar a foto/PDF para a IA transcrever. Não publica nada,
-- não pontua. Só admin/editor, só arquivo pendente.
CREATE OR REPLACE FUNCTION public.approve_exam_file_for_ai(p_id UUID)
RETURNS BOOLEAN LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE n INTEGER;
BEGIN
  IF NOT public.is_app_admin() THEN RAISE EXCEPTION 'acesso restrito ao admin/editor'; END IF;
  UPDATE public.exam_submission_files SET
    workflow_stage = 'aprovada_para_ia', ai_approved_by = auth.uid(),
    ai_approved_at = now(), ai_started_at = now(), ai_error = ''
  WHERE id = p_id AND status = 'pendente'
    AND workflow_stage IN ('aguardando_foto','erro_ia','aprovada_para_ia');
  GET DIAGNOSTICS n = ROW_COUNT;
  RETURN n > 0;
END $$;
REVOKE ALL ON FUNCTION public.approve_exam_file_for_ai(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.approve_exam_file_for_ai(UUID) TO authenticated;

CREATE OR REPLACE FUNCTION public.fail_exam_file_ai(p_id UUID, p_error TEXT)
RETURNS BOOLEAN LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE n INTEGER;
BEGIN
  IF NOT public.is_app_admin() THEN RAISE EXCEPTION 'acesso restrito ao admin/editor'; END IF;
  UPDATE public.exam_submission_files SET workflow_stage = 'erro_ia',
    ai_error = left(coalesce(p_error,'A IA não conseguiu transcrever.'), 1000),
    ai_finished_at = now()
  WHERE id = p_id AND status = 'pendente';
  GET DIAGNOSTICS n = ROW_COUNT;
  RETURN n > 0;
END $$;
REVOKE ALL ON FUNCTION public.fail_exam_file_ai(UUID,TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.fail_exam_file_ai(UUID,TEXT) TO authenticated;

-- Salva os rascunhos que a IA do Criar com IA devolveu. p_append=true
-- continua do próximo lote do PDF (questões 11-20, 21-30) sem apagar
-- os rascunhos que já estão aguardando conferência.
CREATE OR REPLACE FUNCTION public.save_exam_ai_drafts(
  p_file_id UUID, p_questions JSONB, p_model TEXT DEFAULT '',
  p_summary TEXT DEFAULT '', p_questions_found INTEGER DEFAULT 0,
  p_next_question_start INTEGER DEFAULT 1, p_append BOOLEAN DEFAULT false)
RETURNS INTEGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  f public.exam_submission_files%ROWTYPE;
  q JSONB; n INTEGER := 0; base_pos INTEGER := 0;
  v_options TEXT[]; v_difficulty TEXT;
BEGIN
  IF NOT public.is_app_admin() THEN RAISE EXCEPTION 'acesso restrito ao admin/editor'; END IF;
  SELECT * INTO f FROM public.exam_submission_files WHERE id = p_file_id FOR UPDATE;
  IF NOT FOUND OR f.status NOT IN ('pendente','aprovada') THEN
    RAISE EXCEPTION 'arquivo nao esta aguardando revisao';
  END IF;
  IF f.workflow_stage NOT IN ('aprovada_para_ia','transcrevendo','aguardando_conferencia','erro_ia') THEN
    RAISE EXCEPTION 'aprove a foto antes de transcrever com IA (passo 1)';
  END IF;
  IF jsonb_typeof(coalesce(p_questions,'[]'::jsonb)) <> 'array'
     OR jsonb_array_length(p_questions) = 0 THEN
    RAISE EXCEPTION 'a IA nao retornou questoes';
  END IF;
  IF NOT coalesce(p_append,false) THEN
    DELETE FROM public.exam_file_draft_questions
    WHERE file_id = p_file_id AND status = 'aguardando_conferencia';
  ELSE
    SELECT coalesce(max(position),0) INTO base_pos
    FROM public.exam_file_draft_questions WHERE file_id = p_file_id;
  END IF;
  FOR q IN SELECT * FROM jsonb_array_elements(p_questions) LIMIT 50 LOOP
    SELECT coalesce(array_agg(trim(x) ORDER BY ord), ARRAY[]::TEXT[])
      INTO v_options
      FROM jsonb_array_elements_text(coalesce(q->'options','[]'::jsonb))
        WITH ORDINALITY AS t(x, ord)
      WHERE trim(x) <> '';
    IF char_length(trim(coalesce(q->>'statement',''))) < 10
       OR coalesce(cardinality(v_options),0) < 2 THEN
      CONTINUE;
    END IF;
    v_difficulty := CASE lower(coalesce(q->>'difficulty','media'))
      WHEN 'facil' THEN 'facil' WHEN 'fácil' THEN 'facil'
      WHEN 'dificil' THEN 'dificil' WHEN 'difícil' THEN 'dificil'
      ELSE 'media' END;
    n := n + 1;
    INSERT INTO public.exam_file_draft_questions(
      file_id, position, statement, options, correct_index, explanation,
      topic, difficulty, completeness_score, ai_completed,
      ai_completed_fields, missing_fields, completeness_notes)
    VALUES (p_file_id, base_pos + n, trim(q->>'statement'), v_options,
      least(greatest(coalesce((q->>'correct_index')::INTEGER,0),0),
            cardinality(v_options)-1),
      coalesce(q->>'explanation',''),
      coalesce(q->>'theme', q->>'topic', ''), v_difficulty,
      public.question_completeness_score(trim(q->>'statement'), v_options,
        least(greatest(coalesce((q->>'correct_index')::INTEGER,0),0),
              cardinality(v_options)-1),
        coalesce(q->>'explanation','')),
      coalesce(jsonb_array_length(coalesce(q->'ai_completed_fields','[]'::jsonb)),0) > 0,
      coalesce(ARRAY(SELECT jsonb_array_elements_text(q->'ai_completed_fields')), ARRAY[]::TEXT[]),
      coalesce(ARRAY(SELECT jsonb_array_elements_text(q->'missing_fields')), ARRAY[]::TEXT[]),
      left(coalesce(q->>'completeness_notes',
        'Transcrita pela IA do Criar com IA; conferir gabarito no passo 2.'), 1000));
  END LOOP;
  IF n = 0 THEN RAISE EXCEPTION 'a IA nao retornou questao aproveitavel'; END IF;
  UPDATE public.exam_submission_files SET
    workflow_stage = 'aguardando_conferencia', ai_error = '',
    ai_finished_at = now(), ai_model = left(coalesce(p_model,''),120),
    ai_summary = left(coalesce(p_summary,''),1000),
    ai_questions_found = greatest(coalesce(p_questions_found,0), ai_questions_found),
    ai_next_question_start = greatest(coalesce(p_next_question_start,1),1)
  WHERE id = p_file_id;
  RETURN n;
END $$;
REVOKE ALL ON FUNCTION public.save_exam_ai_drafts(UUID,JSONB,TEXT,TEXT,INTEGER,INTEGER,BOOLEAN) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.save_exam_ai_drafts(UUID,JSONB,TEXT,TEXT,INTEGER,INTEGER,BOOLEAN) TO authenticated;

CREATE OR REPLACE FUNCTION public.exam_ai_drafts(p_file_id UUID)
RETURNS SETOF public.exam_file_draft_questions
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT public.is_app_admin() THEN RAISE EXCEPTION 'acesso restrito ao admin/editor'; END IF;
  RETURN QUERY SELECT * FROM public.exam_file_draft_questions
    WHERE file_id = p_file_id ORDER BY position ASC, created_at ASC;
END $$;
REVOKE ALL ON FUNCTION public.exam_ai_drafts(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.exam_ai_drafts(UUID) TO authenticated;

-- Edição do rascunho na conferência (passo 2), antes do OK final.
CREATE OR REPLACE FUNCTION public.save_exam_ai_draft(
  p_id UUID, p_statement TEXT, p_options TEXT[], p_correct_index INTEGER,
  p_explanation TEXT DEFAULT '', p_topic TEXT DEFAULT '',
  p_difficulty TEXT DEFAULT 'media', p_ai_completed_fields TEXT[] DEFAULT ARRAY[]::TEXT[],
  p_missing_fields TEXT[] DEFAULT ARRAY[]::TEXT[], p_replace_matched BOOLEAN DEFAULT true)
RETURNS BOOLEAN LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE n INTEGER; v_options TEXT[];
BEGIN
  IF NOT public.is_app_admin() THEN RAISE EXCEPTION 'acesso restrito ao admin/editor'; END IF;
  SELECT coalesce(array_agg(trim(x) ORDER BY ord), ARRAY[]::TEXT[]) INTO v_options
  FROM unnest(coalesce(p_options, ARRAY[]::TEXT[])) WITH ORDINALITY AS t(x, ord)
  WHERE trim(x) <> '';
  UPDATE public.exam_file_draft_questions SET
    statement = trim(coalesce(p_statement,'')), options = v_options,
    correct_index = least(greatest(coalesce(p_correct_index,0),0),
      greatest(coalesce(cardinality(v_options),1)-1,0)),
    explanation = coalesce(p_explanation,''), topic = coalesce(p_topic,''),
    difficulty = CASE WHEN p_difficulty IN ('facil','media','dificil')
                      THEN p_difficulty ELSE 'media' END,
    ai_completed_fields = coalesce(p_ai_completed_fields, ARRAY[]::TEXT[]),
    ai_completed = coalesce(cardinality(p_ai_completed_fields),0) > 0,
    missing_fields = coalesce(p_missing_fields, ARRAY[]::TEXT[]),
    replace_matched = coalesce(p_replace_matched,true),
    completeness_score = public.question_completeness_score(
      trim(coalesce(p_statement,'')), v_options,
      least(greatest(coalesce(p_correct_index,0),0),
        greatest(coalesce(cardinality(v_options),1)-1,0)),
      coalesce(p_explanation,'')),
    updated_at = now()
  WHERE id = p_id AND status = 'aguardando_conferencia';
  GET DIAGNOSTICS n = ROW_COUNT;
  RETURN n > 0;
END $$;
REVOKE ALL ON FUNCTION public.save_exam_ai_draft(UUID,TEXT,TEXT[],INTEGER,TEXT,TEXT,TEXT,TEXT[],TEXT[],BOOLEAN) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.save_exam_ai_draft(UUID,TEXT,TEXT[],INTEGER,TEXT,TEXT,TEXT,TEXT[],TEXT[],BOOLEAN) TO authenticated;

CREATE OR REPLACE FUNCTION public.award_exam_draft_points(p_draft UUID)
RETURNS INTEGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  cfg public.community_points_settings%ROWTYPE;
  d public.exam_file_draft_questions%ROWTYPE;
  f public.exam_submission_files%ROWTYPE;
  amount INTEGER;
BEGIN
  SELECT * INTO cfg FROM public.community_points_settings WHERE id = 1;
  SELECT * INTO d FROM public.exam_file_draft_questions WHERE id = p_draft;
  IF NOT FOUND OR d.status <> 'aprovada' OR d.approved_question_id IS NULL THEN
    RETURN 0;
  END IF;
  SELECT * INTO f FROM public.exam_submission_files WHERE id = d.file_id;
  amount := least(cfg.exam_submission_points,
    cfg.balance_cap - public.community_points_balance(f.user_id),
    cfg.daily_cap - public.community_points_daily_earned(f.user_id));
  IF amount <= 0 THEN RETURN 0; END IF;
  INSERT INTO public.community_points_ledger(
    user_id, answer_id, exam_file_id, exam_draft_id, kind, points)
  VALUES (f.user_id, NULL, f.id, d.id, 'exam_submission', amount)
  ON CONFLICT DO NOTHING;
  IF NOT FOUND THEN RETURN 0; END IF;
  UPDATE public.exam_file_draft_questions SET points_awarded = amount WHERE id = d.id;
  UPDATE public.exam_submission_files
    SET points_awarded = points_awarded + amount WHERE id = f.id;
  RETURN amount;
END $$;
REVOKE ALL ON FUNCTION public.award_exam_draft_points(UUID) FROM PUBLIC, anon, authenticated;

-- PASSO 2 (OK final): publica os rascunhos conferidos no quiz-coleção
-- público da matéria (cria o quiz se ainda não existir), substitui
-- versão menos completa mantendo histórico, duplicada não pontua e
-- quem mandou ganha ponto por questão nova aprovada.
CREATE OR REPLACE FUNCTION public.final_approve_exam_drafts(p_ids UUID[])
RETURNS TABLE(processed INTEGER, approved INTEGER, replaced INTEGER,
  duplicates INTEGER, points INTEGER, skipped INTEGER)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  d RECORD; v_quiz UUID; v_question UUID; v_pts INTEGER; v_match RECORD;
  n_done INTEGER := 0; n_approved INTEGER := 0; n_replaced INTEGER := 0;
  n_duplicates INTEGER := 0; n_points INTEGER := 0; n_skipped INTEGER := 0;
BEGIN
  IF NOT public.is_app_admin() THEN RAISE EXCEPTION 'acesso restrito ao admin/editor'; END IF;
  FOR d IN
    SELECT dr.*, f.user_id, f.workflow_stage, s.subject, s.institution,
           s.course, s.exam_year
    FROM public.exam_file_draft_questions dr
    JOIN public.exam_submission_files f ON f.id = dr.file_id
    JOIN public.exam_submissions s ON s.id = f.submission_id
    WHERE dr.id = ANY(coalesce(p_ids, ARRAY[]::UUID[]))
    ORDER BY dr.file_id, dr.position
    FOR UPDATE OF dr
  LOOP
    IF d.status <> 'aguardando_conferencia'
       OR d.workflow_stage <> 'aguardando_conferencia'
       OR char_length(trim(d.statement)) < 10
       OR coalesce(cardinality(d.options),0) < 2
       OR d.correct_index >= cardinality(d.options) THEN
      n_skipped := n_skipped + 1; CONTINUE;
    END IF;
    SELECT * INTO v_match FROM public.find_question_upgrade_match(
      d.statement, d.options, NULL);
    IF v_match.question_id IS NOT NULL AND d.replace_matched THEN
      IF d.completeness_score <= v_match.completeness_score THEN
        UPDATE public.exam_file_draft_questions SET status='duplicada',
          matched_question_id=v_match.question_id,
          match_similarity=v_match.similarity,
          reviewed_by=auth.uid(), reviewed_at=now(), updated_at=now()
        WHERE id = d.id;
        n_duplicates := n_duplicates + 1; n_done := n_done + 1; CONTINUE;
      END IF;
      PERFORM public.snapshot_question_version(v_match.question_id, 'versao_anterior', d.file_id);
      UPDATE public.questions SET
        statement=trim(d.statement), options=d.options,
        correct_index=d.correct_index, explanation=d.explanation,
        subject=d.subject,
        topic=CASE WHEN trim(d.topic)<>'' THEN d.topic ELSE topic END,
        institution=CASE WHEN trim(d.institution)<>'' THEN d.institution ELSE institution END,
        exam_year=coalesce(d.exam_year, exam_year), difficulty=d.difficulty,
        source_type='aluno',
        source_detail='Versao mais completa enviada pelo aluno pelo Mandar questao, transcrita pela IA e conferida',
        answer_status='conferida', review_status='aprovada', duplicate_of=NULL,
        ai_completed_fields=d.ai_completed_fields, missing_fields=d.missing_fields,
        completeness_notes=d.completeness_notes,
        question_version=question_version+1,
        reviewed_by=auth.uid(), reviewed_at=now()
      WHERE id = v_match.question_id;
      PERFORM public.snapshot_question_version(v_match.question_id, 'substituicao_mais_completa', d.file_id);
      UPDATE public.exam_file_draft_questions SET status='aprovada',
        approved_question_id=v_match.question_id,
        replaced_question_id=v_match.question_id,
        matched_question_id=v_match.question_id, match_similarity=v_match.similarity,
        reviewed_by=auth.uid(), reviewed_at=now(), updated_at=now()
      WHERE id = d.id;
      UPDATE public.exam_submission_files SET status='aprovada',
        approved_question_id=coalesce(approved_question_id, v_match.question_id),
        reviewed_by=auth.uid(), reviewed_at=now()
      WHERE id = d.file_id;
      v_pts := public.award_exam_draft_points(d.id);
      n_points := n_points + v_pts; n_approved := n_approved + 1;
      n_replaced := n_replaced + 1; n_done := n_done + 1; CONTINUE;
    END IF;
    IF v_match.question_id IS NOT NULL AND v_match.similarity >= 1 THEN
      UPDATE public.exam_file_draft_questions SET status='duplicada',
        matched_question_id=v_match.question_id, match_similarity=v_match.similarity,
        reviewed_by=auth.uid(), reviewed_at=now(), updated_at=now()
      WHERE id = d.id;
      n_duplicates := n_duplicates + 1; n_done := n_done + 1; CONTINUE;
    END IF;
    SELECT z.id INTO v_quiz FROM public.quizzes z
    WHERE z.user_id = auth.uid() AND z.visibility = 'public'
      AND public.question_bank_normalize(z.title) =
          public.question_bank_normalize('Banco enviado pelos alunos · ' || d.subject)
      AND public.question_bank_normalize(coalesce(z.faculty,'')) =
          public.question_bank_normalize(d.institution)
    ORDER BY z.created_at ASC LIMIT 1;
    IF v_quiz IS NULL THEN
      INSERT INTO public.quizzes(user_id, title, course, faculty, visibility)
      VALUES (auth.uid(), 'Banco enviado pelos alunos · ' || d.subject,
              d.subject, d.institution, 'public')
      RETURNING id INTO v_quiz;
    END IF;
    INSERT INTO public.questions(
      quiz_id, statement, options, correct_index, explanation,
      subject, topic, product_lines, education_level, institution,
      exam_year, difficulty, source_type, source_detail,
      answer_status, review_status, reviewed_by, reviewed_at,
      ai_completed_fields, missing_fields, completeness_notes)
    VALUES (v_quiz, trim(d.statement), d.options, d.correct_index,
      d.explanation, d.subject, d.topic, ARRAY['faculdade'], 'faculdade',
      d.institution, d.exam_year, d.difficulty, 'aluno',
      'Enviada pelo aluno pelo Mandar questao, transcrita pela IA do Criar com IA e conferida no OK final',
      'conferida', 'aprovada', auth.uid(), now(),
      d.ai_completed_fields, d.missing_fields, d.completeness_notes)
    RETURNING id INTO v_question;
    PERFORM public.snapshot_question_version(v_question, 'criada', d.file_id);
    UPDATE public.exam_file_draft_questions SET status='aprovada',
      approved_question_id=v_question, reviewed_by=auth.uid(),
      reviewed_at=now(), updated_at=now()
    WHERE id = d.id;
    UPDATE public.exam_submission_files SET status='aprovada',
      approved_question_id=coalesce(approved_question_id, v_question),
      reviewed_by=auth.uid(), reviewed_at=now()
    WHERE id = d.file_id;
    v_pts := public.award_exam_draft_points(d.id);
    n_points := n_points + v_pts; n_approved := n_approved + 1; n_done := n_done + 1;
  END LOOP;
  -- Arquivo fecha quando não sobra rascunho aguardando conferência.
  UPDATE public.exam_submission_files f SET workflow_stage='concluida'
  WHERE f.id IN (SELECT DISTINCT file_id FROM public.exam_file_draft_questions
                 WHERE id = ANY(coalesce(p_ids, ARRAY[]::UUID[])))
    AND NOT EXISTS (SELECT 1 FROM public.exam_file_draft_questions d
                    WHERE d.file_id = f.id AND d.status='aguardando_conferencia')
    AND f.ai_next_question_start > greatest(f.ai_questions_found, 0);
  RETURN QUERY SELECT n_done, n_approved, n_replaced, n_duplicates, n_points, n_skipped;
END $$;
REVOKE ALL ON FUNCTION public.final_approve_exam_drafts(UUID[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.final_approve_exam_drafts(UUID[]) TO authenticated;

CREATE OR REPLACE FUNCTION public.reject_exam_drafts(p_ids UUID[])
RETURNS INTEGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE n INTEGER;
BEGIN
  IF NOT public.is_app_admin() THEN RAISE EXCEPTION 'acesso restrito ao admin/editor'; END IF;
  UPDATE public.exam_file_draft_questions SET status='rejeitada',
    reviewed_by=auth.uid(), reviewed_at=now(), updated_at=now()
  WHERE id = ANY(coalesce(p_ids, ARRAY[]::UUID[]))
    AND status='aguardando_conferencia';
  GET DIAGNOSTICS n = ROW_COUNT;
  RETURN n;
END $$;
REVOKE ALL ON FUNCTION public.reject_exam_drafts(UUID[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.reject_exam_drafts(UUID[]) TO authenticated;

-- Fila com a etapa dos 2 passos e contagem de rascunhos.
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
    (SELECT count(*) FROM public.exam_file_draft_questions d WHERE d.file_id=f.id),
    (SELECT count(*) FROM public.exam_file_draft_questions d WHERE d.file_id=f.id AND d.status='aguardando_conferencia'),
    (SELECT count(*) FROM public.exam_file_draft_questions d WHERE d.file_id=f.id AND d.status='aprovada')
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
