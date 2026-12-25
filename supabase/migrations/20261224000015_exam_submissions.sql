-- Mandar prova (homologação): aluno logado envia fotos/PDF direto no
-- Passei Fácil. Dedupe por hash do arquivo, hash perceptual da imagem
-- (dHash) e hash/similaridade do texto extraído no navegador: conta
-- matemática no servidor, sem IA e sem token. Repetida nem entra na
-- fila. Nova vai para revisão admin em lote; aprovada vira questão do
-- banco e só então rende pontos. Aplicar SÓ na homologação
-- (ref gshegbecgsalstsebqjq), depois das migrations 13 e 14.

CREATE EXTENSION IF NOT EXISTS pg_trgm;

-- Bucket privado: prova enviada não é pública. Aluno só na própria
-- pasta; admin/editor lê para revisar.
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES ('provas-enviadas', 'provas-enviadas', false, 20971520,
  ARRAY['image/jpeg','image/png','image/webp','image/heic','image/heif','application/pdf'])
ON CONFLICT (id) DO UPDATE SET public = false,
  file_size_limit = EXCLUDED.file_size_limit,
  allowed_mime_types = EXCLUDED.allowed_mime_types;

DROP POLICY IF EXISTS "Aluno envia prova na propria pasta" ON storage.objects;
CREATE POLICY "Aluno envia prova na propria pasta" ON storage.objects
  FOR INSERT TO authenticated
  WITH CHECK (bucket_id = 'provas-enviadas'
    AND (storage.foldername(name))[1] = auth.uid()::text);
DROP POLICY IF EXISTS "Aluno e admin leem prova enviada" ON storage.objects;
CREATE POLICY "Aluno e admin leem prova enviada" ON storage.objects
  FOR SELECT TO authenticated
  USING (bucket_id = 'provas-enviadas'
    AND ((storage.foldername(name))[1] = auth.uid()::text OR public.is_app_admin()));
DROP POLICY IF EXISTS "Aluno apaga prova propria nao revisada" ON storage.objects;
CREATE POLICY "Aluno apaga prova propria nao revisada" ON storage.objects
  FOR DELETE TO authenticated
  USING (bucket_id = 'provas-enviadas'
    AND (storage.foldername(name))[1] = auth.uid()::text);

CREATE TABLE IF NOT EXISTS public.exam_submissions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  subject TEXT NOT NULL DEFAULT '',
  institution TEXT NOT NULL DEFAULT '',
  course TEXT NOT NULL DEFAULT '',
  exam_year INTEGER CHECK (exam_year IS NULL OR exam_year BETWEEN 1990 AND 2100),
  notes TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_exam_submissions_user
  ON public.exam_submissions(user_id, created_at DESC);

