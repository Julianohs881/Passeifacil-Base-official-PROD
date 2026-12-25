-- Questão incompleta aproveitada (homologação): foto de prova de
-- faculdade quase nunca vem completa. A transcrição pode completar o
-- que falta (enunciado, alternativa, gabarito, explicação), mas fica
-- MARCADA como completada pela IA, com score de completude do original
-- e do conteúdo final na fila de aprovação. Se depois chegar outra
-- imagem da MESMA questão mais completa, ela SUBSTITUI a versão atual
-- na mesma linha (mesmo id: respostas, duelos e treinos preservados),
-- guardando a versão anterior em question_versions. Versão igual ou
-- menos completa vira duplicada e não rende ponto. Aplicar SÓ na
-- homologação (ref gshegbecgsalstsebqjq), depois das migrations 13-17.

-- Completude na questão do banco e no arquivo da fila.
ALTER TABLE public.questions
  ADD COLUMN IF NOT EXISTS completeness_score INTEGER NOT NULL DEFAULT 0
    CHECK (completeness_score BETWEEN 0 AND 100),
  ADD COLUMN IF NOT EXISTS original_completeness_score INTEGER
    CHECK (original_completeness_score IS NULL
      OR original_completeness_score BETWEEN 0 AND 100),
  ADD COLUMN IF NOT EXISTS ai_completed BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS ai_completed_fields TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  ADD COLUMN IF NOT EXISTS missing_fields TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  ADD COLUMN IF NOT EXISTS completeness_notes TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS question_version INTEGER NOT NULL DEFAULT 1
    CHECK (question_version >= 1);

