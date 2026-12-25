-- Treino sorteado por matéria (homologação): aluno escolhe uma matéria
-- que já existe com questão aprovada e gera treino de 10 rápido ou 25 prova com questões do banco,
-- sem repetir o histórico dele. Quando o banco da matéria zera, volta
-- para as vistas há mais tempo, misturadas. Matéria nova só aparece no
-- treino depois da primeira questão aprovada na fila; envio com matéria
-- suspeita (nova/não reconhecida ou parecida com outra matéria) fica
-- marcado na fila de revisão. Sem IA. Aplicar SÓ na homologação
-- (ref gshegbecgsalstsebqjq), depois das migrations 13 a 16.

CREATE EXTENSION IF NOT EXISTS pg_trgm;

-- Sessão de treino: questões sorteadas ficam reservadas para o aluno,
-- então o próximo treino não repete nem se ele não terminar este.
CREATE TABLE IF NOT EXISTS public.subject_training_sessions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  subject_key TEXT NOT NULL,
  subject_label TEXT NOT NULL,
  requested_count INTEGER NOT NULL CHECK (requested_count IN (10, 25)),
  question_ids UUID[] NOT NULL DEFAULT ARRAY[]::UUID[],
  new_count INTEGER NOT NULL DEFAULT 0,
  repeated_count INTEGER NOT NULL DEFAULT 0,
  correct_count INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  finished_at TIMESTAMPTZ
);
-- Ajuste 10 rápido / 25 prova também em tabela já criada na homologação.
-- Sessão antiga de 20, se existir, fica preservada; novas só 10 ou 25 pela RPC.
ALTER TABLE public.subject_training_sessions
  DROP CONSTRAINT IF EXISTS subject_training_sessions_requested_count_check;
ALTER TABLE public.subject_training_sessions
  ADD CONSTRAINT subject_training_sessions_requested_count_check
  CHECK (requested_count IN (10, 20, 25));
CREATE INDEX IF NOT EXISTS idx_subject_training_user
  ON public.subject_training_sessions(user_id, subject_key, created_at DESC);

