-- Correcoes das falhas do teste com as duas contas (homologacao):
-- 1) Convite aberto (Desafiar dentro do quiz) aparece em Desafios
--    tambem para quem criou, como "seu convite aguardando", com
--    cancelar; para os outros continua Aceitar. Materia do convite
--    sai limpa (sem o titulo "Banco enviado pelos alunos · ...").
-- 2) Gerar mais 25: sessao de mais 25 nao vira abertura do quiz do
--    banco (session_kind separa banco_inicial de mais_25) e clicar
--    de novo com um mais 25 nao terminado reabre o mesmo, sem
--    queimar questao nova. Com 46 aprovadas e 25 ja feitas, o
--    proximo sorteio volta a trazer 21 novas + 4 de revisao.
-- 3) Admin/editor (luan) conta como Premium tambem pelo e-mail
--    concedido em app_admins, nao so pelo user_id: botoes de
--    desafiar/aceitar/gerar nao travam para a equipe.
-- Aplicar manualmente SO no Supabase de HOMOLOGACAO
-- (ref gshegbecgsalstsebqjq), depois da migration 27.
-- Producao nao.

-- 3) Admin/editor pelo e-mail concedido.
CREATE OR REPLACE FUNCTION public.is_app_admin() RETURNS BOOLEAN AS $$
  SELECT public.is_app_owner() OR EXISTS (
    SELECT 1 FROM public.app_admins a
    WHERE a.user_id = auth.uid()
       OR lower(a.email) = lower(coalesce(auth.jwt() ->> 'email', ''))
  );
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public;

CREATE OR REPLACE FUNCTION public.duel_user_is_premium(p_user UUID)
RETURNS BOOLEAN
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT p_user IS NOT NULL AND (
    EXISTS (
      SELECT 1 FROM auth.users u
      WHERE u.id = p_user
        AND lower(coalesce(u.email::text, '')) = 'julianohs881@gmail.com'
    )
    OR EXISTS (
      SELECT 1 FROM public.app_admins a
      WHERE a.user_id = p_user
         OR lower(a.email) = (
           SELECT lower(coalesce(u.email::text, ''))
           FROM auth.users u WHERE u.id = p_user)
    )
    OR EXISTS (
      SELECT 1 FROM public.profiles p
      WHERE p.id = p_user
        AND (p.plan IN ('pro', 'assinante') OR p.manual_access = true
             OR p.has_access = true)
        AND (p.subscription_end_date IS NULL OR p.subscription_end_date > now())
    )
    OR EXISTS (
      SELECT 1 FROM public.community_points_redemptions r
      WHERE r.user_id = p_user AND r.ends_at > now()
    )
  )
$$;
REVOKE ALL ON FUNCTION public.duel_user_is_premium(UUID) FROM PUBLIC, anon, authenticated;

-- 1) Convite aberto com materia limpa e visivel para o criador.
CREATE OR REPLACE FUNCTION public.create_open_duel_challenge(
  p_subject TEXT DEFAULT NULL, p_question_count INTEGER DEFAULT 10)
RETURNS UUID LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_id UUID;
  v_subject TEXT := nullif(btrim(coalesce(p_subject, '')), '');
  v_key TEXT;
  v_clean TEXT;
BEGIN
  -- Titulo de quiz-colecao nao e materia.
  v_subject := nullif(btrim(regexp_replace(coalesce(v_subject, ''),
    '^banco enviado pelos alunos\s*[·-]\s*', '', 'i')), '');
  IF v_subject IS NOT NULL THEN
    v_key := public.question_bank_normalize(v_subject);
    -- Casa com materia aprovada do banco contida no texto (ou o
    -- contrario) e guarda so a materia, para o convite aparecer
    -- limpo em Desafios e sortear da materia certa no aceite.
    SELECT pool.subject INTO v_clean
    FROM (SELECT DISTINCT pool2.subject, pool2.subject_key
          FROM public.training_question_pool(auth.uid()) pool2) pool
    WHERE pool.subject_key = v_key
       OR (length(pool.subject_key) >= 4
           AND position(pool.subject_key in v_key) > 0)
    ORDER BY (pool.subject_key = v_key) DESC,
             length(pool.subject_key) DESC
    LIMIT 1;
    IF v_clean IS NOT NULL THEN v_subject := v_clean; END IF;
  END IF;
  v_id := public.create_duel(v_subject, NULL, coalesce(p_question_count, 10));
  UPDATE public.duels SET open_challenge = TRUE,
         expires_at = now() + interval '24 hours' WHERE id = v_id;
  RETURN v_id;
