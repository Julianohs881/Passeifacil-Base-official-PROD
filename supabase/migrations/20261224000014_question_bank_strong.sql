-- Banco de questões forte (homologação): um banco só para Faculdade,
-- ENEM, Concursos e Escola, filtrado por produto. Etiquetas completas,
-- detector de duplicada, fila de revisão em lote, qualidade pelo uso e
-- reclamação de gabarito. Sem IA. Aplicar SÓ no Supabase de homologação
-- (ref gshegbecgsalstsebqjq) nesta etapa. Produção não.

CREATE EXTENSION IF NOT EXISTS pg_trgm;

-- Etiquetas e estado de revisão na própria questão.
ALTER TABLE public.questions
  ADD COLUMN IF NOT EXISTS subject TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS topic TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS product_lines TEXT[] NOT NULL DEFAULT ARRAY['faculdade'],
  ADD COLUMN IF NOT EXISTS education_level TEXT NOT NULL DEFAULT 'faculdade',
  ADD COLUMN IF NOT EXISTS institution TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS exam_board TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS exam_year INTEGER,
  ADD COLUMN IF NOT EXISTS difficulty TEXT NOT NULL DEFAULT 'media',
  ADD COLUMN IF NOT EXISTS source_type TEXT NOT NULL DEFAULT 'comunidade',
  ADD COLUMN IF NOT EXISTS source_detail TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS answer_status TEXT NOT NULL DEFAULT 'pendente',
  ADD COLUMN IF NOT EXISTS review_status TEXT NOT NULL DEFAULT 'pendente',
  ADD COLUMN IF NOT EXISTS duplicate_of UUID REFERENCES public.questions(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS content_hash TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS normalized_statement TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS quality_score NUMERIC(5,2) NOT NULL DEFAULT 50,
  ADD COLUMN IF NOT EXISTS report_count INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS usage_attempts INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS usage_correct INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS reviewed_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS reviewed_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS review_notes TEXT NOT NULL DEFAULT '';

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname='questions_product_lines_check') THEN
    ALTER TABLE public.questions ADD CONSTRAINT questions_product_lines_check
      CHECK (product_lines <@ ARRAY['faculdade','enem','concursos','escola'] AND cardinality(product_lines) > 0);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname='questions_education_level_check') THEN
    ALTER TABLE public.questions ADD CONSTRAINT questions_education_level_check
      CHECK (education_level IN ('faculdade','enem','concursos','escola','geral'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname='questions_difficulty_check') THEN
    ALTER TABLE public.questions ADD CONSTRAINT questions_difficulty_check
      CHECK (difficulty IN ('facil','media','dificil'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname='questions_source_type_check') THEN
    ALTER TABLE public.questions ADD CONSTRAINT questions_source_type_check
      CHECK (source_type IN ('comunidade','aluno','grupo','prova_oficial','importacao','manual','outro'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname='questions_answer_status_check') THEN
    ALTER TABLE public.questions ADD CONSTRAINT questions_answer_status_check
      CHECK (answer_status IN ('pendente','conferida','duvidosa','errada'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname='questions_review_status_check') THEN
    ALTER TABLE public.questions ADD CONSTRAINT questions_review_status_check
      CHECK (review_status IN ('pendente','aprovada','rejeitada','duplicada'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname='questions_exam_year_check') THEN
    ALTER TABLE public.questions ADD CONSTRAINT questions_exam_year_check
      CHECK (exam_year IS NULL OR exam_year BETWEEN 1990 AND 2100);
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_questions_bank_product_subject
  ON public.questions(subject, review_status, answer_status);
CREATE INDEX IF NOT EXISTS idx_questions_bank_products
  ON public.questions USING GIN(product_lines);
CREATE INDEX IF NOT EXISTS idx_questions_bank_hash
  ON public.questions(content_hash) WHERE content_hash <> '';
CREATE INDEX IF NOT EXISTS idx_questions_bank_review_queue
  ON public.questions(review_status, answer_status, report_count DESC, quality_score ASC);
CREATE INDEX IF NOT EXISTS idx_questions_bank_normalized_trgm
  ON public.questions USING GIN(normalized_statement gin_trgm_ops);

-- Normalização sem acento/caixa/pontuação para duplicada exata e parecida.
CREATE OR REPLACE FUNCTION public.question_bank_normalize(p_text TEXT)
RETURNS TEXT LANGUAGE sql IMMUTABLE AS $$
  SELECT trim(regexp_replace(
    regexp_replace(
      translate(lower(coalesce(p_text,'')),
        'áàâãäéèêëíìîïóòôõöúùûüçñ',
        'aaaaaeeeeiiiiooooouuuucn'),
      '[^a-z0-9 ]',' ','g'),
    '\s+',' ','g'))
$$;

CREATE OR REPLACE FUNCTION public.question_bank_content_hash(p_statement TEXT, p_options TEXT[])
RETURNS TEXT LANGUAGE sql IMMUTABLE AS $$
  SELECT md5(
    public.question_bank_normalize(p_statement) || '|' ||
    coalesce((SELECT string_agg(public.question_bank_normalize(o), '|' ORDER BY ord)
              FROM unnest(coalesce(p_options, ARRAY[]::TEXT[])) WITH ORDINALITY AS x(o,ord)), '')
  )
$$;

-- Toda questão nova/editada já nasce etiquetada pelo quiz e com hash.
-- Duplicada exata aponta para a mais antiga e sai da fila/duelo.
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
  BEFORE INSERT OR UPDATE OF statement, options, quiz_id
  ON public.questions FOR EACH ROW EXECUTE FUNCTION public.question_bank_before_write();

-- Backfill do banco atual: matéria/faculdade do quiz, produto faculdade,
-- hash e duplicadas exatas. Gabarito antigo entra como pendente de revisão,
-- sem apagar nem esconder a questão do quiz onde ela já está.
UPDATE public.questions q SET
  subject = CASE WHEN trim(q.subject)='' THEN coalesce(nullif(trim(z.course),''), z.title, '') ELSE q.subject END,
  institution = CASE WHEN trim(q.institution)='' THEN coalesce(z.faculty,'') ELSE q.institution END,
  normalized_statement = public.question_bank_normalize(q.statement),
  content_hash = public.question_bank_content_hash(q.statement, q.options)
FROM public.quizzes z WHERE z.id = q.quiz_id;

WITH ranked AS (
  SELECT id, first_value(id) OVER (PARTITION BY content_hash ORDER BY created_at ASC, id ASC) AS canonical_id,
         row_number() OVER (PARTITION BY content_hash ORDER BY created_at ASC, id ASC) AS rn
  FROM public.questions WHERE content_hash <> ''
)
UPDATE public.questions q SET duplicate_of = r.canonical_id, review_status = 'duplicada'
FROM ranked r WHERE r.id = q.id AND r.rn > 1 AND q.duplicate_of IS NULL;

-- Reclamação do aluno: gabarito errado, enunciado, confusa, duplicada.
CREATE TABLE IF NOT EXISTS public.question_reports (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  question_id UUID NOT NULL REFERENCES public.questions(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  reason TEXT NOT NULL CHECK (reason IN ('gabarito_errado','enunciado','confusa','duplicada','outro')),
  details TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'aberta' CHECK (status IN ('aberta','resolvida','ignorada')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  resolved_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  resolved_at TIMESTAMPTZ,
  UNIQUE(question_id, user_id, reason)
);
CREATE INDEX IF NOT EXISTS idx_question_reports_queue
  ON public.question_reports(status, created_at DESC);
ALTER TABLE public.question_reports ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Aluno ve a propria reclamacao" ON public.question_reports;
CREATE POLICY "Aluno ve a propria reclamacao" ON public.question_reports
  FOR SELECT USING (auth.uid() = user_id OR public.is_app_admin());
DROP POLICY IF EXISTS "Aluno reclama de questao" ON public.question_reports;
CREATE POLICY "Aluno reclama de questao" ON public.question_reports
  FOR INSERT WITH CHECK (auth.uid() = user_id);

CREATE TABLE IF NOT EXISTS public.question_review_log (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  question_id UUID NOT NULL REFERENCES public.questions(id) ON DELETE CASCADE,
  actor_id UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  action TEXT NOT NULL,
  details JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_question_review_log_question
  ON public.question_review_log(question_id, created_at DESC);
ALTER TABLE public.question_review_log ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Admin ve log revisao questoes" ON public.question_review_log;
CREATE POLICY "Admin ve log revisao questoes" ON public.question_review_log
  FOR SELECT USING (public.is_app_admin());

-- Qualidade pelo uso: tentativas cronometradas/duelo + respostas salvas.
-- Nota 0-100: base pelo gabarito, uso saudável sobe, reclamação derruba.
-- Acerto muito baixo com uso alto ou 3+ reclamações vira duvidosa.
CREATE OR REPLACE FUNCTION public.refresh_question_quality(p_question_id UUID DEFAULT NULL)
RETURNS INTEGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE n INTEGER;
BEGIN
  WITH usage AS (
    SELECT q.id,
      (SELECT count(*) FROM public.quiz_attempt_answers aa WHERE aa.question_id=q.id)
      + (SELECT count(*) FROM public.quiz_answers a WHERE a.question_id=q.id) AS attempts,
      (SELECT count(*) FROM public.quiz_attempt_answers aa WHERE aa.question_id=q.id AND aa.is_correct)
      + (SELECT count(*) FROM public.quiz_answers a WHERE a.question_id=q.id AND a.is_correct) AS correct,
      (SELECT count(*) FROM public.question_reports r WHERE r.question_id=q.id AND r.status='aberta') AS reports
    FROM public.questions q
    WHERE p_question_id IS NULL OR q.id = p_question_id
  )
  UPDATE public.questions q SET
    usage_attempts = u.attempts,
    usage_correct = u.correct,
    report_count = u.reports,
    quality_score = greatest(0, least(100,
      CASE q.answer_status WHEN 'conferida' THEN 80 WHEN 'pendente' THEN 55 WHEN 'duvidosa' THEN 30 ELSE 5 END
      + CASE WHEN u.attempts >= 20 THEN 10 WHEN u.attempts >= 5 THEN 5 ELSE 0 END
      - least(45, u.reports * 15)
      - CASE WHEN u.attempts >= 20 AND u.correct::numeric / nullif(u.attempts,0) < 0.15 THEN 20 ELSE 0 END
    )),
    answer_status = CASE
      WHEN q.answer_status IN ('conferida','pendente')
       AND (u.reports >= 3 OR (u.attempts >= 20 AND u.correct::numeric / nullif(u.attempts,0) < 0.15))
      THEN 'duvidosa' ELSE q.answer_status END,
    review_status = CASE
      WHEN q.review_status = 'aprovada'
       AND (u.reports >= 3 OR (u.attempts >= 20 AND u.correct::numeric / nullif(u.attempts,0) < 0.15))
      THEN 'pendente' ELSE q.review_status END
  FROM usage u WHERE u.id = q.id;
  GET DIAGNOSTICS n = ROW_COUNT;
  RETURN n;
END $$;
REVOKE ALL ON FUNCTION public.refresh_question_quality(UUID) FROM PUBLIC, anon, authenticated;
SELECT public.refresh_question_quality(NULL);

CREATE OR REPLACE FUNCTION public.report_question(p_question_id UUID, p_reason TEXT, p_details TEXT DEFAULT '')
RETURNS TABLE(report_count INTEGER, answer_status TEXT)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'login necessario'; END IF;
  IF p_reason NOT IN ('gabarito_errado','enunciado','confusa','duplicada','outro') THEN
    RAISE EXCEPTION 'motivo invalido';
  END IF;
  INSERT INTO public.question_reports(question_id, user_id, reason, details)
  VALUES (p_question_id, auth.uid(), p_reason, left(coalesce(p_details,''), 500))
  ON CONFLICT (question_id, user_id, reason)
  DO UPDATE SET details = EXCLUDED.details, status = 'aberta', resolved_by = NULL, resolved_at = NULL;
  PERFORM public.refresh_question_quality(p_question_id);
  RETURN QUERY SELECT q.report_count, q.answer_status FROM public.questions q WHERE q.id = p_question_id;
END $$;
REVOKE ALL ON FUNCTION public.report_question(UUID,TEXT,TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.report_question(UUID,TEXT,TEXT) TO authenticated;

-- Busca no banco único por produto. Faculdade segue Premium; os outros
-- produtos nascem filtrando o mesmo banco para aluno logado.
CREATE OR REPLACE FUNCTION public.search_question_bank(
  p_product TEXT DEFAULT 'faculdade', p_subject TEXT DEFAULT NULL,
  p_topic TEXT DEFAULT NULL, p_difficulty TEXT DEFAULT NULL,
  p_institution TEXT DEFAULT NULL, p_exam_board TEXT DEFAULT NULL,
  p_exam_year INTEGER DEFAULT NULL, p_search TEXT DEFAULT NULL,
  p_limit INTEGER DEFAULT 20, p_offset INTEGER DEFAULT 0)
RETURNS TABLE(id UUID, quiz_id UUID, quiz_title TEXT, statement TEXT, options TEXT[],
  image_url TEXT, subject TEXT, topic TEXT, product_lines TEXT[], education_level TEXT,
  institution TEXT, exam_board TEXT, exam_year INTEGER, difficulty TEXT,
  source_type TEXT, source_detail TEXT, answer_status TEXT, quality_score NUMERIC,
  usage_attempts INTEGER, usage_correct INTEGER, report_count INTEGER)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'login necessario'; END IF;
  IF coalesce(p_product,'faculdade') = 'faculdade'
     AND NOT public.duel_user_is_premium(auth.uid()) THEN
    RAISE EXCEPTION 'premium necessario para banco faculdade';
  END IF;
  RETURN QUERY
  SELECT q.id, q.quiz_id, z.title, q.statement, q.options, q.image_url,
    q.subject, q.topic, q.product_lines, q.education_level, q.institution,
    q.exam_board, q.exam_year, q.difficulty, q.source_type, q.source_detail,
    q.answer_status, q.quality_score, q.usage_attempts, q.usage_correct, q.report_count
  FROM public.questions q JOIN public.quizzes z ON z.id = q.quiz_id
  WHERE coalesce(p_product,'faculdade') = ANY(q.product_lines)
    AND q.duplicate_of IS NULL
    AND q.review_status <> 'rejeitada'
    AND q.answer_status <> 'errada'
    AND (z.visibility = 'public' OR z.user_id = auth.uid() OR public.is_app_admin())
    AND (nullif(trim(coalesce(p_subject,'')),'') IS NULL OR public.question_bank_normalize(q.subject) LIKE '%' || public.question_bank_normalize(p_subject) || '%')
    AND (nullif(trim(coalesce(p_topic,'')),'') IS NULL OR public.question_bank_normalize(q.topic) LIKE '%' || public.question_bank_normalize(p_topic) || '%')
    AND (nullif(trim(coalesce(p_difficulty,'')),'') IS NULL OR q.difficulty = p_difficulty)
    AND (nullif(trim(coalesce(p_institution,'')),'') IS NULL OR public.question_bank_normalize(q.institution) LIKE '%' || public.question_bank_normalize(p_institution) || '%')
    AND (nullif(trim(coalesce(p_exam_board,'')),'') IS NULL OR public.question_bank_normalize(q.exam_board) LIKE '%' || public.question_bank_normalize(p_exam_board) || '%')
    AND (p_exam_year IS NULL OR q.exam_year = p_exam_year)
    AND (nullif(trim(coalesce(p_search,'')),'') IS NULL
      OR q.normalized_statement LIKE '%' || public.question_bank_normalize(p_search) || '%'
      OR public.question_bank_normalize(q.subject || ' ' || q.topic || ' ' || q.institution || ' ' || q.exam_board)
         LIKE '%' || public.question_bank_normalize(p_search) || '%')
  ORDER BY CASE q.answer_status WHEN 'conferida' THEN 0 WHEN 'pendente' THEN 1 ELSE 2 END,
           q.quality_score DESC, q.usage_attempts DESC, q.created_at DESC
  LIMIT greatest(1, least(coalesce(p_limit,20), 50))
  OFFSET greatest(0, coalesce(p_offset,0));
END $$;
REVOKE ALL ON FUNCTION public.search_question_bank(TEXT,TEXT,TEXT,TEXT,TEXT,TEXT,INTEGER,TEXT,INTEGER,INTEGER) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.search_question_bank(TEXT,TEXT,TEXT,TEXT,TEXT,TEXT,INTEGER,TEXT,INTEGER,INTEGER) TO authenticated;

CREATE OR REPLACE FUNCTION public.check_question_bank_answer(p_question_id UUID, p_selected_option INTEGER)
RETURNS TABLE(is_correct BOOLEAN, correct_index INTEGER, explanation TEXT)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE q public.questions%ROWTYPE; v_product TEXT;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'login necessario'; END IF;
  SELECT * INTO q FROM public.questions WHERE id = p_question_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'questao nao encontrada'; END IF;
  IF 'faculdade' = ANY(q.product_lines) AND cardinality(q.product_lines) = 1
     AND NOT public.duel_user_is_premium(auth.uid()) THEN
    RAISE EXCEPTION 'premium necessario para banco faculdade';
  END IF;
  RETURN QUERY SELECT p_selected_option = q.correct_index, q.correct_index, q.explanation;
END $$;
REVOKE ALL ON FUNCTION public.check_question_bank_answer(UUID,INTEGER) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.check_question_bank_answer(UUID,INTEGER) TO authenticated;

CREATE OR REPLACE FUNCTION public.question_bank_facets(p_product TEXT DEFAULT 'faculdade')
RETURNS TABLE(kind TEXT, value TEXT, total BIGINT)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'login necessario'; END IF;
  RETURN QUERY
  SELECT 'subject', q.subject, count(*) FROM public.questions q
   WHERE coalesce(p_product,'faculdade') = ANY(q.product_lines) AND q.subject <> '' AND q.duplicate_of IS NULL
   GROUP BY q.subject
  UNION ALL
  SELECT 'topic', q.topic, count(*) FROM public.questions q
   WHERE coalesce(p_product,'faculdade') = ANY(q.product_lines) AND q.topic <> '' AND q.duplicate_of IS NULL
   GROUP BY q.topic
  UNION ALL
  SELECT 'institution', q.institution, count(*) FROM public.questions q
   WHERE coalesce(p_product,'faculdade') = ANY(q.product_lines) AND q.institution <> '' AND q.duplicate_of IS NULL
   GROUP BY q.institution
  UNION ALL
  SELECT 'exam_board', q.exam_board, count(*) FROM public.questions q
   WHERE coalesce(p_product,'faculdade') = ANY(q.product_lines) AND q.exam_board <> '' AND q.duplicate_of IS NULL
   GROUP BY q.exam_board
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

-- Fila de revisão do admin/editor: pendente, duvidosa, reclamada e duplicada primeiro.
CREATE OR REPLACE FUNCTION public.question_bank_review_queue(
  p_product TEXT DEFAULT NULL, p_subject TEXT DEFAULT NULL,
  p_status TEXT DEFAULT 'pendente', p_search TEXT DEFAULT NULL,
  p_limit INTEGER DEFAULT 30, p_offset INTEGER DEFAULT 0)
RETURNS TABLE(id UUID, quiz_id UUID, quiz_title TEXT, statement TEXT, options TEXT[],
  correct_index INTEGER, explanation TEXT, image_url TEXT, subject TEXT, topic TEXT,
  product_lines TEXT[], education_level TEXT, institution TEXT, exam_board TEXT,
  exam_year INTEGER, difficulty TEXT, source_type TEXT, source_detail TEXT,
  answer_status TEXT, review_status TEXT, duplicate_of UUID, duplicate_candidates BIGINT,
  quality_score NUMERIC, usage_attempts INTEGER, usage_correct INTEGER,
  report_count INTEGER, review_notes TEXT, created_at TIMESTAMPTZ)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT public.is_app_admin() THEN RAISE EXCEPTION 'acesso restrito ao admin/editor'; END IF;
  RETURN QUERY
  SELECT q.id, q.quiz_id, z.title, q.statement, q.options, q.correct_index,
    q.explanation, q.image_url, q.subject, q.topic, q.product_lines,
    q.education_level, q.institution, q.exam_board, q.exam_year, q.difficulty,
    q.source_type, q.source_detail, q.answer_status, q.review_status, q.duplicate_of,
    (SELECT count(*) FROM public.questions d
      WHERE d.id <> q.id AND d.duplicate_of IS NULL
        AND (d.content_hash = q.content_hash
          OR similarity(d.normalized_statement, q.normalized_statement) >= 0.72)),
    q.quality_score, q.usage_attempts, q.usage_correct, q.report_count,
    q.review_notes, q.created_at
  FROM public.questions q JOIN public.quizzes z ON z.id = q.quiz_id
  WHERE (nullif(trim(coalesce(p_product,'')),'') IS NULL OR p_product = ANY(q.product_lines))
    AND (nullif(trim(coalesce(p_subject,'')),'') IS NULL OR public.question_bank_normalize(q.subject) LIKE '%' || public.question_bank_normalize(p_subject) || '%')
    AND (nullif(trim(coalesce(p_status,'')),'') IS NULL OR p_status = 'todas'
      OR q.review_status = p_status OR q.answer_status = p_status
      OR (p_status = 'reclamadas' AND q.report_count > 0))
    AND (nullif(trim(coalesce(p_search,'')),'') IS NULL
      OR q.normalized_statement LIKE '%' || public.question_bank_normalize(p_search) || '%'
      OR public.question_bank_normalize(q.subject || ' ' || q.topic || ' ' || z.title)
         LIKE '%' || public.question_bank_normalize(p_search) || '%')
  ORDER BY q.report_count DESC,
           CASE q.answer_status WHEN 'duvidosa' THEN 0 WHEN 'errada' THEN 1 WHEN 'pendente' THEN 2 ELSE 3 END,
           q.quality_score ASC, q.created_at ASC
  LIMIT greatest(1, least(coalesce(p_limit,30), 100))
  OFFSET greatest(0, coalesce(p_offset,0));
END $$;
REVOKE ALL ON FUNCTION public.question_bank_review_queue(TEXT,TEXT,TEXT,TEXT,INTEGER,INTEGER) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.question_bank_review_queue(TEXT,TEXT,TEXT,TEXT,INTEGER,INTEGER) TO authenticated;

CREATE OR REPLACE FUNCTION public.question_duplicate_candidates(p_question_id UUID)
RETURNS TABLE(id UUID, quiz_title TEXT, statement TEXT, subject TEXT, similarity_score REAL,
  exact_hash BOOLEAN, answer_status TEXT, review_status TEXT, created_at TIMESTAMPTZ)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE q public.questions%ROWTYPE;
BEGIN
  IF NOT public.is_app_admin() THEN RAISE EXCEPTION 'acesso restrito ao admin/editor'; END IF;
  SELECT * INTO q FROM public.questions WHERE questions.id = p_question_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'questao nao encontrada'; END IF;
  RETURN QUERY
  SELECT d.id, z.title, d.statement, d.subject,
    similarity(d.normalized_statement, q.normalized_statement),
    d.content_hash = q.content_hash, d.answer_status, d.review_status, d.created_at
  FROM public.questions d JOIN public.quizzes z ON z.id = d.quiz_id
  WHERE d.id <> q.id
    AND (d.content_hash = q.content_hash
      OR similarity(d.normalized_statement, q.normalized_statement) >= 0.62)
  ORDER BY exact_hash DESC, similarity_score DESC, d.created_at ASC
  LIMIT 20;
END $$;
REVOKE ALL ON FUNCTION public.question_duplicate_candidates(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.question_duplicate_candidates(UUID) TO authenticated;

-- Revisão em lote: aprovar, rejeitar, duvidosa, errada e etiquetar várias de uma vez.
CREATE OR REPLACE FUNCTION public.bulk_review_questions(
  p_ids UUID[], p_action TEXT, p_subject TEXT DEFAULT NULL, p_topic TEXT DEFAULT NULL,
  p_product_lines TEXT[] DEFAULT NULL, p_education_level TEXT DEFAULT NULL,
  p_institution TEXT DEFAULT NULL, p_exam_board TEXT DEFAULT NULL,
  p_exam_year INTEGER DEFAULT NULL, p_difficulty TEXT DEFAULT NULL,
  p_source_type TEXT DEFAULT NULL, p_source_detail TEXT DEFAULT NULL,
  p_notes TEXT DEFAULT NULL)
RETURNS INTEGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE n INTEGER;
BEGIN
  IF NOT public.is_app_admin() THEN RAISE EXCEPTION 'acesso restrito ao admin/editor'; END IF;
  IF p_action NOT IN ('aprovar','rejeitar','duvidosa','errada','etiquetar','reabrir') THEN
    RAISE EXCEPTION 'acao invalida';
  END IF;
  UPDATE public.questions q SET
    subject = coalesce(nullif(trim(p_subject),''), q.subject),
    topic = coalesce(nullif(trim(p_topic),''), q.topic),
    product_lines = coalesce(p_product_lines, q.product_lines),
    education_level = coalesce(nullif(trim(p_education_level),''), q.education_level),
    institution = coalesce(nullif(trim(p_institution),''), q.institution),
    exam_board = coalesce(nullif(trim(p_exam_board),''), q.exam_board),
    exam_year = coalesce(p_exam_year, q.exam_year),
    difficulty = coalesce(nullif(trim(p_difficulty),''), q.difficulty),
    source_type = coalesce(nullif(trim(p_source_type),''), q.source_type),
    source_detail = coalesce(nullif(trim(p_source_detail),''), q.source_detail),
    review_notes = coalesce(nullif(trim(p_notes),''), q.review_notes),
    answer_status = CASE p_action
      WHEN 'aprovar' THEN 'conferida' WHEN 'duvidosa' THEN 'duvidosa'
      WHEN 'errada' THEN 'errada' WHEN 'reabrir' THEN 'pendente' ELSE q.answer_status END,
    review_status = CASE p_action
      WHEN 'aprovar' THEN 'aprovada' WHEN 'rejeitar' THEN 'rejeitada'
      WHEN 'duvidosa' THEN 'pendente' WHEN 'errada' THEN 'pendente'
      WHEN 'reabrir' THEN 'pendente' ELSE q.review_status END,
    duplicate_of = CASE WHEN p_action = 'aprovar' THEN NULL ELSE q.duplicate_of END,
    reviewed_by = auth.uid(), reviewed_at = now()
  WHERE q.id = ANY(coalesce(p_ids, ARRAY[]::UUID[]));
  GET DIAGNOSTICS n = ROW_COUNT;
  INSERT INTO public.question_review_log(question_id, actor_id, action, details)
  SELECT unnest(coalesce(p_ids, ARRAY[]::UUID[])), auth.uid(), p_action,
         jsonb_build_object('subject',p_subject,'topic',p_topic,'product_lines',p_product_lines,
           'institution',p_institution,'exam_board',p_exam_board,'exam_year',p_exam_year,
           'difficulty',p_difficulty,'source_type',p_source_type,'notes',p_notes);
  IF p_action IN ('aprovar','rejeitar') THEN
    UPDATE public.question_reports SET status='resolvida', resolved_by=auth.uid(), resolved_at=now()
    WHERE question_id = ANY(coalesce(p_ids, ARRAY[]::UUID[])) AND status='aberta';
  END IF;
  PERFORM public.refresh_question_quality(x) FROM unnest(coalesce(p_ids, ARRAY[]::UUID[])) AS x;
  RETURN n;
END $$;
REVOKE ALL ON FUNCTION public.bulk_review_questions(UUID[],TEXT,TEXT,TEXT,TEXT[],TEXT,TEXT,TEXT,INTEGER,TEXT,TEXT,TEXT,TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.bulk_review_questions(UUID[],TEXT,TEXT,TEXT,TEXT[],TEXT,TEXT,TEXT,INTEGER,TEXT,TEXT,TEXT,TEXT) TO authenticated;

CREATE OR REPLACE FUNCTION public.mark_question_duplicates(p_canonical_id UUID, p_duplicate_ids UUID[])
RETURNS INTEGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE n INTEGER;
BEGIN
  IF NOT public.is_app_admin() THEN RAISE EXCEPTION 'acesso restrito ao admin/editor'; END IF;
  UPDATE public.questions SET duplicate_of = p_canonical_id, review_status='duplicada',
    reviewed_by=auth.uid(), reviewed_at=now()
  WHERE id = ANY(coalesce(p_duplicate_ids, ARRAY[]::UUID[])) AND id <> p_canonical_id;
  GET DIAGNOSTICS n = ROW_COUNT;
  INSERT INTO public.question_review_log(question_id, actor_id, action, details)
  SELECT unnest(coalesce(p_duplicate_ids, ARRAY[]::UUID[])), auth.uid(), 'duplicada',
         jsonb_build_object('canonical_id', p_canonical_id);
  RETURN n;
END $$;
REVOKE ALL ON FUNCTION public.mark_question_duplicates(UUID,UUID[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.mark_question_duplicates(UUID,UUID[]) TO authenticated;

CREATE OR REPLACE FUNCTION public.question_bank_stats()
RETURNS TABLE(product TEXT, total BIGINT, approved BIGINT, pending BIGINT,
  doubtful BIGINT, duplicates BIGINT, reported BIGINT, subjects BIGINT)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT public.is_app_admin() THEN RAISE EXCEPTION 'acesso restrito ao admin/editor'; END IF;
  RETURN QUERY
  SELECT p.product, count(q.id),
    count(q.id) FILTER (WHERE q.review_status='aprovada'),
    count(q.id) FILTER (WHERE q.review_status='pendente'),
    count(q.id) FILTER (WHERE q.answer_status='duvidosa'),
    count(q.id) FILTER (WHERE q.duplicate_of IS NOT NULL),
    count(q.id) FILTER (WHERE q.report_count > 0),
    count(DISTINCT nullif(q.subject,''))
  FROM unnest(ARRAY['faculdade','enem','concursos','escola']) AS p(product)
  LEFT JOIN public.questions q ON p.product = ANY(q.product_lines)
  GROUP BY p.product
  ORDER BY CASE p.product WHEN 'faculdade' THEN 0 WHEN 'enem' THEN 1 WHEN 'concursos' THEN 2 ELSE 3 END;
END $$;
REVOKE ALL ON FUNCTION public.question_bank_stats() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.question_bank_stats() TO authenticated;

-- Duelo só sorteia questão limpa do produto faculdade: duplicada,
-- rejeitada, gabarito errada/duvidosa ficam fora. Pendente antiga ainda
-- entra até a revisão andar, para não esvaziar o duelo de uma vez.
CREATE OR REPLACE FUNCTION public.pick_duel_questions(
  p_subject TEXT, p_creator UUID, p_opponent UUID,
  p_count INTEGER, p_exclude_duel UUID DEFAULT NULL)
RETURNS UUID[] LANGUAGE sql SECURITY DEFINER SET search_path = public AS $$
  WITH pool AS (
    SELECT q.id
    FROM public.questions q JOIN public.quizzes z ON z.id = q.quiz_id
    WHERE z.visibility = 'public'
      AND 'faculdade' = ANY(q.product_lines)
      AND q.duplicate_of IS NULL
      AND q.review_status <> 'rejeitada'
      AND q.answer_status NOT IN ('duvidosa','errada')
      AND (p_subject IS NULL OR p_subject = ''
        OR z.course ILIKE '%'||p_subject||'%'
        OR z.title ILIKE '%'||p_subject||'%'
        OR public.question_bank_normalize(q.subject) LIKE '%' || public.question_bank_normalize(p_subject) || '%'
        OR public.question_bank_normalize(q.topic) LIKE '%' || public.question_bank_normalize(p_subject) || '%')
    GROUP BY q.id
  ), ranked AS (
    SELECT p.id,
      row_number() OVER (
        ORDER BY greatest(
          coalesce(ch.last_seen, '-infinity'::timestamptz),
          coalesce(oh.last_seen, '-infinity'::timestamptz)) ASC,
          (coalesce(ch.seen_count,0) + coalesce(oh.seen_count,0)) ASC,
          random()) AS rn
    FROM pool p
    LEFT JOIN public.duel_question_history(p_creator, p_exclude_duel) ch ON ch.question_id = p.id
    LEFT JOIN public.duel_question_history(p_opponent, p_exclude_duel) oh
      ON p_opponent IS NOT NULL AND oh.question_id = p.id
  )
  SELECT array_agg(id ORDER BY rn) FROM ranked WHERE rn <= p_count
$$;
REVOKE ALL ON FUNCTION public.pick_duel_questions(TEXT,UUID,UUID,INTEGER,UUID)
  FROM PUBLIC, anon, authenticated;

NOTIFY pgrst, 'reload schema';