-- Um arquivo = uma questão candidata. statement/options/correct_index
-- são a transcrição que o admin confere na fila antes de aprovar.
CREATE TABLE IF NOT EXISTS public.exam_submission_files (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  submission_id UUID NOT NULL REFERENCES public.exam_submissions(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  storage_path TEXT NOT NULL DEFAULT '',
  file_name TEXT NOT NULL DEFAULT '',
  mime_type TEXT NOT NULL DEFAULT '',
  file_size BIGINT NOT NULL DEFAULT 0 CHECK (file_size >= 0),
  file_hash TEXT NOT NULL DEFAULT '',
  image_dhash TEXT NOT NULL DEFAULT '',
  text_hash TEXT NOT NULL DEFAULT '',
  extracted_text TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'pendente'
    CHECK (status IN ('pendente','duplicada','aprovada','rejeitada')),
  duplicate_reason TEXT NOT NULL DEFAULT '',
  duplicate_of_file UUID REFERENCES public.exam_submission_files(id) ON DELETE SET NULL,
  duplicate_of_question UUID REFERENCES public.questions(id) ON DELETE SET NULL,
  statement TEXT NOT NULL DEFAULT '',
  options TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  correct_index INTEGER NOT NULL DEFAULT 0 CHECK (correct_index >= 0),
  explanation TEXT NOT NULL DEFAULT '',
  topic TEXT NOT NULL DEFAULT '',
  difficulty TEXT NOT NULL DEFAULT 'media' CHECK (difficulty IN ('facil','media','dificil')),
  approved_question_id UUID REFERENCES public.questions(id) ON DELETE SET NULL,
  points_awarded INTEGER NOT NULL DEFAULT 0 CHECK (points_awarded >= 0),
  reviewed_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  reviewed_at TIMESTAMPTZ,
  review_notes TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_exam_files_queue
  ON public.exam_submission_files(status, created_at ASC);
CREATE INDEX IF NOT EXISTS idx_exam_files_user
  ON public.exam_submission_files(user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_exam_files_hash
  ON public.exam_submission_files(file_hash) WHERE file_hash <> '' AND status <> 'duplicada';
CREATE INDEX IF NOT EXISTS idx_exam_files_text_hash
  ON public.exam_submission_files(text_hash) WHERE text_hash <> '' AND status <> 'duplicada';
CREATE INDEX IF NOT EXISTS idx_exam_files_dhash
  ON public.exam_submission_files(image_dhash) WHERE image_dhash <> '' AND status <> 'duplicada';
CREATE INDEX IF NOT EXISTS idx_exam_files_text_trgm
  ON public.exam_submission_files USING GIN (extracted_text gin_trgm_ops);

ALTER TABLE public.exam_submissions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.exam_submission_files ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Aluno ve o proprio envio" ON public.exam_submissions;
CREATE POLICY "Aluno ve o proprio envio" ON public.exam_submissions
  FOR SELECT USING (auth.uid() = user_id OR public.is_app_admin());
DROP POLICY IF EXISTS "Aluno ve os proprios arquivos" ON public.exam_submission_files;
CREATE POLICY "Aluno ve os proprios arquivos" ON public.exam_submission_files
  FOR SELECT USING (auth.uid() = user_id OR public.is_app_admin());
-- Sem INSERT/UPDATE direto: criar, revisar e pontuar passam pelas RPCs.

-- Distância de Hamming entre dois dHash hex de 64 bits.
CREATE OR REPLACE FUNCTION public.exam_dhash_distance(p_a TEXT, p_b TEXT)
RETURNS INTEGER LANGUAGE plpgsql IMMUTABLE AS $$
DECLARE
  a BIT(64); b BIT(64); i INTEGER; d INTEGER := 0;
BEGIN
  IF coalesce(p_a,'') !~ '^[0-9a-f]{16}$' OR coalesce(p_b,'') !~ '^[0-9a-f]{16}$' THEN
    RETURN 64;
  END IF;
  a := ('x' || p_a)::bit(64);
  b := ('x' || p_b)::bit(64);
  FOR i IN 1..64 LOOP
    IF substring(a from i for 1) <> substring(b from i for 1) THEN d := d + 1; END IF;
  END LOOP;
  RETURN d;
END $$;

-- Checagem antes do upload: repetida não sobe arquivo nem gasta nada.
CREATE OR REPLACE FUNCTION public.check_exam_file_duplicate(
  p_file_hash TEXT DEFAULT '', p_image_dhash TEXT DEFAULT '',
  p_text_hash TEXT DEFAULT '', p_extracted_text TEXT DEFAULT '')
RETURNS TABLE(is_duplicate BOOLEAN, reason TEXT)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE v_norm TEXT;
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
  IF coalesce(p_image_dhash,'') <> '' AND EXISTS (
    SELECT 1 FROM public.exam_submission_files f
    WHERE f.image_dhash <> '' AND f.status <> 'duplicada'
      AND public.exam_dhash_distance(f.image_dhash, p_image_dhash) <= 5) THEN
    RETURN QUERY SELECT true, 'foto igual ou quase igual ja enviada'; RETURN;
  END IF;
  v_norm := public.question_bank_normalize(left(coalesce(p_extracted_text,''), 4000));
  IF char_length(v_norm) >= 40 AND EXISTS (
    SELECT 1 FROM public.questions q
    WHERE q.duplicate_of IS NULL
      AND similarity(q.normalized_statement, v_norm) >= 0.85) THEN
    RETURN QUERY SELECT true, 'questao ja esta no banco'; RETURN;
  END IF;
  RETURN QUERY SELECT false, '';
END $$;
REVOKE ALL ON FUNCTION public.check_exam_file_duplicate(TEXT,TEXT,TEXT,TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.check_exam_file_duplicate(TEXT,TEXT,TEXT,TEXT) TO authenticated;

-- Cria o envio e os arquivos numa transação, rechecando duplicada no
-- servidor (corrida entre dois alunos: a segunda vira duplicada).
CREATE OR REPLACE FUNCTION public.create_exam_submission(
  p_subject TEXT, p_institution TEXT, p_course TEXT,
  p_exam_year INTEGER, p_notes TEXT, p_files JSONB)
RETURNS TABLE(submission_id UUID, total INTEGER, novas INTEGER, duplicadas INTEGER)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_sub UUID; item JSONB; v_dup RECORD; v_total INTEGER := 0;
  v_new INTEGER := 0; v_dup_count INTEGER := 0; v_status TEXT; v_reason TEXT;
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
    v_status := CASE WHEN v_dup.is_duplicate THEN 'duplicada' ELSE 'pendente' END;
    v_reason := CASE WHEN v_dup.is_duplicate THEN v_dup.reason ELSE '' END;
    IF v_dup.is_duplicate THEN v_dup_count := v_dup_count + 1;
    ELSE v_new := v_new + 1; END IF;
    INSERT INTO public.exam_submission_files(
      submission_id, user_id, storage_path, file_name, mime_type, file_size,
      file_hash, image_dhash, text_hash, extracted_text, status, duplicate_reason)
    VALUES (v_sub, auth.uid(),
      CASE WHEN v_dup.is_duplicate THEN '' ELSE coalesce(item->>'storage_path','') END,
      left(coalesce(item->>'file_name',''), 200),
      left(coalesce(item->>'mime_type',''), 100),
      greatest(0, coalesce((item->>'file_size')::bigint, 0)),
      left(coalesce(item->>'file_hash',''), 128),
      left(lower(coalesce(item->>'image_dhash','')), 16),
      left(coalesce(item->>'text_hash',''), 128),
      left(coalesce(item->>'extracted_text',''), 8000),
      v_status, v_reason);
  END LOOP;
  RETURN QUERY SELECT v_sub, v_total, v_new, v_dup_count;
END $$;
REVOKE ALL ON FUNCTION public.create_exam_submission(TEXT,TEXT,TEXT,INTEGER,TEXT,JSONB) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.create_exam_submission(TEXT,TEXT,TEXT,INTEGER,TEXT,JSONB) TO authenticated;

-- Status do aluno: cada envio com contagem e pontos já ganhos.
CREATE OR REPLACE FUNCTION public.my_exam_submissions(p_limit INTEGER DEFAULT 20)
RETURNS TABLE(id UUID, subject TEXT, institution TEXT, course TEXT,
  exam_year INTEGER, notes TEXT, created_at TIMESTAMPTZ,
  total BIGINT, pendentes BIGINT, aprovadas BIGINT, duplicadas BIGINT,
  rejeitadas BIGINT, points BIGINT)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT s.id, s.subject, s.institution, s.course, s.exam_year, s.notes,
    s.created_at, count(f.id),
    count(f.id) FILTER (WHERE f.status='pendente'),
    count(f.id) FILTER (WHERE f.status='aprovada'),
    count(f.id) FILTER (WHERE f.status='duplicada'),
    count(f.id) FILTER (WHERE f.status='rejeitada'),
    coalesce(sum(f.points_awarded),0)
  FROM public.exam_submissions s
  LEFT JOIN public.exam_submission_files f ON f.submission_id = s.id
  WHERE s.user_id = auth.uid()
  GROUP BY s.id
  ORDER BY s.created_at DESC
  LIMIT greatest(1, least(coalesce(p_limit,20), 50))
$$;
REVOKE ALL ON FUNCTION public.my_exam_submissions(INTEGER) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.my_exam_submissions(INTEGER) TO authenticated;

-- Fila do admin/editor, mais antiga primeiro.
CREATE OR REPLACE FUNCTION public.exam_submission_queue(
  p_status TEXT DEFAULT 'pendente', p_search TEXT DEFAULT NULL,
  p_limit INTEGER DEFAULT 50)
RETURNS TABLE(id UUID, submission_id UUID, user_id UUID, student_name TEXT,
  subject TEXT, institution TEXT, course TEXT, exam_year INTEGER,
  storage_path TEXT, file_name TEXT, mime_type TEXT, file_size BIGINT,
  extracted_text TEXT, status TEXT, duplicate_reason TEXT,
  statement TEXT, options TEXT[], correct_index INTEGER, explanation TEXT,
  topic TEXT, difficulty TEXT, points_awarded INTEGER,
  approved_question_id UUID, review_notes TEXT, created_at TIMESTAMPTZ)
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
    f.approved_question_id, f.review_notes, f.created_at
  FROM public.exam_submission_files f
  JOIN public.exam_submissions s ON s.id = f.submission_id
  LEFT JOIN public.profiles p ON p.id = f.user_id
  WHERE (coalesce(p_status,'pendente') = 'todas' OR f.status = p_status)
    AND (nullif(trim(coalesce(p_search,'')),'') IS NULL
      OR public.question_bank_normalize(s.subject || ' ' || s.institution || ' ' || f.file_name)
         LIKE '%' || public.question_bank_normalize(p_search) || '%')
  ORDER BY f.created_at ASC
  LIMIT greatest(1, least(coalesce(p_limit,50), 100));
END $$;
REVOKE ALL ON FUNCTION public.exam_submission_queue(TEXT,TEXT,INTEGER) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.exam_submission_queue(TEXT,TEXT,INTEGER) TO authenticated;

-- Admin salva a transcrição conferida antes de aprovar.
CREATE OR REPLACE FUNCTION public.save_exam_file_transcription(
  p_id UUID, p_statement TEXT, p_options TEXT[], p_correct_index INTEGER,
  p_explanation TEXT DEFAULT '', p_topic TEXT DEFAULT '',
  p_difficulty TEXT DEFAULT 'media')
RETURNS BOOLEAN LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE n INTEGER;
BEGIN
  IF NOT public.is_app_admin() THEN RAISE EXCEPTION 'acesso restrito ao admin/editor'; END IF;
  UPDATE public.exam_submission_files SET
    statement = trim(coalesce(p_statement,'')),
    options = coalesce(p_options, ARRAY[]::TEXT[]),
    correct_index = greatest(0, coalesce(p_correct_index,0)),
    explanation = left(coalesce(p_explanation,''), 2000),
    topic = trim(coalesce(p_topic,'')),
    difficulty = CASE WHEN p_difficulty IN ('facil','media','dificil')
                      THEN p_difficulty ELSE 'media' END
  WHERE id = p_id AND status = 'pendente';
  GET DIAGNOSTICS n = ROW_COUNT;
  RETURN n > 0;
END $$;
REVOKE ALL ON FUNCTION public.save_exam_file_transcription(UUID,TEXT,TEXT[],INTEGER,TEXT,TEXT,TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.save_exam_file_transcription(UUID,TEXT,TEXT[],INTEGER,TEXT,TEXT,TEXT) TO authenticated;

-- Pontos da prova aprovada no mesmo saldo da Comunidade.
-- Ledger passa a aceitar arquivo aprovado sem resposta associada.
ALTER TABLE public.community_points_settings
  ADD COLUMN IF NOT EXISTS exam_submission_points INTEGER NOT NULL DEFAULT 10
  CHECK (exam_submission_points >= 0);
ALTER TABLE public.community_points_ledger
  ALTER COLUMN answer_id DROP NOT NULL,
  ADD COLUMN IF NOT EXISTS exam_file_id UUID
    REFERENCES public.exam_submission_files(id) ON DELETE CASCADE;
ALTER TABLE public.community_points_ledger
  DROP CONSTRAINT IF EXISTS community_points_ledger_kind_check;
ALTER TABLE public.community_points_ledger
  ADD CONSTRAINT community_points_ledger_kind_check
  CHECK (kind IN ('answer','accepted','trust','mission','exam_submission'));
CREATE UNIQUE INDEX IF NOT EXISTS uq_community_points_exam_file
  ON public.community_points_ledger(exam_file_id)
  WHERE kind = 'exam_submission';

-- Saldo: mesma regra da migration 13 (autorresposta fora, palpite do
-- duelo dentro) + prova aprovada nova. Só conta enquanto aprovada.
CREATE OR REPLACE FUNCTION public.community_points_balance(p_user UUID)
RETURNS INTEGER LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT
    coalesce((
      SELECT sum(l.points)
      FROM public.community_points_ledger l
      LEFT JOIN public.community_answers a ON a.id = l.answer_id
      LEFT JOIN public.community_questions q ON q.id = a.question_id
      LEFT JOIN public.exam_submission_files ef ON ef.id = l.exam_file_id
      WHERE l.user_id = p_user
        AND (
          (l.kind = 'exam_submission' AND ef.status = 'aprovada'
            AND ef.approved_question_id IS NOT NULL)
          OR (l.kind IN ('answer','mission','accepted','trust')
            AND a.id IS NOT NULL AND a.user_id <> q.user_id
            AND NOT EXISTS (SELECT 1 FROM public.community_reports r
                            WHERE r.answer_id = l.answer_id)
            AND (
              (l.kind IN ('answer','mission')
                AND char_length(trim(a.body)) >=
                  (SELECT min_answer_chars FROM public.community_points_settings WHERE id = 1))
              OR (l.kind = 'accepted' AND q.accepted_answer_id = l.answer_id)
              OR (l.kind = 'trust' AND l.source_user_id <> a.user_id AND EXISTS (
                SELECT 1 FROM public.community_answer_votes v
                WHERE v.answer_id = l.answer_id AND v.user_id = l.source_user_id AND v.trust))
            ))
        )
    ), 0)
    - coalesce((SELECT sum(points_spent) FROM public.community_points_redemptions
                WHERE user_id = p_user), 0)
    + coalesce((SELECT sum(CASE WHEN b.status IN ('open','lost') THEN -b.stake
                                 WHEN b.status = 'won' THEN b.payout_points - b.stake
                                 ELSE 0 END)
                FROM public.duel_point_bets b WHERE b.user_id = p_user), 0)
$$;

CREATE OR REPLACE FUNCTION public.award_exam_submission_points(p_file UUID)
RETURNS INTEGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  cfg public.community_points_settings%ROWTYPE;
  f public.exam_submission_files%ROWTYPE;
  amount INTEGER;
BEGIN
  SELECT * INTO cfg FROM public.community_points_settings WHERE id = 1;
  SELECT * INTO f FROM public.exam_submission_files WHERE id = p_file;
  IF NOT FOUND OR f.status <> 'aprovada' OR f.approved_question_id IS NULL THEN
    RETURN 0;
  END IF;
  amount := least(cfg.exam_submission_points,
    cfg.balance_cap - public.community_points_balance(f.user_id),
    cfg.daily_cap - public.community_points_daily_earned(f.user_id));
  IF amount <= 0 THEN RETURN 0; END IF;
  INSERT INTO public.community_points_ledger(user_id, answer_id, exam_file_id, kind, points)
  VALUES (f.user_id, NULL, f.id, 'exam_submission', amount)
  ON CONFLICT DO NOTHING;
  IF NOT FOUND THEN RETURN 0; END IF;
  UPDATE public.exam_submission_files SET points_awarded = amount WHERE id = f.id;
  RETURN amount;
END $$;
REVOKE ALL ON FUNCTION public.award_exam_submission_points(UUID) FROM PUBLIC, anon, authenticated;

-- Revisão em lote: aprovar cria a questão no banco (quiz-coleção por
-- matéria/faculdade, público para entrar em prova/duelo/banco),
-- rejeitar e duplicada só marcam. Aprovar exige transcrição completa
-- e questão ainda não existente: duplicada não rende ponto.
CREATE OR REPLACE FUNCTION public.bulk_review_exam_files(
  p_ids UUID[], p_action TEXT, p_notes TEXT DEFAULT NULL)
RETURNS TABLE(processed INTEGER, approved INTEGER, points INTEGER, skipped INTEGER)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  f RECORD; v_quiz UUID; v_question UUID; v_pts INTEGER;
  n_done INTEGER := 0; n_approved INTEGER := 0; n_points INTEGER := 0; n_skipped INTEGER := 0;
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
         OR f.correct_index >= cardinality(f.options)
         OR EXISTS (SELECT 1 FROM public.questions q
                    WHERE q.content_hash = public.question_bank_content_hash(f.statement, f.options)
                      AND q.duplicate_of IS NULL) THEN
        n_skipped := n_skipped + 1;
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
        answer_status, review_status, reviewed_by, reviewed_at)
      VALUES (v_quiz, trim(f.statement), f.options, f.correct_index,
        f.explanation, f.subject, f.topic, ARRAY['faculdade'], 'faculdade',
        f.institution, f.exam_year, f.difficulty, 'aluno',
        'Enviada pelo aluno pelo Mandar prova', 'conferida', 'aprovada',
        auth.uid(), now())
      RETURNING id INTO v_question;
      UPDATE public.exam_submission_files SET status='aprovada',
        approved_question_id=v_question, reviewed_by=auth.uid(),
        reviewed_at=now(), review_notes=coalesce(nullif(trim(p_notes),''), review_notes)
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
  RETURN QUERY SELECT n_done, n_approved, n_points, n_skipped;
END $$;
REVOKE ALL ON FUNCTION public.bulk_review_exam_files(UUID[],TEXT,TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.bulk_review_exam_files(UUID[],TEXT,TEXT) TO authenticated;

NOTIFY pgrst, 'reload schema';
