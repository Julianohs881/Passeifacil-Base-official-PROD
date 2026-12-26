-- Duelo do quiz proprio gratis (homologacao): quiz privado criado
-- pelo aluno gera duelo gratis para criar, aceitar e jogar, sem
-- consumir os 3 testes da Comunidade e sem entrada de moedas
-- (saldo nao trava o convite que divulga o site). As questoes
-- saem so daquele quiz. Quem recebe o link tambem joga gratis.
--
-- Prova da Comunidade/banco continua igual: 3 duelos gratis por
-- conta, entrada de moedas e pote, depois Premium. Quiz publico,
-- quiz de outro aluno e quiz-colecao de provas enviadas nunca
-- viram duelo gratis por esta regra: o servidor confere dono,
-- visibilidade privada e origem antes de marcar is_own_quiz.
-- Assistir, torcer e palpitar continua gratis sempre.
--
-- Aplicar manualmente SO no Supabase de HOMOLOGACAO
-- (ref gshegbecgsalstsebqjq), depois de
-- 20261226000003_ia_gratis_100_mes.sql. Producao nao.

ALTER TABLE public.duels
  ADD COLUMN IF NOT EXISTS source_quiz_id UUID
    REFERENCES public.quizzes(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS is_own_quiz BOOLEAN NOT NULL DEFAULT FALSE;
CREATE INDEX IF NOT EXISTS idx_duels_source_quiz
  ON public.duels(source_quiz_id) WHERE source_quiz_id IS NOT NULL;

-- Duelo do quiz proprio? Vale o carimbo gravado na criacao, depois
-- da conferencia do servidor. Sem carimbo, regra da Comunidade.
CREATE OR REPLACE FUNCTION public.duel_is_own_quiz(p_duel_id UUID)
RETURNS BOOLEAN
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT coalesce((
    SELECT d.is_own_quiz FROM public.duels d WHERE d.id = p_duel_id
  ), FALSE)
$$;
REVOKE ALL ON FUNCTION public.duel_is_own_quiz(UUID)
  FROM PUBLIC, anon, authenticated;

-- Pode jogar: Premium sempre; duelo do quiz proprio sempre;
-- Comunidade pela reserva/consumo deste duelo ou capacidade dos 3.
CREATE OR REPLACE FUNCTION public.duel_user_can_play(
  p_user UUID, p_duel_id UUID DEFAULT NULL)
RETURNS BOOLEAN
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT p_user IS NOT NULL AND (
    public.duel_user_is_premium(p_user)
    OR (p_duel_id IS NOT NULL AND public.duel_is_own_quiz(p_duel_id))
    OR (
      p_duel_id IS NOT NULL AND EXISTS (
        SELECT 1 FROM public.duel_free_trial_usage u
         WHERE u.user_id = p_user AND u.duel_id = p_duel_id
           AND u.status IN ('reserved', 'consumed'))
    )
    OR EXISTS (
      SELECT 1 FROM public.profiles p
       WHERE p.id = p_user
         AND coalesce(p.duel_free_trials_used, 0) + (
               SELECT count(*) FROM public.duel_free_trial_usage u
                WHERE u.user_id = p_user AND u.status = 'reserved'
             ) < 3
    )
  )
$$;
REVOKE ALL ON FUNCTION public.duel_user_can_play(UUID, UUID)
  FROM PUBLIC, anon, authenticated;

-- Reserva de teste: duelo do quiz proprio nao reserva nem consome.
CREATE OR REPLACE FUNCTION public.duel_trial_reserve(
  p_user UUID, p_duel_id UUID)
RETURNS BOOLEAN
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_used INTEGER;
  v_reserved INTEGER;
  v_status TEXT;
BEGIN
  IF p_user IS NULL OR p_duel_id IS NULL THEN RETURN FALSE; END IF;
  IF public.duel_user_is_premium(p_user)
     OR public.duel_is_own_quiz(p_duel_id) THEN
    UPDATE public.duel_free_trial_usage
       SET status = 'released', updated_at = now()
     WHERE user_id = p_user AND duel_id = p_duel_id
       AND status = 'reserved';
    RETURN FALSE;
  END IF;

  SELECT coalesce(p.duel_free_trials_used, 0) INTO v_used
    FROM public.profiles p WHERE p.id = p_user FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'perfil nao encontrado'; END IF;

  SELECT u.status INTO v_status
    FROM public.duel_free_trial_usage u
   WHERE u.user_id = p_user AND u.duel_id = p_duel_id FOR UPDATE;
  IF v_status IN ('reserved', 'consumed') THEN RETURN TRUE; END IF;

  SELECT count(*)::INTEGER INTO v_reserved
    FROM public.duel_free_trial_usage u
   WHERE u.user_id = p_user AND u.status = 'reserved';
  IF v_used + v_reserved >= 3 THEN
    RAISE EXCEPTION 'teste_gratis_duelo_esgotado: assine para continuar jogando duelo da comunidade';
  END IF;

  INSERT INTO public.duel_free_trial_usage(user_id, duel_id, status)
  VALUES (p_user, p_duel_id, 'reserved')
  ON CONFLICT (user_id, duel_id) DO UPDATE
    SET status = 'reserved', updated_at = now(), consumed_at = NULL;
  RETURN TRUE;
END $$;
REVOKE ALL ON FUNCTION public.duel_trial_reserve(UUID, UUID)
  FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.duel_trial_consume(
  p_user UUID, p_duel_id UUID)
RETURNS BOOLEAN
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_used INTEGER;
  v_reserved INTEGER;
  v_status TEXT;
BEGIN
  IF p_user IS NULL OR p_duel_id IS NULL THEN RETURN FALSE; END IF;
  IF public.duel_user_is_premium(p_user)
     OR public.duel_is_own_quiz(p_duel_id) THEN
    UPDATE public.duel_free_trial_usage
       SET status = 'released', updated_at = now()
     WHERE user_id = p_user AND duel_id = p_duel_id
       AND status = 'reserved';
    RETURN FALSE;
  END IF;

  SELECT coalesce(p.duel_free_trials_used, 0) INTO v_used
    FROM public.profiles p WHERE p.id = p_user FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'perfil nao encontrado'; END IF;

  SELECT u.status INTO v_status
    FROM public.duel_free_trial_usage u
   WHERE u.user_id = p_user AND u.duel_id = p_duel_id FOR UPDATE;
  IF v_status = 'consumed' THEN RETURN TRUE; END IF;

  IF v_status IS DISTINCT FROM 'reserved' THEN
    SELECT count(*)::INTEGER INTO v_reserved
      FROM public.duel_free_trial_usage u
     WHERE u.user_id = p_user AND u.status = 'reserved';
    IF v_used + v_reserved >= 3 THEN
      RAISE EXCEPTION 'teste_gratis_duelo_esgotado: assine para continuar jogando duelo da comunidade';
    END IF;
  END IF;
  IF v_used >= 3 THEN
    RAISE EXCEPTION 'teste_gratis_duelo_esgotado: assine para continuar jogando duelo da comunidade';
  END IF;

  INSERT INTO public.duel_free_trial_usage(
    user_id, duel_id, status, consumed_at)
  VALUES (p_user, p_duel_id, 'consumed', now())
  ON CONFLICT (user_id, duel_id) DO UPDATE
    SET status = 'consumed', updated_at = now(), consumed_at = now();

  PERFORM set_config('app.duel_trial_update', '1', true);
  UPDATE public.profiles
     SET duel_free_trials_used = coalesce(duel_free_trials_used, 0) + 1
   WHERE id = p_user;
  RETURN TRUE;
END $$;
REVOKE ALL ON FUNCTION public.duel_trial_consume(UUID, UUID)
  FROM PUBLIC, anon, authenticated;

-- Criar duelo. Com p_source_quiz_id: duelo do quiz proprio, se o
-- quiz for privado, do aluno e fora das provas enviadas; questoes
-- so dele, entrada zero, sem teste da Comunidade. Sem source:
-- duelo da Comunidade como antes (3 testes, entrada e pote).
DROP FUNCTION IF EXISTS public.create_duel(TEXT, UUID, INTEGER);
CREATE FUNCTION public.create_duel(
  p_subject TEXT DEFAULT NULL, p_opponent UUID DEFAULT NULL,
  p_question_count INTEGER DEFAULT 10,
  p_source_quiz_id UUID DEFAULT NULL)
RETURNS UUID LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_ids UUID[];
  v_id UUID;
  v_count INTEGER;
  cfg public.coin_settings%ROWTYPE;
  qz public.quizzes%ROWTYPE;
  v_subject TEXT;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'login necessario'; END IF;
  v_count := coalesce(p_question_count, 10);
  IF v_count NOT IN (10, 25) THEN
    RAISE EXCEPTION 'quantidade de questoes invalida';
  END IF;
  IF p_opponent IS NOT NULL AND p_opponent = auth.uid() THEN
    RAISE EXCEPTION 'escolha um amigo para duelar';
  END IF;

  IF p_source_quiz_id IS NOT NULL THEN
    SELECT * INTO qz FROM public.quizzes WHERE id = p_source_quiz_id;
    -- Dono cria. Revanche: quem jogou um duelo deste quiz com o
    -- mesmo amigo tambem pode pedir outra rodada gratis, mesmo
    -- sem ser o dono. Terceiro nao entra por esta porta.
    IF NOT FOUND
       OR coalesce(qz.visibility, 'private') <> 'private'
       OR coalesce(qz.from_student_submissions, FALSE)
       OR lower(coalesce(qz.title, '')) LIKE 'banco enviado pelos alunos%'
       OR NOT (
         qz.user_id = auth.uid()
         OR (p_opponent IS NOT NULL AND EXISTS (
           SELECT 1 FROM public.duels prev
            WHERE prev.is_own_quiz
              AND prev.source_quiz_id = p_source_quiz_id
              AND auth.uid() IN (prev.creator_id, prev.opponent_id)
              AND p_opponent IN (prev.creator_id, prev.opponent_id)
         ))
       ) THEN
      RAISE EXCEPTION 'quiz proprio nao encontrado para duelo gratis';
    END IF;
    SELECT array_agg(id) INTO v_ids FROM (
      SELECT qq.id FROM public.questions qq
       WHERE qq.quiz_id = p_source_quiz_id
       ORDER BY random() LIMIT v_count
    ) picked;
    IF v_ids IS NULL OR coalesce(array_length(v_ids, 1), 0) < v_count THEN
      RAISE EXCEPTION 'questoes insuficientes no seu quiz para esse duelo';
    END IF;
    v_subject := coalesce(nullif(p_subject, ''), nullif(qz.course, ''), qz.title);
    INSERT INTO public.duels(
      creator_id, opponent_id, subject, question_ids, question_count,
      coin_entry_amount, source_quiz_id, is_own_quiz)
    VALUES (
      auth.uid(), p_opponent, v_subject, v_ids, v_count,
      0, p_source_quiz_id, TRUE)
    RETURNING id INTO v_id;
    RETURN v_id;
  END IF;

  IF NOT public.duel_user_can_play(auth.uid(), NULL) THEN
    RAISE EXCEPTION 'teste_gratis_duelo_esgotado: assine para continuar jogando duelo da comunidade';
  END IF;
  IF p_opponent IS NOT NULL AND NOT public.duel_user_can_play(p_opponent, NULL) THEN
    RAISE EXCEPTION 'amigo sem duelos gratis restantes para jogar duelo da comunidade';
  END IF;
  PERFORM public.coin_grant_subscription(auth.uid());
  PERFORM public.duel_trial_grant_coins(auth.uid());
  SELECT * INTO cfg FROM public.coin_settings WHERE id = 1;
  IF public.coin_balance(auth.uid()) < cfg.entry_coins THEN
    RAISE EXCEPTION 'moedas insuficientes para entrada do duelo: precisa % moedas, saldo %',
      cfg.entry_coins, public.coin_balance(auth.uid());
  END IF;

  v_ids := public.pick_duel_questions(
    nullif(p_subject, ''), auth.uid(), p_opponent, v_count, NULL);
  IF v_ids IS NULL OR coalesce(array_length(v_ids, 1), 0) < v_count THEN
    RAISE EXCEPTION 'questoes insuficientes para duelo';
  END IF;

  INSERT INTO public.duels(
    creator_id, opponent_id, subject, question_ids, question_count,
    coin_entry_amount)
  VALUES (
    auth.uid(), p_opponent, nullif(p_subject, ''),
    CASE WHEN p_opponent IS NULL THEN '{}'::UUID[] ELSE v_ids END,
    v_count, cfg.entry_coins)
  RETURNING id INTO v_id;
  PERFORM public.charge_duel_coin_entry(v_id, auth.uid());
  PERFORM public.duel_trial_reserve(auth.uid(), v_id);
  RETURN v_id;
END $$;
GRANT EXECUTE ON FUNCTION public.create_duel(TEXT, UUID, INTEGER, UUID)
  TO authenticated;

-- Convite aberto de dentro do quiz: com source, duelo do quiz
-- proprio; sem source, convite da Comunidade como antes.
-- Base: migration 31 (um por pessoa, vale 2h).
DROP FUNCTION IF EXISTS public.create_open_duel_challenge(TEXT, INTEGER);
CREATE FUNCTION public.create_open_duel_challenge(
  p_subject TEXT DEFAULT NULL, p_question_count INTEGER DEFAULT 10,
  p_source_quiz_id UUID DEFAULT NULL)
RETURNS UUID LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_id UUID;
  v_subject TEXT := nullif(btrim(coalesce(p_subject, '')), '');
  v_key TEXT;
  v_clean TEXT;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'login necessario'; END IF;
  PERFORM pg_advisory_xact_lock(hashtext('open-duel:' || v_uid::text));

  UPDATE public.duels dd
     SET status = 'expired'
   WHERE dd.creator_id = v_uid
     AND dd.open_challenge
     AND dd.status = 'open'
     AND dd.accepted_at IS NULL
     AND dd.created_at <= now() - interval '2 hours';

  IF EXISTS (
    SELECT 1 FROM public.duels dd
     WHERE dd.creator_id = v_uid
       AND dd.open_challenge
       AND dd.status = 'open'
       AND dd.accepted_at IS NULL
  ) THEN
    RAISE EXCEPTION 'convite aberto ja existe: cancele o atual para enviar outro';
  END IF;

  v_subject := nullif(btrim(regexp_replace(coalesce(v_subject, ''),
    '^banco enviado pelos alunos\\s*[·-]\\s*', '', 'i')), '');
  IF p_source_quiz_id IS NULL AND v_subject IS NOT NULL THEN
    v_key := public.question_bank_normalize(v_subject);
    SELECT pool.subject INTO v_clean
    FROM (SELECT DISTINCT pool2.subject, pool2.subject_key
          FROM public.training_question_pool(v_uid) pool2) pool
    WHERE pool.subject_key = v_key
       OR (length(pool.subject_key) >= 4
           AND position(pool.subject_key in v_key) > 0)
    ORDER BY (pool.subject_key = v_key) DESC,
             length(pool.subject_key) DESC
    LIMIT 1;
    IF v_clean IS NOT NULL THEN v_subject := v_clean; END IF;
  END IF;

  v_id := public.create_duel(
    v_subject, NULL, coalesce(p_question_count, 10), p_source_quiz_id);
  UPDATE public.duels SET open_challenge = TRUE,
         expires_at = now() + interval '2 hours' WHERE id = v_id;
  RETURN v_id;
END $$;
GRANT EXECUTE ON FUNCTION public.create_open_duel_challenge(TEXT, INTEGER, UUID)
  TO authenticated;

-- Lista de convites abertos ganha is_own_quiz para a tela liberar
-- aceitar sem teste da Comunidade. Base: migration 31.
DROP FUNCTION IF EXISTS public.open_duel_challenges(INTEGER);
CREATE FUNCTION public.open_duel_challenges(p_limit INTEGER DEFAULT 10)
RETURNS TABLE(id UUID, subject TEXT, question_count INTEGER,
              creator_name TEXT, created_at TIMESTAMPTZ, is_mine BOOLEAN,
              expires_at TIMESTAMPTZ, is_own_quiz BOOLEAN,
              source_quiz_id UUID)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
#variable_conflict use_column
DECLARE
  v_uid UUID := auth.uid();
  v_limit INTEGER := least(greatest(coalesce(p_limit, 10), 1), 30);
BEGIN
  IF v_uid IS NULL THEN RETURN; END IF;

  UPDATE public.duels dd
     SET status = 'expired'
   WHERE dd.open_challenge
     AND dd.accepted_at IS NULL
     AND dd.status = 'open'
     AND dd.created_at <= now() - interval '2 hours';

  RETURN QUERY
  SELECT dd.id,
         dd.subject::TEXT,
         coalesce(dd.question_count, 10)::INTEGER,
         coalesce(pp.name, 'Aluno')::TEXT,
         dd.created_at,
         (dd.creator_id = v_uid),
         least(coalesce(dd.expires_at, dd.created_at + interval '2 hours'),
               dd.created_at + interval '2 hours'),
         coalesce(dd.is_own_quiz, FALSE),
         dd.source_quiz_id
    FROM public.duels dd
    LEFT JOIN public.profiles pp ON pp.id = dd.creator_id
   WHERE dd.open_challenge
     AND dd.accepted_at IS NULL
     AND dd.status = 'open'
     AND (dd.opponent_id IS NULL OR dd.opponent_id = v_uid)
     AND dd.created_at > now() - interval '2 hours'
   ORDER BY (dd.creator_id = v_uid) DESC, dd.created_at DESC
   LIMIT v_limit;
END $$;
GRANT EXECUTE ON FUNCTION public.open_duel_challenges(INTEGER)
  TO authenticated, anon;

-- Meus duelos ganha is_own_quiz/source para revanche e telas.
DROP FUNCTION IF EXISTS public.my_duels();
CREATE FUNCTION public.my_duels()
RETURNS TABLE(id UUID, subject TEXT, status TEXT, created_at TIMESTAMPTZ,
              creator_name TEXT, opponent_name TEXT, i_am_creator BOOLEAN,
              accepted_at TIMESTAMPTZ, starts_at TIMESTAMPTZ,
              expires_at TIMESTAMPTZ, question_count INTEGER,
              is_own_quiz BOOLEAN, source_quiz_id UUID)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
#variable_conflict use_column
DECLARE
  v_uid UUID := auth.uid();
BEGIN
  IF v_uid IS NULL THEN RETURN; END IF;
  PERFORM public.expire_old_duel_calls();
  RETURN QUERY
  SELECT dd.id,
         dd.subject::TEXT,
         dd.status::TEXT,
         dd.created_at,
         coalesce(pc.name, 'Aluno')::TEXT,
         coalesce(po.name, 'Aluno')::TEXT,
         (dd.creator_id = v_uid),
         dd.accepted_at,
         dd.starts_at,
         dd.expires_at,
         coalesce(dd.question_count, 10)::INTEGER,
         coalesce(dd.is_own_quiz, FALSE),
         dd.source_quiz_id
    FROM public.duels dd
    LEFT JOIN public.profiles pc ON pc.id = dd.creator_id
    LEFT JOIN public.profiles po ON po.id = dd.opponent_id
   WHERE v_uid IN (dd.creator_id, dd.opponent_id)
   ORDER BY dd.created_at DESC
   LIMIT 20;
END $$;
GRANT EXECUTE ON FUNCTION public.my_duels() TO authenticated, anon;

-- Link do duelo ganha is_own_quiz/source. Base: migration 32.
DROP FUNCTION IF EXISTS public.get_duel(UUID);
CREATE FUNCTION public.get_duel(p_duel_id UUID)
RETURNS TABLE(id UUID, creator_id UUID, creator_name TEXT, opponent_id UUID,
              opponent_name TEXT, subject TEXT, status TEXT,
              expires_at TIMESTAMPTZ, accepted_at TIMESTAMPTZ,
              starts_at TIMESTAMPTZ, server_now TIMESTAMPTZ,
              question_count INTEGER, open_challenge BOOLEAN,
              is_own_quiz BOOLEAN, source_quiz_id UUID,
              my_attempt_id UUID, my_correct INTEGER, my_duration INTEGER,
              other_correct INTEGER, other_duration INTEGER,
              other_finished BOOLEAN)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
#variable_conflict use_column
DECLARE
  v_uid UUID := auth.uid();
  dd public.duels%ROWTYPE;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'login necessario'; END IF;
  PERFORM public.expire_old_duel_calls();
  SELECT du.* INTO dd FROM public.duels du WHERE du.id = p_duel_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'duelo nao encontrado'; END IF;
  RETURN QUERY
  SELECT dd.id,
         dd.creator_id,
         (SELECT coalesce(pp.name, 'Aluno')::TEXT FROM public.profiles pp WHERE pp.id = dd.creator_id),
         dd.opponent_id,
         (SELECT coalesce(pp.name, 'Aluno')::TEXT FROM public.profiles pp WHERE pp.id = dd.opponent_id),
         dd.subject::TEXT,
         dd.status::TEXT,
         dd.expires_at,
         dd.accepted_at,
         dd.starts_at,
         now(),
         coalesce(dd.question_count, 10)::INTEGER,
         coalesce(dd.open_challenge, FALSE),
         coalesce(dd.is_own_quiz, FALSE),
         dd.source_quiz_id,
         (SELECT qa.id FROM public.quiz_attempts qa
           WHERE qa.duel_id = dd.id AND qa.user_id = v_uid
           ORDER BY qa.started_at DESC LIMIT 1),
         (SELECT qa.correct_count FROM public.quiz_attempts qa
           WHERE qa.duel_id = dd.id AND qa.user_id = v_uid
             AND qa.finished_at IS NOT NULL
           ORDER BY qa.finished_at DESC LIMIT 1),
         (SELECT qa.duration_seconds FROM public.quiz_attempts qa
           WHERE qa.duel_id = dd.id AND qa.user_id = v_uid
             AND qa.finished_at IS NOT NULL
           ORDER BY qa.finished_at DESC LIMIT 1),
         (SELECT qa.correct_count FROM public.quiz_attempts qa
           WHERE qa.duel_id = dd.id AND qa.user_id <> v_uid
             AND qa.finished_at IS NOT NULL
           ORDER BY qa.finished_at DESC LIMIT 1),
         (SELECT qa.duration_seconds FROM public.quiz_attempts qa
           WHERE qa.duel_id = dd.id AND qa.user_id <> v_uid
             AND qa.finished_at IS NOT NULL
           ORDER BY qa.finished_at DESC LIMIT 1),
         EXISTS (SELECT 1 FROM public.quiz_attempts qa
                  WHERE qa.duel_id = dd.id AND qa.user_id <> v_uid
                    AND qa.finished_at IS NOT NULL)
;
END $$;
GRANT EXECUTE ON FUNCTION public.get_duel(UUID) TO authenticated, anon;

NOTIFY pgrst, 'reload schema';

SELECT proname FROM pg_proc
WHERE pronamespace = 'public'::regnamespace
  AND proname IN (
    'duel_is_own_quiz', 'duel_user_can_play', 'create_duel',
    'create_open_duel_challenge', 'open_duel_challenges',
    'my_duels', 'get_duel')
ORDER BY proname;

-- Conferencia: duelo do quiz proprio sem entrada e sem reserva
-- de teste da Comunidade.
SELECT count(*) AS duelos_proprio_com_entrada_ou_reserva
FROM public.duels d
WHERE d.is_own_quiz
  AND (coalesce(d.coin_entry_amount, 0) <> 0
       OR EXISTS (SELECT 1 FROM public.duel_free_trial_usage u
                   WHERE u.duel_id = d.id AND u.status = 'reserved'));