CREATE TABLE IF NOT EXISTS public.subject_training_answers (
  session_id UUID NOT NULL REFERENCES public.subject_training_sessions(id) ON DELETE CASCADE,
  question_id UUID NOT NULL REFERENCES public.questions(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  selected_option INTEGER NOT NULL CHECK (selected_option >= 0),
  is_correct BOOLEAN NOT NULL,
  answered_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (session_id, question_id)
);
CREATE INDEX IF NOT EXISTS idx_subject_training_answers_user
  ON public.subject_training_answers(user_id, question_id, answered_at DESC);

ALTER TABLE public.subject_training_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.subject_training_answers ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Aluno ve o proprio treino" ON public.subject_training_sessions;
CREATE POLICY "Aluno ve o proprio treino" ON public.subject_training_sessions
  FOR SELECT USING (auth.uid() = user_id OR public.is_app_admin());
DROP POLICY IF EXISTS "Aluno ve as proprias respostas de treino" ON public.subject_training_answers;
CREATE POLICY "Aluno ve as proprias respostas de treino" ON public.subject_training_answers
  FOR SELECT USING (auth.uid() = user_id OR public.is_app_admin());
-- Sem INSERT/UPDATE direto: sortear e responder passam pelas RPCs.

-- Pool do treino: só questão aprovada, gabarito conferido, sem duplicada,
-- produto faculdade, em prova pública (ou do próprio aluno/admin).
-- Questão pendente, duvidosa, errada ou rejeitada nunca entra no treino.
CREATE OR REPLACE FUNCTION public.training_question_pool(p_user UUID)
RETURNS TABLE(id UUID, subject TEXT, subject_key TEXT)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT q.id, q.subject, public.question_bank_normalize(q.subject)
  FROM public.questions q
  JOIN public.quizzes z ON z.id = q.quiz_id
  WHERE 'faculdade' = ANY(q.product_lines)
    AND q.review_status = 'aprovada'
    AND q.answer_status = 'conferida'
    AND q.duplicate_of IS NULL
    AND trim(q.subject) <> ''
    AND (z.visibility = 'public' OR z.user_id = p_user OR public.is_app_admin())
$$;
REVOKE ALL ON FUNCTION public.training_question_pool(UUID) FROM PUBLIC, anon, authenticated;

-- Histórico de exposição do aluno: treino reservado/respondido, duelo,
-- tentativa cronometrada normal e resposta salva da prova.
CREATE OR REPLACE FUNCTION public.training_question_history(p_user UUID)
RETURNS TABLE(question_id UUID, last_seen TIMESTAMPTZ, seen_count INTEGER)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  WITH seen AS (
    SELECT qid AS question_id, s.created_at AS seen_at
      FROM public.subject_training_sessions s
      CROSS JOIN LATERAL unnest(s.question_ids) AS qid
     WHERE s.user_id = p_user
    UNION ALL
    SELECT question_id, last_seen FROM public.duel_question_history(p_user, NULL)
  )
  SELECT question_id, max(seen_at), count(*)::INTEGER
    FROM seen GROUP BY question_id
$$;
REVOKE ALL ON FUNCTION public.training_question_history(UUID) FROM PUBLIC, anon, authenticated;

-- Matérias do treino: só matéria existente com questão aprovada.
-- Matéria nova enviada pelo aluno não aparece aqui até aprovar na fila.
CREATE OR REPLACE FUNCTION public.training_subjects()
RETURNS TABLE(subject TEXT, subject_key TEXT, total_approved BIGINT,
  seen_by_me BIGINT, remaining_new BIGINT, last_trained_at TIMESTAMPTZ)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'login necessario'; END IF;
  IF NOT public.duel_user_is_premium(auth.uid()) THEN
    RAISE EXCEPTION 'premium necessario para treinar por materia';
  END IF;
  RETURN QUERY
  WITH pool AS (SELECT * FROM public.training_question_pool(auth.uid())),
  hist AS (SELECT * FROM public.training_question_history(auth.uid()))
  SELECT (array_agg(p.subject ORDER BY p.subject))[1],
         p.subject_key,
         count(*),
         count(*) FILTER (WHERE h.question_id IS NOT NULL),
         count(*) FILTER (WHERE h.question_id IS NULL),
         (SELECT max(s.created_at) FROM public.subject_training_sessions s
           WHERE s.user_id = auth.uid() AND s.subject_key = p.subject_key)
  FROM pool p
  LEFT JOIN hist h ON h.question_id = p.id
  GROUP BY p.subject_key
  ORDER BY 1;
END $$;
REVOKE ALL ON FUNCTION public.training_subjects() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.training_subjects() TO authenticated;

-- Gera o treino: 10 rápido ou 25 prova questões da matéria escolhida (casamento
-- exato da matéria aprovada, nunca matéria parecida). Prefere nunca
-- vista; depois a vista há mais tempo; empate mistura. Se a matéria
-- tem menos questões aprovadas que o pedido, gera todas as que tem.
CREATE OR REPLACE FUNCTION public.start_subject_training(
  p_subject TEXT, p_count INTEGER DEFAULT 10)
RETURNS TABLE(session_id UUID, subject TEXT, requested_count INTEGER,
  total INTEGER, new_count INTEGER, repeated_count INTEGER,
  remaining_new BIGINT, questions JSONB)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_key TEXT := public.question_bank_normalize(coalesce(p_subject,''));
  v_label TEXT; v_ids UUID[]; v_new INTEGER; v_session UUID;
  v_total_pool BIGINT; v_remaining BIGINT;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'login necessario'; END IF;
  IF coalesce(p_count, 10) NOT IN (10, 25) THEN
    RAISE EXCEPTION 'treino de 10 rapido ou 25 prova';
  END IF;
  IF NOT public.duel_user_is_premium(auth.uid()) THEN
    RAISE EXCEPTION 'premium necessario para treinar por materia';
  END IF;
  SELECT (array_agg(p.subject ORDER BY p.subject))[1], count(*)
    INTO v_label, v_total_pool
  FROM public.training_question_pool(auth.uid()) p
  WHERE p.subject_key = v_key;
  IF v_label IS NULL OR v_total_pool = 0 THEN
    RAISE EXCEPTION 'materia sem questao aprovada ainda';
  END IF;

  WITH pool AS (
    SELECT p.id FROM public.training_question_pool(auth.uid()) p
    WHERE p.subject_key = v_key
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
  SELECT array_agg(id ORDER BY rn),
         count(*) FILTER (WHERE is_new)::INTEGER
    INTO v_ids, v_new
  FROM ranked WHERE rn <= p_count;

  INSERT INTO public.subject_training_sessions(
    user_id, subject_key, subject_label, requested_count, question_ids,
    new_count, repeated_count)
  VALUES (auth.uid(), v_key, v_label, p_count, v_ids,
          v_new, coalesce(array_length(v_ids,1),0) - v_new)
  RETURNING id INTO v_session;

  SELECT count(*) INTO v_remaining
  FROM public.training_question_pool(auth.uid()) p
  WHERE p.subject_key = v_key
    AND NOT EXISTS (
      SELECT 1 FROM public.training_question_history(auth.uid()) h
      WHERE h.question_id = p.id);

  RETURN QUERY
  SELECT v_session, v_label, p_count,
         coalesce(array_length(v_ids,1),0), v_new,
         coalesce(array_length(v_ids,1),0) - v_new, v_remaining,
         coalesce((
           SELECT jsonb_agg(jsonb_build_object(
                    'id', q.id, 'statement', q.statement,
                    'options', q.options, 'image_url', q.image_url,
                    'topic', q.topic, 'difficulty', q.difficulty,
                    'institution', q.institution)
                  ORDER BY array_position(v_ids, q.id))
           FROM public.questions q WHERE q.id = ANY(v_ids)
         ), '[]'::jsonb);
END $$;
REVOKE ALL ON FUNCTION public.start_subject_training(TEXT,INTEGER) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.start_subject_training(TEXT,INTEGER) TO authenticated;

-- Responde uma questão do treino: gabarito só sai depois de responder,
-- no servidor. Responder de novo atualiza sem duplicar histórico.
CREATE OR REPLACE FUNCTION public.answer_subject_training(
  p_session_id UUID, p_question_id UUID, p_selected_option INTEGER)
RETURNS TABLE(is_correct BOOLEAN, correct_index INTEGER, explanation TEXT,
  answered INTEGER, total INTEGER, correct_so_far INTEGER, finished BOOLEAN)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  s public.subject_training_sessions%ROWTYPE;
  q public.questions%ROWTYPE;
  v_answered INTEGER; v_correct INTEGER;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'login necessario'; END IF;
  SELECT * INTO s FROM public.subject_training_sessions
   WHERE id = p_session_id AND user_id = auth.uid();
  IF NOT FOUND THEN RAISE EXCEPTION 'treino nao encontrado'; END IF;
  IF NOT (p_question_id = ANY(s.question_ids)) THEN
    RAISE EXCEPTION 'questao fora deste treino';
  END IF;
  SELECT * INTO q FROM public.questions WHERE id = p_question_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'questao nao encontrada'; END IF;
  IF p_selected_option < 0 OR p_selected_option >= coalesce(cardinality(q.options),0) THEN
    RAISE EXCEPTION 'alternativa invalida';
  END IF;
  INSERT INTO public.subject_training_answers(
    session_id, question_id, user_id, selected_option, is_correct)
  VALUES (p_session_id, p_question_id, auth.uid(), p_selected_option,
          p_selected_option = q.correct_index)
  ON CONFLICT (session_id, question_id)
  DO UPDATE SET selected_option = EXCLUDED.selected_option,
                is_correct = EXCLUDED.is_correct, answered_at = now();
  SELECT count(*)::INTEGER, count(*) FILTER (WHERE a.is_correct)::INTEGER
    INTO v_answered, v_correct
  FROM public.subject_training_answers a WHERE a.session_id = p_session_id;
  UPDATE public.subject_training_sessions SET
    correct_count = v_correct,
    finished_at = CASE WHEN v_answered >= coalesce(array_length(question_ids,1),0)
                       THEN coalesce(finished_at, now()) ELSE finished_at END
  WHERE id = p_session_id;
  RETURN QUERY SELECT p_selected_option = q.correct_index, q.correct_index,
    q.explanation, v_answered, coalesce(array_length(s.question_ids,1),0),
    v_correct, v_answered >= coalesce(array_length(s.question_ids,1),0);
END $$;
REVOKE ALL ON FUNCTION public.answer_subject_training(UUID,UUID,INTEGER) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.answer_subject_training(UUID,UUID,INTEGER) TO authenticated;

-- Suspeita de matéria errada no Mandar prova: matéria que ainda não
-- existe aprovada, ou texto parecido com questão de outra matéria,
-- fica marcado na fila. Nada entra no banco/treino sem aprovação.
ALTER TABLE public.exam_submission_files
  ADD COLUMN IF NOT EXISTS subject_suspect BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS suspect_reason TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS suggested_subject TEXT NOT NULL DEFAULT '';

CREATE OR REPLACE FUNCTION public.exam_subject_suspicion(
  p_subject TEXT, p_extracted_text TEXT DEFAULT '')
RETURNS TABLE(is_suspect BOOLEAN, reason TEXT, suggested_subject TEXT)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_key TEXT := public.question_bank_normalize(coalesce(p_subject,''));
  v_norm TEXT := public.question_bank_normalize(left(coalesce(p_extracted_text,''), 4000));
  v_best RECORD;
BEGIN
  IF v_key = '' THEN
    RETURN QUERY SELECT true, 'sem materia informada', ''; RETURN;
  END IF;
  IF char_length(v_norm) >= 40 THEN
    SELECT q.subject, similarity(q.normalized_statement, v_norm) AS sim
      INTO v_best
    FROM public.questions q
    WHERE q.duplicate_of IS NULL
      AND public.question_bank_normalize(q.subject) <> v_key
      AND similarity(q.normalized_statement, v_norm) >= 0.35
    ORDER BY sim DESC LIMIT 1;
    IF FOUND THEN
      RETURN QUERY SELECT true,
        'texto parecido com questao de outra materia',
        v_best.subject;
      RETURN;
    END IF;
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.questions q
    WHERE public.question_bank_normalize(q.subject) = v_key
      AND q.review_status = 'aprovada' AND q.answer_status = 'conferida'
      AND q.duplicate_of IS NULL
  ) THEN
    RETURN QUERY SELECT true,
      'materia nova ou ainda sem questao aprovada: so entra no treino depois da aprovacao',
      '';
    RETURN;
  END IF;
  RETURN QUERY SELECT false, '', '';
END $$;
REVOKE ALL ON FUNCTION public.exam_subject_suspicion(TEXT,TEXT) FROM PUBLIC, anon, authenticated;

-- create_exam_submission passa a marcar a suspeita em cada arquivo.
CREATE OR REPLACE FUNCTION public.create_exam_submission(
  p_subject TEXT, p_institution TEXT, p_course TEXT,
  p_exam_year INTEGER, p_notes TEXT, p_files JSONB)
RETURNS TABLE(submission_id UUID, total INTEGER, novas INTEGER, duplicadas INTEGER)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_sub UUID; item JSONB; v_dup RECORD; v_sus RECORD; v_total INTEGER := 0;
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
    SELECT * INTO v_sus FROM public.exam_subject_suspicion(
      p_subject, coalesce(item->>'extracted_text',''));
    v_status := CASE WHEN v_dup.is_duplicate THEN 'duplicada' ELSE 'pendente' END;
    v_reason := CASE WHEN v_dup.is_duplicate THEN v_dup.reason ELSE '' END;
    IF v_dup.is_duplicate THEN v_dup_count := v_dup_count + 1;
    ELSE v_new := v_new + 1; END IF;
    INSERT INTO public.exam_submission_files(
      submission_id, user_id, storage_path, file_name, mime_type, file_size,
      file_hash, image_dhash, text_hash, extracted_text, status, duplicate_reason,
      subject_suspect, suspect_reason, suggested_subject)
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
      CASE WHEN v_dup.is_duplicate THEN '' ELSE coalesce(v_sus.suggested_subject,'') END);
  END LOOP;
  RETURN QUERY SELECT v_sub, v_total, v_new, v_dup_count;
