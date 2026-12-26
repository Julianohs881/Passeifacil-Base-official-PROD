-- Regra final de duelo (homologacao): IA gratis com teto escondido
-- ja esta na 0003. Duelo de quiz privado de usuario (meu ou de
-- outro aluno) e gratis e ilimitado, sem moedas. Duelo e provas
-- da comunidade sao Premium. Sem trava de 3 duelos, sem reserva,
-- sem consumo e sem moedas de teste novas.
-- Aplicar manualmente SO no Supabase de HOMOLOGACAO
-- (ref gshegbecgsalstsebqjq), depois da 0007. Producao nao.

ALTER TABLE public.duels
  ADD COLUMN IF NOT EXISTS source_quiz_id UUID
    REFERENCES public.quizzes(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS is_own_quiz BOOLEAN NOT NULL DEFAULT FALSE;

-- Carimbo is_own_quiz agora significa duelo de quiz de usuario.
CREATE OR REPLACE FUNCTION public.duel_is_own_quiz(p_duel_id UUID)
RETURNS BOOLEAN LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT coalesce((SELECT d.is_own_quiz FROM public.duels d WHERE d.id = p_duel_id), FALSE)
$$;
REVOKE ALL ON FUNCTION public.duel_is_own_quiz(UUID) FROM PUBLIC, anon, authenticated;

-- Comunidade: Premium. Quiz de usuario: qualquer aluno logado.
CREATE OR REPLACE FUNCTION public.duel_user_can_play(p_user UUID, p_duel_id UUID DEFAULT NULL)
RETURNS BOOLEAN LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT p_user IS NOT NULL AND (
    public.duel_user_is_premium(p_user)
    OR (p_duel_id IS NOT NULL AND public.duel_is_own_quiz(p_duel_id))
  )
$$;
REVOKE ALL ON FUNCTION public.duel_user_can_play(UUID, UUID) FROM PUBLIC, anon, authenticated;

-- Funcoes antigas viram limpeza sem efeito de trava, para qualquer
-- chamada antiga nao reservar, consumir nem conceder moeda.
CREATE OR REPLACE FUNCTION public.duel_trial_grant_coins(p_user UUID)
RETURNS INTEGER LANGUAGE sql SECURITY DEFINER SET search_path = public AS $$ SELECT 0 $$;
REVOKE ALL ON FUNCTION public.duel_trial_grant_coins(UUID) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.duel_trial_reserve(p_user UUID, p_duel_id UUID)
RETURNS BOOLEAN LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  UPDATE public.duel_free_trial_usage SET status = 'released', updated_at = now()
   WHERE user_id = p_user AND duel_id = p_duel_id AND status = 'reserved';
  RETURN FALSE;
END $$;
REVOKE ALL ON FUNCTION public.duel_trial_reserve(UUID, UUID) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.duel_trial_consume(p_user UUID, p_duel_id UUID)
RETURNS BOOLEAN LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  UPDATE public.duel_free_trial_usage SET status = 'released', updated_at = now()
   WHERE user_id = p_user AND duel_id = p_duel_id AND status = 'reserved';
  RETURN FALSE;
END $$;
REVOKE ALL ON FUNCTION public.duel_trial_consume(UUID, UUID) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.duel_trial_release_duel(p_duel_id UUID)
RETURNS INTEGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE n INTEGER;
BEGIN
  UPDATE public.duel_free_trial_usage SET status = 'released', updated_at = now()
   WHERE duel_id = p_duel_id AND status = 'reserved';
  GET DIAGNOSTICS n = ROW_COUNT;
  RETURN n;
END $$;
REVOKE ALL ON FUNCTION public.duel_trial_release_duel(UUID) FROM PUBLIC, anon, authenticated;

-- Limpa reservas antigas. Historico consumido fica so como registro.
UPDATE public.duel_free_trial_usage
   SET status = 'released', updated_at = now()
 WHERE status = 'reserved';

-- Saneia duelo com origem em quiz privado de usuario, mesmo se
-- quem criou nao era o dono do quiz.
UPDATE public.duels d
   SET is_own_quiz = TRUE, coin_entry_amount = 0
  FROM public.quizzes qz
 WHERE qz.id = d.source_quiz_id
   AND qz.user_id IS NOT NULL
   AND coalesce(qz.visibility, 'private') = 'private'
   AND NOT coalesce(qz.from_student_submissions, FALSE)
   AND lower(coalesce(qz.title, '')) NOT LIKE 'banco enviado pelos alunos%';

-- Convite da comunidade ainda aberto, criado por conta gratis:
-- expira e devolve entrada travada. Aceito segue a expiracao normal.
UPDATE public.duels d
   SET status = 'expired'
 WHERE NOT coalesce(d.is_own_quiz, FALSE)
   AND d.status = 'open' AND d.accepted_at IS NULL
   AND NOT public.duel_user_is_premium(d.creator_id);

DO $$
DECLARE e RECORD;
BEGIN
  FOR e IN
    SELECT en.duel_id, en.user_id, en.amount
      FROM public.duel_coin_entries en
      JOIN public.duels d ON d.id = en.duel_id
     WHERE d.status = 'expired' AND en.status = 'held'
       AND (coalesce(d.is_own_quiz, FALSE)
            OR NOT public.duel_user_is_premium(d.creator_id))
  LOOP
    PERFORM public.coin_credit(
      e.user_id, e.amount, 'entry_refund', e.duel_id,
      'community-premium-refund:' || e.duel_id::text || ':' || e.user_id::text,
      'Devolucao: duelo da comunidade virou Premium');
    UPDATE public.duel_coin_entries
       SET status = 'refunded', payout_coins = e.amount, settled_at = now()
     WHERE duel_id = e.duel_id AND user_id = e.user_id AND status = 'held';
  END LOOP;
END $$;

-- Estado para a tela, sem quantidade de teste: can_play e Premium
-- da comunidade; can_play_this_duel libera quiz de usuario.
DROP FUNCTION IF EXISTS public.my_duel_trial(UUID);
DROP FUNCTION IF EXISTS public.my_duel_trial();
CREATE OR REPLACE FUNCTION public.my_duel_trial(p_duel_id UUID DEFAULT NULL)
RETURNS TABLE(is_premium BOOLEAN, used INTEGER, reserved INTEGER,
  remaining INTEGER, can_play BOOLEAN, can_play_this_duel BOOLEAN,
  trial_coins INTEGER, balance INTEGER)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_uid UUID := auth.uid(); v_premium BOOLEAN;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'login necessario'; END IF;
  v_premium := public.duel_user_is_premium(v_uid);
  IF v_premium THEN PERFORM public.coin_grant_subscription(v_uid); END IF;
  RETURN QUERY SELECT v_premium, 0, 0, 0, v_premium,
    public.duel_user_can_play(v_uid, p_duel_id), 0,
    public.coin_balance(v_uid);
END $$;
GRANT EXECUTE ON FUNCTION public.my_duel_trial(UUID) TO authenticated;

DROP FUNCTION IF EXISTS public.create_duel(TEXT, UUID, INTEGER);

CREATE OR REPLACE FUNCTION public.create_duel(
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
    -- Quiz privado de usuario: meu ou de outro aluno, ilimitado.
    -- Publico e prova enviada sao comunidade Premium.
    IF NOT FOUND OR qz.user_id IS NULL THEN
      RAISE EXCEPTION 'quiz de usuario nao encontrado para duelo gratis';
    END IF;
    IF coalesce(qz.visibility, 'private') <> 'private' THEN
      RAISE EXCEPTION 'quiz_publico_duelo_comunidade: quiz publico entra no duelo da comunidade Premium';
    END IF;
    IF coalesce(qz.from_student_submissions, FALSE)
       OR lower(coalesce(qz.title, '')) LIKE 'banco enviado pelos alunos%' THEN
      RAISE EXCEPTION 'quiz_provas_enviadas_duelo_comunidade: prova enviada entra no duelo da comunidade Premium';
    END IF;
    SELECT array_agg(id) INTO v_ids FROM (
      SELECT qq.id FROM public.questions qq
       WHERE qq.quiz_id = p_source_quiz_id
       ORDER BY random() LIMIT v_count
    ) picked;
    IF v_ids IS NULL OR coalesce(array_length(v_ids, 1), 0) < v_count THEN
      RAISE EXCEPTION 'questoes insuficientes nesse quiz para esse duelo';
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
    RAISE EXCEPTION 'premium_necessario_duelo_comunidade: duelo da comunidade e Premium';
  END IF;
  IF p_opponent IS NOT NULL AND NOT public.duel_user_can_play(p_opponent, NULL) THEN
    RAISE EXCEPTION 'amigo sem Premium para jogar duelo da comunidade';
  END IF;
  PERFORM public.coin_grant_subscription(auth.uid());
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
  RETURN v_id;
END $$;
GRANT EXECUTE ON FUNCTION public.create_duel(TEXT, UUID, INTEGER, UUID)
  TO authenticated;


CREATE OR REPLACE FUNCTION public.accept_duel(p_duel_id UUID)
RETURNS TABLE(accepted_at TIMESTAMPTZ, starts_at TIMESTAMPTZ, server_now TIMESTAMPTZ)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE d public.duels%ROWTYPE; v_ids UUID[];
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'login necessario'; END IF;
  SELECT * INTO d FROM public.duels WHERE id = p_duel_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'duelo nao encontrado'; END IF;
  IF d.accepted_at IS NULL AND d.status = 'open'
     AND ((coalesce(d.open_challenge, FALSE)
           AND d.created_at <= now() - interval '2 hours')
          OR (d.opponent_id IS NOT NULL AND NOT coalesce(d.open_challenge, FALSE)
              AND d.created_at < now() - interval '24 hours')
          OR coalesce(d.expires_at, d.created_at + interval '24 hours') < now()) THEN
    UPDATE public.duels SET status = 'expired' WHERE id = p_duel_id;
    RAISE EXCEPTION 'chamada expirada';
  END IF;
  IF d.status <> 'open' AND d.accepted_at IS NULL THEN
    RAISE EXCEPTION 'chamada expirada';
  END IF;
  IF auth.uid() = d.creator_id THEN
    RAISE EXCEPTION 'criador aguarda o aceite do amigo';
  END IF;
  IF d.accepted_at IS NOT NULL AND d.opponent_id IS NOT NULL
     AND d.opponent_id <> auth.uid() THEN
    RAISE EXCEPTION 'duelo ja tem oponente';
  END IF;
  IF d.accepted_at IS NULL AND d.opponent_id IS NOT NULL
     AND d.opponent_id <> auth.uid()
     AND NOT (
       coalesce(d.open_challenge, FALSE)
       AND NOT EXISTS (SELECT 1 FROM public.quiz_attempts a
                        WHERE a.duel_id = d.id AND a.user_id = d.opponent_id)
       AND NOT EXISTS (SELECT 1 FROM public.duel_coin_entries e
                        WHERE e.duel_id = d.id AND e.user_id = d.opponent_id)
     ) THEN
    RAISE EXCEPTION 'duelo ja tem oponente';
  END IF;
  IF NOT public.duel_user_can_play(d.creator_id, p_duel_id) THEN
    RAISE EXCEPTION 'criador sem Premium para jogar duelo da comunidade';
  END IF;
  IF NOT public.duel_user_can_play(auth.uid(), p_duel_id) THEN
    RAISE EXCEPTION 'premium_necessario_duelo_comunidade: duelo da comunidade e Premium';
  END IF;

  v_ids := d.question_ids;
  IF coalesce(array_length(v_ids, 1), 0) = 0 THEN
    v_ids := public.pick_duel_questions(
      d.subject, d.creator_id, auth.uid(),
      coalesce(d.question_count, 10), d.id);
    IF v_ids IS NULL
       OR coalesce(array_length(v_ids, 1), 0) < coalesce(d.question_count, 10) THEN
      RAISE EXCEPTION 'questoes insuficientes para duelo';
    END IF;
  END IF;

  IF d.accepted_at IS NULL THEN
    PERFORM public.coin_grant_subscription(d.creator_id);
    PERFORM public.coin_grant_subscription(auth.uid());
    IF coalesce(d.coin_entry_amount,0) > 0 THEN
      BEGIN
        PERFORM public.charge_duel_coin_entry(p_duel_id, d.creator_id);
      EXCEPTION WHEN OTHERS THEN
        RAISE EXCEPTION 'criador sem moedas para entrada do duelo';
      END;
      BEGIN
        PERFORM public.charge_duel_coin_entry(p_duel_id, auth.uid());
      EXCEPTION WHEN OTHERS THEN
        RAISE EXCEPTION 'moedas insuficientes para entrada do duelo: precisa % moedas, saldo %',
          d.coin_entry_amount, public.coin_balance(auth.uid());
      END;
    END IF;
  END IF;

  IF d.accepted_at IS NULL THEN
    UPDATE public.duels
       SET opponent_id = auth.uid(),
           question_ids = v_ids,
           accepted_at = now(),
           starts_at = now() + interval '5 seconds'
     WHERE id = p_duel_id
     RETURNING duels.accepted_at, duels.starts_at INTO d.accepted_at, d.starts_at;
  ELSIF d.opponent_id IS NULL THEN
    UPDATE public.duels
       SET opponent_id = auth.uid(), question_ids = v_ids
     WHERE id = p_duel_id;
  END IF;
  RETURN QUERY SELECT d.accepted_at, d.starts_at, now();
END $$;
GRANT EXECUTE ON FUNCTION public.accept_duel(UUID) TO authenticated;


CREATE OR REPLACE FUNCTION public.start_duel_attempt(p_duel_id UUID)
RETURNS TABLE(attempt_id UUID, started_at TIMESTAMPTZ)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE d public.duels%ROWTYPE; v_id UUID; v_started TIMESTAMPTZ;
BEGIN
  PERFORM public.expire_old_duel_calls();
  SELECT * INTO d FROM public.duels WHERE id = p_duel_id;
  IF NOT FOUND OR auth.uid() NOT IN (d.creator_id, d.opponent_id) THEN
    RAISE EXCEPTION 'sem acesso ao duelo';
  END IF;
  IF d.status = 'expired' THEN
    RAISE EXCEPTION 'duelo expirado: passou de 2 minutos sem os dois entrarem, entrada devolvida';
  END IF;
  IF d.expires_at < now() AND d.accepted_at IS NULL THEN
    RAISE EXCEPTION 'duelo expirado';
  END IF;
  IF d.starts_at IS NULL THEN RAISE EXCEPTION 'aguardando aceite do amigo'; END IF;
  IF now() < d.starts_at - interval '1 second' THEN
    RAISE EXCEPTION 'duelo ainda nao comecou';
  END IF;
  SELECT t.id, t.started_at INTO v_id, v_started
    FROM public.quiz_attempts t
   WHERE t.duel_id = p_duel_id AND t.user_id = auth.uid()
   ORDER BY t.started_at DESC LIMIT 1;
  IF v_id IS NOT NULL THEN
    RETURN QUERY SELECT v_id, v_started; RETURN;
  END IF;
  IF NOT public.duel_user_can_play(auth.uid(), p_duel_id) THEN
    RAISE EXCEPTION 'premium_necessario_duelo_comunidade: duelo da comunidade e Premium';
  END IF;
  IF NOT public.duel_user_can_play(d.creator_id, p_duel_id)
     OR NOT public.duel_user_can_play(d.opponent_id, p_duel_id) THEN
    RAISE EXCEPTION 'amigo sem Premium para jogar duelo da comunidade';
  END IF;
  INSERT INTO public.quiz_attempts(user_id, duel_id, mode)
    VALUES (auth.uid(), p_duel_id, 'duel')
    RETURNING id, quiz_attempts.started_at INTO v_id, v_started;
  RETURN QUERY SELECT v_id, v_started;
END $$;
GRANT EXECUTE ON FUNCTION public.start_duel_attempt(UUID) TO authenticated;


NOTIFY pgrst, 'reload schema';

-- Conferencia: sem reserva antiga e sem duelo de quiz de usuario
-- cobrando entrada.
SELECT
  (SELECT count(*) FROM public.duel_free_trial_usage WHERE status = 'reserved') AS reservas_antigas,
  (SELECT count(*) FROM public.duels WHERE coalesce(is_own_quiz, FALSE)
     AND coalesce(coin_entry_amount, 0) <> 0) AS duelo_usuario_com_entrada;