END $$;
GRANT EXECUTE ON FUNCTION public.create_open_duel_challenge(TEXT, INTEGER) TO authenticated;

DROP FUNCTION IF EXISTS public.open_duel_challenges(INTEGER);
CREATE FUNCTION public.open_duel_challenges(p_limit INTEGER DEFAULT 10)
RETURNS TABLE(id UUID, subject TEXT, question_count INTEGER,
              creator_name TEXT, created_at TIMESTAMPTZ, is_mine BOOLEAN)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  UPDATE public.duels SET status = 'expired'
   WHERE open_challenge AND opponent_id IS NULL AND accepted_at IS NULL
     AND status = 'open' AND expires_at <= now();
  RETURN QUERY
  SELECT d.id, d.subject, coalesce(d.question_count, 10),
    (SELECT coalesce(name, 'Aluno') FROM public.profiles WHERE id = d.creator_id),
    d.created_at,
    d.creator_id = auth.uid()
  FROM public.duels d
  WHERE auth.uid() IS NOT NULL
    AND d.open_challenge
    AND d.opponent_id IS NULL
    AND d.accepted_at IS NULL
    AND d.status = 'open'
    AND d.created_at > now() - interval '24 hours'
    AND d.expires_at > now()
  ORDER BY (d.creator_id = auth.uid()) DESC, d.created_at DESC
  LIMIT least(greatest(coalesce(p_limit, 10), 1), 30);
END $$;
GRANT EXECUTE ON FUNCTION public.open_duel_challenges(INTEGER) TO authenticated;

-- 2) Tipo de sessao: abertura do banco x mais 25 x treino.
ALTER TABLE public.subject_training_sessions
  ADD COLUMN IF NOT EXISTS session_kind TEXT NOT NULL DEFAULT 'treino';
-- Backfill das sessoes ja criadas: a primeira de cada aluno/quiz e
-- a abertura; as seguintes sao mais 25.
WITH ranked AS (
  SELECT id, row_number() OVER (
           PARTITION BY user_id, source_quiz_id
           ORDER BY created_at ASC) AS rn
  FROM public.subject_training_sessions
  WHERE source_quiz_id IS NOT NULL
)
UPDATE public.subject_training_sessions s
SET session_kind = CASE WHEN r.rn = 1 THEN 'banco_inicial' ELSE 'mais_25' END
FROM ranked r WHERE r.id = s.id;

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
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'login necessario'; END IF;

  SELECT z.title, z.course INTO v_title, v_course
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
  v_is_bank := v_title_key LIKE 'banco enviado pelos alunos%'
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

CREATE OR REPLACE FUNCTION public.start_quiz_more_questions(
  p_quiz_id UUID, p_count INTEGER DEFAULT 25)