END $$;
REVOKE ALL ON FUNCTION public.create_exam_submission(TEXT,TEXT,TEXT,INTEGER,TEXT,JSONB) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.create_exam_submission(TEXT,TEXT,TEXT,INTEGER,TEXT,JSONB) TO authenticated;

-- Admin corrige a matéria do envio na fila; suspeita é recalculada.
-- Aprovar depois disso é o que faz matéria nova nascer no treino.
CREATE OR REPLACE FUNCTION public.set_exam_submission_subject(
  p_submission_id UUID, p_subject TEXT)
RETURNS BOOLEAN LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE n INTEGER; f RECORD; v_sus RECORD;
BEGIN
  IF NOT public.is_app_admin() THEN RAISE EXCEPTION 'acesso restrito ao admin/editor'; END IF;
  IF coalesce(trim(p_subject),'') = '' THEN RAISE EXCEPTION 'informe a materia'; END IF;
  UPDATE public.exam_submissions SET subject = trim(p_subject)
   WHERE id = p_submission_id;
  GET DIAGNOSTICS n = ROW_COUNT;
  IF n = 0 THEN RETURN false; END IF;
  FOR f IN SELECT id, extracted_text FROM public.exam_submission_files
            WHERE submission_id = p_submission_id AND status = 'pendente' LOOP
    SELECT * INTO v_sus FROM public.exam_subject_suspicion(p_subject, f.extracted_text);
    UPDATE public.exam_submission_files SET
      subject_suspect = coalesce(v_sus.is_suspect,false),
      suspect_reason = coalesce(v_sus.reason,''),
      suggested_subject = coalesce(v_sus.suggested_subject,'')
    WHERE id = f.id;
  END LOOP;
  RETURN true;