ALTER TABLE public.exam_submission_files
  ADD COLUMN IF NOT EXISTS completeness_score INTEGER NOT NULL DEFAULT 0
    CHECK (completeness_score BETWEEN 0 AND 100),
  ADD COLUMN IF NOT EXISTS original_completeness_score INTEGER
    CHECK (original_completeness_score IS NULL
      OR original_completeness_score BETWEEN 0 AND 100),
  ADD COLUMN IF NOT EXISTS ai_completed BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS ai_completed_fields TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  ADD COLUMN IF NOT EXISTS missing_fields TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  ADD COLUMN IF NOT EXISTS completeness_notes TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS possible_upgrade BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS upgrade_candidate_reason TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS matched_question_id UUID
    REFERENCES public.questions(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS match_similarity NUMERIC(5,4),
  ADD COLUMN IF NOT EXISTS replace_matched BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS replaced_question_id UUID
    REFERENCES public.questions(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_exam_files_matched_question
  ON public.exam_submission_files(matched_question_id)
  WHERE matched_question_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_questions_completeness
  ON public.questions(completeness_score, ai_completed)
  WHERE duplicate_of IS NULL;

-- Histórico de versões: a versão anterior nunca some quando uma imagem
-- mais completa substitui a questão. Mesmo id, histórico inteiro.
CREATE TABLE IF NOT EXISTS public.question_versions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  question_id UUID NOT NULL REFERENCES public.questions(id) ON DELETE CASCADE,
  version INTEGER NOT NULL CHECK (version >= 1),
  statement TEXT NOT NULL DEFAULT '',
  options TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  correct_index INTEGER NOT NULL DEFAULT 0,
  explanation TEXT NOT NULL DEFAULT '',
  completeness_score INTEGER NOT NULL DEFAULT 0
    CHECK (completeness_score BETWEEN 0 AND 100),
  original_completeness_score INTEGER
    CHECK (original_completeness_score IS NULL
      OR original_completeness_score BETWEEN 0 AND 100),
  ai_completed BOOLEAN NOT NULL DEFAULT false,
  ai_completed_fields TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  missing_fields TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  source_exam_file_id UUID REFERENCES public.exam_submission_files(id) ON DELETE SET NULL,
  change_reason TEXT NOT NULL DEFAULT '',
  actor_id UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE(question_id, version, change_reason)
);
CREATE INDEX IF NOT EXISTS idx_question_versions_question
  ON public.question_versions(question_id, version DESC, created_at DESC);
ALTER TABLE public.question_versions ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Admin ve versoes da questao" ON public.question_versions;
CREATE POLICY "Admin ve versoes da questao" ON public.question_versions
  FOR SELECT USING (public.is_app_admin());

-- Score de completude 0-100 do conteúdo final (depois de completar):
-- enunciado 35, quantidade de alternativas 25, qualidade delas 10,
-- gabarito válido 15, explicação 15. Conta matemática, sem IA.
CREATE OR REPLACE FUNCTION public.question_completeness_score(
  p_statement TEXT, p_options TEXT[], p_correct_index INTEGER,
  p_explanation TEXT DEFAULT '')
RETURNS INTEGER LANGUAGE plpgsql IMMUTABLE AS $$
DECLARE
  v_stmt_len INTEGER := char_length(trim(coalesce(p_statement,'')));
  v_opts TEXT[] := coalesce(p_options, ARRAY[]::TEXT[]);
  v_n INTEGER := coalesce(cardinality(v_opts),0);
  v_avg NUMERIC := 0;
  v_distinct INTEGER := 0;
  v_score INTEGER := 0;
BEGIN
  v_score := v_score + CASE
    WHEN v_stmt_len >= 160 THEN 35 WHEN v_stmt_len >= 90 THEN 30
    WHEN v_stmt_len >= 50 THEN 24 WHEN v_stmt_len >= 25 THEN 16
    WHEN v_stmt_len >= 10 THEN 8 ELSE 0 END;
  v_score := v_score + CASE
    WHEN v_n >= 5 THEN 25 WHEN v_n = 4 THEN 24 WHEN v_n = 3 THEN 18
    WHEN v_n = 2 THEN 10 WHEN v_n = 1 THEN 4 ELSE 0 END;
  IF v_n > 0 THEN
    SELECT coalesce(avg(char_length(trim(o))),0),
           count(DISTINCT public.question_bank_normalize(o))
      INTO v_avg, v_distinct FROM unnest(v_opts) AS o;
    v_score := v_score + CASE
      WHEN v_avg >= 12 THEN 10 WHEN v_avg >= 6 THEN 8
      WHEN v_avg >= 3 THEN 5 WHEN v_avg > 0 THEN 2 ELSE 0 END;
    IF v_distinct < v_n THEN v_score := v_score - 5; END IF;
  END IF;
  IF p_correct_index IS NOT NULL AND p_correct_index >= 0
     AND p_correct_index < v_n THEN
    v_score := v_score + 15;
  END IF;
  v_score := v_score + CASE
    WHEN char_length(trim(coalesce(p_explanation,''))) >= 80 THEN 15
    WHEN char_length(trim(coalesce(p_explanation,''))) >= 30 THEN 12
    WHEN char_length(trim(coalesce(p_explanation,''))) >= 10 THEN 8
    WHEN char_length(trim(coalesce(p_explanation,''))) > 0 THEN 4 ELSE 0 END;
  RETURN greatest(0, least(100, v_score));
END $$;

-- Score estimado do original (o que a imagem tinha): conteúdo final
-- menos o peso do que a IA precisou completar / do que faltava.
CREATE OR REPLACE FUNCTION public.question_original_completeness_score(
  p_final_score INTEGER, p_ai_completed_fields TEXT[],
  p_missing_fields TEXT[])
RETURNS INTEGER LANGUAGE sql IMMUTABLE AS $$
  SELECT greatest(0, least(100, coalesce(p_final_score,0)
    - CASE WHEN 'enunciado' = ANY(coalesce(p_ai_completed_fields,ARRAY[]::TEXT[])
             || coalesce(p_missing_fields,ARRAY[]::TEXT[])) THEN 20 ELSE 0 END
    - CASE WHEN 'alternativas' = ANY(coalesce(p_ai_completed_fields,ARRAY[]::TEXT[])
             || coalesce(p_missing_fields,ARRAY[]::TEXT[])) THEN 20 ELSE 0 END
    - CASE WHEN 'gabarito' = ANY(coalesce(p_ai_completed_fields,ARRAY[]::TEXT[])
             || coalesce(p_missing_fields,ARRAY[]::TEXT[])) THEN 15 ELSE 0 END
    - CASE WHEN 'explicacao' = ANY(coalesce(p_ai_completed_fields,ARRAY[]::TEXT[])
             || coalesce(p_missing_fields,ARRAY[]::TEXT[])) THEN 10 ELSE 0 END
    - CASE WHEN 'imagem' = ANY(coalesce(p_missing_fields,ARRAY[]::TEXT[]))
           THEN 10 ELSE 0 END))
$$;

-- Backfill: questão antiga ganha score pelo conteúdo que já tem.
UPDATE public.questions SET
  completeness_score = public.question_completeness_score(
    statement, options, correct_index, explanation),
  ai_completed = coalesce(cardinality(ai_completed_fields),0) > 0
WHERE completeness_score = 0;

-- Trigger do banco passa a manter score e marca da IA em dia.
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
    explanation, ai_completed_fields
  ON public.questions FOR EACH ROW EXECUTE FUNCTION public.question_bank_before_write();

-- Mesma questão já no banco? Candidata por hash exato, similaridade do
-- enunciado ou um enunciado contendo o outro (foto cortada x inteira).
CREATE OR REPLACE FUNCTION public.find_question_upgrade_match(
  p_statement TEXT, p_options TEXT[] DEFAULT ARRAY[]::TEXT[],
  p_exclude_id UUID DEFAULT NULL)
RETURNS TABLE(question_id UUID, similarity NUMERIC, completeness_score INTEGER,
  ai_completed BOOLEAN, statement TEXT)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_norm TEXT := public.question_bank_normalize(coalesce(p_statement,''));
  v_hash TEXT := public.question_bank_content_hash(
    coalesce(p_statement,''), coalesce(p_options, ARRAY[]::TEXT[]));
BEGIN
  IF char_length(v_norm) < 25 THEN RETURN; END IF;
  RETURN QUERY
  SELECT q.id,
    CASE WHEN q.content_hash = v_hash THEN 1::NUMERIC
         ELSE round(similarity(q.normalized_statement, v_norm)::NUMERIC, 4) END,
    q.completeness_score, q.ai_completed, q.statement
  FROM public.questions q
  WHERE q.duplicate_of IS NULL
    AND (p_exclude_id IS NULL OR q.id <> p_exclude_id)
    AND (q.content_hash = v_hash
      OR similarity(q.normalized_statement, v_norm) >= 0.55
      OR (char_length(q.normalized_statement) >= 40
          AND (v_norm LIKE '%' || q.normalized_statement || '%'
            OR q.normalized_statement LIKE '%' || v_norm || '%')))
  ORDER BY (q.content_hash = v_hash) DESC,
    similarity(q.normalized_statement, v_norm) DESC,
    q.completeness_score DESC
  LIMIT 1;
END $$;
REVOKE ALL ON FUNCTION public.find_question_upgrade_match(TEXT,TEXT[],UUID)
  FROM PUBLIC, anon, authenticated;

-- Dedupe do Mandar prova: arquivo/texto idêntico continua duplicada.
-- Foto parecida ou texto parecido com questão do banco NÃO cai mais
-- fora: pode ser a versão mais completa, então entra na fila marcada
-- como possível substituição para a transcrição comparar o score.
CREATE OR REPLACE FUNCTION public.check_exam_file_duplicate(
  p_file_hash TEXT DEFAULT '', p_image_dhash TEXT DEFAULT '',
  p_text_hash TEXT DEFAULT '', p_extracted_text TEXT DEFAULT '')
RETURNS TABLE(is_duplicate BOOLEAN, reason TEXT)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE v_norm TEXT; v_best RECORD;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'login necessario'; END IF;
  IF coalesce(p_file_hash,'') <> '' AND EXISTS (
    SELECT 1 FROM public.exam_submission_files f
    WHERE f.file_hash = p_file_hash AND f.status <> 'duplicada') THEN
    RETURN QUERY SELECT true, 'arquivo igual ja enviado'; RETURN;
  END IF;
  IF coalesce(p_text_hash,'') <> '' AND EXISTS (
    SELECT 1 FROM public.exam_submission_files f
    WHERE f.text_hash = p_text_hash AND f.status <> 'duplicada') THEN
    RETURN QUERY SELECT true, 'texto igual ja enviado'; RETURN;
  END IF;
  v_norm := public.question_bank_normalize(left(coalesce(p_extracted_text,''), 4000));
  IF char_length(v_norm) >= 40 THEN
    SELECT q.id, q.completeness_score,
      char_length(q.normalized_statement) AS stmt_len,
      similarity(q.normalized_statement, v_norm) AS sim
      INTO v_best
    FROM public.questions q
    WHERE q.duplicate_of IS NULL
      AND similarity(q.normalized_statement, v_norm) >= 0.85
    ORDER BY sim DESC LIMIT 1;
    IF FOUND THEN
      IF char_length(v_norm) > v_best.stmt_len + 20 THEN
        RETURN QUERY SELECT false,
          'parece a mesma questao do banco, com mais texto: pode ser versao mais completa';
      ELSE
        RETURN QUERY SELECT true, 'questao ja esta no banco';
      END IF;
      RETURN;
    END IF;
  END IF;
  IF coalesce(p_image_dhash,'') <> '' AND EXISTS (
    SELECT 1 FROM public.exam_submission_files f
    WHERE f.image_dhash <> '' AND f.status <> 'duplicada'
      AND public.exam_dhash_distance(f.image_dhash, p_image_dhash) <= 5) THEN
    RETURN QUERY SELECT false,
      'foto parecida com envio anterior: pode ser versao mais completa da mesma questao';
    RETURN;
  END IF;
  RETURN QUERY SELECT false, '';
END $$;
REVOKE ALL ON FUNCTION public.check_exam_file_duplicate(TEXT,TEXT,TEXT,TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.check_exam_file_duplicate(TEXT,TEXT,TEXT,TEXT) TO authenticated;

-- create_exam_submission grava a marca de possível substituição.
CREATE OR REPLACE FUNCTION public.create_exam_submission(
  p_subject TEXT, p_institution TEXT, p_course TEXT,
  p_exam_year INTEGER, p_notes TEXT, p_files JSONB)
RETURNS TABLE(submission_id UUID, total INTEGER, novas INTEGER, duplicadas INTEGER)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_sub UUID; item JSONB; v_dup RECORD; v_sus RECORD; v_total INTEGER := 0;
  v_new INTEGER := 0; v_dup_count INTEGER := 0; v_status TEXT; v_reason TEXT;
  v_upgrade BOOLEAN;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'login necessario'; END IF;
  IF coalesce(trim(p_subject),'') = '' THEN RAISE EXCEPTION 'informe a materia'; END IF;
  IF coalesce(trim(p_institution),'') = '' THEN RAISE EXCEPTION 'informe a faculdade'; END IF;
  IF p_files IS NULL OR jsonb_typeof(p_files) <> 'array'
     OR jsonb_array_length(p_files) = 0 OR jsonb_array_length(p_files) > 30 THEN
    RAISE EXCEPTION 'envie de 1 a 30 arquivos';
  END IF;
  INSERT INTO public.exam_submissions(user_id, subject, institution, course, exam_year, notes)
  VALUES (auth.uid(), trim(p_subject), trim(p_institution),
          trim(coalesce(p_course,'')), p_exam_year, left(coalesce(p_notes,''), 500))
  RETURNING id INTO v_sub;

  FOR item IN SELECT * FROM jsonb_array_elements(p_files) LOOP
    v_total := v_total + 1;
    SELECT * INTO v_dup FROM public.check_exam_file_duplicate(
      coalesce(item->>'file_hash',''), coalesce(item->>'image_dhash',''),
      coalesce(item->>'text_hash',''), coalesce(item->>'extracted_text',''));
    SELECT * INTO v_sus FROM public.exam_subject_suspicion(
      p_subject, coalesce(item->>'extracted_text',''));
    v_status := CASE WHEN v_dup.is_duplicate THEN 'duplicada' ELSE 'pendente' END;
    v_reason := CASE WHEN v_dup.is_duplicate THEN v_dup.reason ELSE '' END;
    v_upgrade := NOT v_dup.is_duplicate AND coalesce(v_dup.reason,'') <> '';
    IF v_dup.is_duplicate THEN v_dup_count := v_dup_count + 1;
    ELSE v_new := v_new + 1; END IF;
    INSERT INTO public.exam_submission_files(
      submission_id, user_id, storage_path, file_name, mime_type, file_size,
      file_hash, image_dhash, text_hash, extracted_text, status, duplicate_reason,
      subject_suspect, suspect_reason, suggested_subject,
      possible_upgrade, upgrade_candidate_reason)
    VALUES (v_sub, auth.uid(),
      CASE WHEN v_dup.is_duplicate THEN '' ELSE coalesce(item->>'storage_path','') END,
      left(coalesce(item->>'file_name',''), 200),
      left(coalesce(item->>'mime_type',''), 100),
      greatest(0, coalesce((item->>'file_size')::bigint, 0)),
      left(coalesce(item->>'file_hash',''), 128),
      left(lower(coalesce(item->>'image_dhash','')), 16),
      left(coalesce(item->>'text_hash',''), 128),
      left(coalesce(item->>'extracted_text',''), 8000),
      v_status, v_reason,
      coalesce(v_sus.is_suspect,false) AND NOT v_dup.is_duplicate,
      CASE WHEN v_dup.is_duplicate THEN '' ELSE coalesce(v_sus.reason,'') END,
      CASE WHEN v_dup.is_duplicate THEN '' ELSE coalesce(v_sus.suggested_subject,'') END,
      v_upgrade,
      CASE WHEN v_upgrade THEN v_dup.reason ELSE '' END);
  END LOOP;
  RETURN QUERY SELECT v_sub, v_total, v_new, v_dup_count;
END $$;
REVOKE ALL ON FUNCTION public.create_exam_submission(TEXT,TEXT,TEXT,INTEGER,TEXT,JSONB) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.create_exam_submission(TEXT,TEXT,TEXT,INTEGER,TEXT,JSONB) TO authenticated;

-- Salvar transcrição: marca o que a IA completou, o que faltava na
-- imagem, calcula os dois scores e acha a mesma questão no banco.
DROP FUNCTION IF EXISTS public.save_exam_file_transcription(
  UUID,TEXT,TEXT[],INTEGER,TEXT,TEXT,TEXT);
CREATE FUNCTION public.save_exam_file_transcription(
  p_id UUID, p_statement TEXT, p_options TEXT[], p_correct_index INTEGER,
  p_explanation TEXT DEFAULT '', p_topic TEXT DEFAULT '',
  p_difficulty TEXT DEFAULT 'media',
  p_ai_completed_fields TEXT[] DEFAULT ARRAY[]::TEXT[],
  p_missing_fields TEXT[] DEFAULT ARRAY[]::TEXT[],
  p_completeness_notes TEXT DEFAULT '',
  p_original_completeness_score INTEGER DEFAULT NULL,
  p_replace_matched BOOLEAN DEFAULT true)
RETURNS BOOLEAN LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  n INTEGER; v_score INTEGER; v_match RECORD;
  v_ai TEXT[] := coalesce(p_ai_completed_fields, ARRAY[]::TEXT[]);
  v_missing TEXT[] := coalesce(p_missing_fields, ARRAY[]::TEXT[]);
BEGIN
  IF NOT public.is_app_admin() THEN RAISE EXCEPTION 'acesso restrito ao admin/editor'; END IF;
  v_ai := ARRAY(SELECT DISTINCT x FROM unnest(v_ai) AS x
    WHERE x IN ('enunciado','alternativas','gabarito','explicacao'));
  v_missing := ARRAY(SELECT DISTINCT x FROM unnest(v_missing) AS x
    WHERE x IN ('enunciado','alternativas','gabarito','explicacao','imagem'));
  v_score := public.question_completeness_score(
    p_statement, p_options, p_correct_index, p_explanation);
  SELECT * INTO v_match FROM public.find_question_upgrade_match(
    p_statement, p_options, NULL);
  UPDATE public.exam_submission_files SET
    statement = trim(coalesce(p_statement,'')),
    options = coalesce(p_options, ARRAY[]::TEXT[]),
    correct_index = greatest(0, coalesce(p_correct_index,0)),
    explanation = left(coalesce(p_explanation,''), 2000),
    topic = trim(coalesce(p_topic,'')),
    difficulty = CASE WHEN p_difficulty IN ('facil','media','dificil')
                      THEN p_difficulty ELSE 'media' END,
    completeness_score = v_score,
    original_completeness_score = coalesce(
      greatest(0, least(100, p_original_completeness_score)),
      public.question_original_completeness_score(v_score, v_ai, v_missing)),
    ai_completed_fields = v_ai,
    ai_completed = coalesce(cardinality(v_ai),0) > 0,
    missing_fields = v_missing,
    completeness_notes = left(coalesce(p_completeness_notes,''), 1000),
    matched_question_id = v_match.question_id,
    match_similarity = v_match.similarity,
    possible_upgrade = possible_upgrade OR v_match.question_id IS NOT NULL,
    replace_matched = coalesce(p_replace_matched, true)
  WHERE id = p_id AND status = 'pendente';
  GET DIAGNOSTICS n = ROW_COUNT;
  RETURN n > 0;
END $$;
REVOKE ALL ON FUNCTION public.save_exam_file_transcription(
  UUID,TEXT,TEXT[],INTEGER,TEXT,TEXT,TEXT,TEXT[],TEXT[],TEXT,INTEGER,BOOLEAN)
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.save_exam_file_transcription(
  UUID,TEXT,TEXT[],INTEGER,TEXT,TEXT,TEXT,TEXT[],TEXT[],TEXT,INTEGER,BOOLEAN)
  TO authenticated;

-- Fila de aprovação com completude, marca da IA e comparação com a
-- versão que já está no banco: o admin vê antes de aprovar se a nova
-- substitui, entra como nova ou cai como duplicada menos completa.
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
  upgrade_verdict TEXT)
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
      WHEN f.status = 'aprovada' AND f.replaced_question_id IS NOT NULL
        THEN 'substituiu a versao anterior, historico preservado'
      WHEN mq.id IS NULL THEN 'questao nova no banco'
      WHEN NOT f.replace_matched THEN 'mesma questao encontrada, mas marcada para nao substituir'
      WHEN f.completeness_score > mq.completeness_score
        THEN 'mais completa que a do banco: aprovar substitui mantendo historico'
      ELSE 'igual ou menos completa que a do banco: aprovar marca duplicada'
    END
  FROM public.exam_submission_files f
  JOIN public.exam_submissions s ON s.id = f.submission_id
  LEFT JOIN public.profiles p ON p.id = f.user_id
  LEFT JOIN public.questions mq ON mq.id = f.matched_question_id
  WHERE (coalesce(p_status,'pendente') = 'todas' OR f.status = p_status)
    AND (nullif(trim(coalesce(p_search,'')),'') IS NULL
      OR public.question_bank_normalize(s.subject || ' ' || s.institution || ' ' || f.file_name)
         LIKE '%' || public.question_bank_normalize(p_search) || '%')
  ORDER BY f.subject_suspect DESC, f.possible_upgrade DESC,
    f.completeness_score ASC, f.created_at ASC
  LIMIT greatest(1, least(coalesce(p_limit,50), 100));
END $$;
REVOKE ALL ON FUNCTION public.exam_submission_queue(TEXT,TEXT,INTEGER) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.exam_submission_queue(TEXT,TEXT,INTEGER) TO authenticated;

-- Snapshot de uma versão da questão no histórico.
CREATE OR REPLACE FUNCTION public.snapshot_question_version(
  p_question_id UUID, p_change_reason TEXT,
  p_source_exam_file_id UUID DEFAULT NULL)
RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  INSERT INTO public.question_versions(
    question_id, version, statement, options, correct_index, explanation,
    completeness_score, original_completeness_score, ai_completed,
    ai_completed_fields, missing_fields, source_exam_file_id,
    change_reason, actor_id)
  SELECT q.id, q.question_version, q.statement, q.options, q.correct_index,
    q.explanation, q.completeness_score, q.original_completeness_score,
    q.ai_completed, q.ai_completed_fields, q.missing_fields,
    p_source_exam_file_id, p_change_reason, auth.uid()
  FROM public.questions q WHERE q.id = p_question_id
  ON CONFLICT (question_id, version, change_reason) DO NOTHING;
END $$;
REVOKE ALL ON FUNCTION public.snapshot_question_version(UUID,TEXT,UUID)
  FROM PUBLIC, anon, authenticated;

-- Revisão em lote com substituição: mais completa substitui na mesma
-- linha e guarda a anterior; igual/menos completa vira duplicada;
-- nova entra marcada se a IA completou. Ponto só para quem trouxe
-- questão nova ou versão mais completa aprovada.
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
      WHERE z.user_id = auth.uid() AND z.visibility = 'public'
        AND public.question_bank_normalize(z.title) =
            public.question_bank_normalize('Banco enviado pelos alunos · ' || f.subject)
        AND public.question_bank_normalize(coalesce(z.faculty,'')) =
            public.question_bank_normalize(f.institution)
      ORDER BY z.created_at ASC LIMIT 1;
      IF v_quiz IS NULL THEN
        INSERT INTO public.quizzes(user_id, title, course, faculty, visibility)
        VALUES (auth.uid(), 'Banco enviado pelos alunos · ' || f.subject,
                f.subject, f.institution, 'public')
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

-- Histórico da questão para o admin conferir a substituição.
CREATE OR REPLACE FUNCTION public.question_version_history(p_question_id UUID)
RETURNS TABLE(version INTEGER, statement TEXT, options TEXT[],
  correct_index INTEGER, completeness_score INTEGER,
  original_completeness_score INTEGER, ai_completed BOOLEAN,
  ai_completed_fields TEXT[], change_reason TEXT, created_at TIMESTAMPTZ)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT public.is_app_admin() THEN RAISE EXCEPTION 'acesso restrito ao admin/editor'; END IF;
  RETURN QUERY
  SELECT v.version, v.statement, v.options, v.correct_index,
    v.completeness_score, v.original_completeness_score, v.ai_completed,
    v.ai_completed_fields, v.change_reason, v.created_at
  FROM public.question_versions v
  WHERE v.question_id = p_question_id
  ORDER BY v.version DESC, v.created_at DESC;
END $$;
REVOKE ALL ON FUNCTION public.question_version_history(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.question_version_history(UUID) TO authenticated;

NOTIFY pgrst, 'reload schema';