RETURNS TABLE(session_id UUID, subject TEXT, requested_count INTEGER,
  total INTEGER, new_count INTEGER, repeated_count INTEGER,
  remaining_new BIGINT, questions JSONB)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_subject TEXT;
  v_title_key TEXT;
  v_course_key TEXT;
  r RECORD;
  v_open RECORD;
  v_open_found BOOLEAN := FALSE;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'login necessario'; END IF;
  IF coalesce(p_count, 25) <> 25 THEN
    RAISE EXCEPTION 'gerar mais 25 questoes novas';
  END IF;
  IF NOT public.duel_user_is_premium(auth.uid()) THEN
    RAISE EXCEPTION 'premium necessario para gerar mais questoes';
  END IF;

  SELECT public.question_bank_normalize(coalesce(z.title, '')),
         public.question_bank_normalize(coalesce(z.course, ''))
    INTO v_title_key, v_course_key
  FROM public.quizzes z WHERE z.id = p_quiz_id;

  -- 1) Materia aprovada mais frequente entre as questoes deste quiz.
  SELECT pool.subject INTO v_subject
  FROM public.training_question_pool(auth.uid()) pool
  JOIN public.questions qq ON qq.id = pool.id
  WHERE qq.quiz_id = p_quiz_id
  GROUP BY pool.subject, pool.subject_key
  ORDER BY count(*) DESC
  LIMIT 1;

  -- 2) Materia das questoes deste quiz (mesmo antigas/sem aprovacao)
  --    casando com materia aprovada do banco.
  IF v_subject IS NULL THEN
    SELECT pool.subject INTO v_subject
    FROM public.questions qq
    JOIN public.training_question_pool(auth.uid()) pool
      ON pool.subject_key = public.question_bank_normalize(coalesce(qq.subject, ''))
    WHERE qq.quiz_id = p_quiz_id
      AND trim(coalesce(qq.subject, '')) <> ''
    GROUP BY pool.subject, pool.subject_key
    ORDER BY count(*) DESC
    LIMIT 1;
  END IF;

  -- 3) Course do quiz igual a materia aprovada.
  IF v_subject IS NULL AND v_course_key <> '' THEN
    SELECT pool.subject INTO v_subject
    FROM public.training_question_pool(auth.uid()) pool
    WHERE pool.subject_key = v_course_key
    LIMIT 1;
  END IF;

  -- 4) Titulo/course do quiz contem a materia aprovada, ou o
  --    contrario (ex.: quiz "Nutricao Humana - prova 1").
  IF v_subject IS NULL THEN
    SELECT pool.subject INTO v_subject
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
    RAISE EXCEPTION 'materia sem questao aprovada ainda';
  END IF;

  -- Ja tem um "mais 25" deste quiz ainda nao terminado? Reabre o
  -- mesmo em vez de sortear outro: clicar de novo nao queima as
  -- questoes novas nem transforma tudo em revisao sem responder.
  SELECT s.id, s.subject_label, s.requested_count, s.question_ids,
         s.new_count, s.repeated_count
    INTO v_open
  FROM public.subject_training_sessions s
  WHERE s.user_id = auth.uid()
    AND s.source_quiz_id = p_quiz_id
    AND s.session_kind = 'mais_25'
    AND s.created_at > now() - interval '7 days'
    AND (SELECT count(*) FROM public.subject_training_answers a
         WHERE a.session_id = s.id)
        < coalesce(cardinality(s.question_ids), 0)
  ORDER BY s.created_at DESC
  LIMIT 1;
  v_open_found := FOUND;
  IF v_open_found THEN
    RETURN QUERY SELECT v_open.id, v_open.subject_label,
      v_open.requested_count,
      coalesce(cardinality(v_open.question_ids), 0),
      v_open.new_count, v_open.repeated_count, 0::BIGINT,
      coalesce((
        SELECT jsonb_agg(jsonb_build_object(
                 'id', q.id, 'statement', q.statement,
                 'options', q.options, 'image_url', q.image_url,
                 'topic', q.topic, 'difficulty', q.difficulty,
                 'institution', q.institution)
               ORDER BY array_position(v_open.question_ids, q.id))
        FROM public.questions q WHERE q.id = ANY(v_open.question_ids)
      ), '[]'::jsonb);
    RETURN;
  END IF;

  SELECT * INTO r FROM public.start_subject_training(v_subject, 25);
  -- Liga a sessao ao quiz de origem: o front abre outro quiz em
  -- tela cheia (/quiz/:id/mais-25/:sessionId) e confere a origem.
  -- session_kind separa do banco_inicial: abertura do quiz nunca
  -- reaproveita sessao de mais 25.
  UPDATE public.subject_training_sessions
  SET source_quiz_id = p_quiz_id, session_kind = 'mais_25'
  WHERE id = r.session_id;
  RETURN QUERY SELECT r.session_id, r.subject, r.requested_count,
    r.total, r.new_count, r.repeated_count, r.remaining_new, r.questions;
END $$;
REVOKE ALL ON FUNCTION public.start_quiz_more_questions(UUID,INTEGER) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.start_quiz_more_questions(UUID,INTEGER) TO authenticated;

SELECT proname FROM pg_proc
WHERE pronamespace = 'public'::regnamespace
  AND proname IN ('create_open_duel_challenge', 'open_duel_challenges',
                  'start_quiz_bank_questions', 'start_quiz_more_questions',
                  'duel_user_is_premium', 'is_app_admin')
ORDER BY proname;

NOTIFY pgrst, 'reload schema';