END $$;
REVOKE ALL ON FUNCTION public.set_exam_submission_subject(UUID,TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.set_exam_submission_subject(UUID,TEXT) TO authenticated;

-- Fila passa a mostrar a suspeita, suspeita primeiro na pendente.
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
  subject_suspect BOOLEAN, suspect_reason TEXT, suggested_subject TEXT)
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
    f.subject_suspect, f.suspect_reason, f.suggested_subject
  FROM public.exam_submission_files f
  JOIN public.exam_submissions s ON s.id = f.submission_id
  LEFT JOIN public.profiles p ON p.id = f.user_id
  WHERE (coalesce(p_status,'pendente') = 'todas' OR f.status = p_status)
    AND (nullif(trim(coalesce(p_search,'')),'') IS NULL
      OR public.question_bank_normalize(s.subject || ' ' || s.institution || ' ' || f.file_name)
         LIKE '%' || public.question_bank_normalize(p_search) || '%')
  ORDER BY f.subject_suspect DESC, f.created_at ASC
  LIMIT greatest(1, least(coalesce(p_limit,50), 100));
END $$;
REVOKE ALL ON FUNCTION public.exam_submission_queue(TEXT,TEXT,INTEGER) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.exam_submission_queue(TEXT,TEXT,INTEGER) TO authenticated;

-- Lista de matérias conhecidas para o Mandar prova: só nomes de matéria
-- com questão aprovada, para o aluno escolher da lista e não escrever
-- matéria errada. Matéria fora da lista continua podendo ser enviada,
-- mas cai marcada como suspeita na fila até aprovar.
CREATE OR REPLACE FUNCTION public.known_subjects()
RETURNS TABLE(subject TEXT, total_approved BIGINT)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'login necessario'; END IF;
  RETURN QUERY
  SELECT (array_agg(q.subject ORDER BY q.subject))[1], count(*)
  FROM public.questions q
  WHERE 'faculdade' = ANY(q.product_lines)
    AND q.review_status = 'aprovada' AND q.answer_status = 'conferida'
    AND q.duplicate_of IS NULL AND trim(q.subject) <> ''
  GROUP BY public.question_bank_normalize(q.subject)
  ORDER BY 1;
END $$;
REVOKE ALL ON FUNCTION public.known_subjects() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.known_subjects() TO authenticated;

NOTIFY pgrst, 'reload schema';
