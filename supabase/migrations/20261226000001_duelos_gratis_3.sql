-- 3 duelos gratis (homologacao): aluno nao Premium pode criar,
-- aceitar e jogar ate 3 duelos. Depois, Assinar Premium.
-- Assistir, torcer e palpitar continua gratis sempre.
--
-- Contagem segura no servidor, por conta:
-- - criar/aceitar como gratis RESERVA 1 dos 3 (impede abrir varios
--   convites e jogar mais de 3);
-- - entrar para jogar (start_duel_attempt) CONSOME 1;
-- - cancelar, recusar ou expirar sem entrar LIBERA a reserva;
-- - aceito e so um entrou: quem entrou consumiu, quem nao entrou
--   libera quando expira em 2 minutos (migration 32);
-- - Premium/admin nao reserva nem consome teste;
-- - desafio direto nao reserva pelo amigo antes do aceite, para
--   convite repetido nao bloquear os 3 testes dele.
--
-- Moedas do teste: conta nao Premium recebe uma vez o equivalente
-- a 3 entradas (hoje 60 moedas), com chave unica no extrato.
-- Entrada continua 20 de cada jogador e pote de 40. Cancelar,
-- recusar, expirar e empate total devolvem pela regra existente.
-- Saldo nunca fica negativo (coin_debit ja trava por usuario).
-- Moeda nao vira dinheiro, nao compra acesso e nao troca por ponto.
--
-- Aplicar manualmente SO no Supabase de HOMOLOGACAO
-- (ref gshegbecgsalstsebqjq), depois da migration
-- 20261225000001_ia_teste_gratis_3_quizzes.sql.
-- Producao nao. Sem Pix, webhook, token ou dados de producao.

ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS duel_free_trials_used INTEGER NOT NULL DEFAULT 0
    CHECK (duel_free_trials_used BETWEEN 0 AND 3);

CREATE TABLE IF NOT EXISTS public.duel_free_trial_usage (
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  duel_id UUID NOT NULL REFERENCES public.duels(id) ON DELETE CASCADE,
  status TEXT NOT NULL DEFAULT 'reserved'
    CHECK (status IN ('reserved', 'consumed', 'released')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  consumed_at TIMESTAMPTZ,
  PRIMARY KEY (user_id, duel_id)
);
CREATE INDEX IF NOT EXISTS idx_duel_free_trial_usage_user_status
  ON public.duel_free_trial_usage(user_id, status);
ALTER TABLE public.duel_free_trial_usage ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.duel_free_trial_usage FROM anon, authenticated;
-- Sem policy direta: leitura/escrita so pelas RPCs SECURITY DEFINER.

-- Novo tipo de movimento: moedas dos 3 duelos gratis.
ALTER TABLE public.coin_ledger
  DROP CONSTRAINT IF EXISTS coin_ledger_kind_check;
ALTER TABLE public.coin_ledger
  ADD CONSTRAINT coin_ledger_kind_check CHECK (kind IN (
    'subscription','entry','pot_win','entry_refund',
    'bet_stake','bet_win','bet_refund','guess_win','admin_adjust',
    'free_trial'));

-- Contador so muda pelo servidor (mesmo padrao do teste de IA).
CREATE OR REPLACE FUNCTION public.guard_duel_trial_counter()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NEW.duel_free_trials_used IS DISTINCT FROM OLD.duel_free_trials_used
     AND auth.uid() IS NOT NULL
     AND coalesce(current_setting('app.duel_trial_update', true), '') <> '1' THEN
    RAISE EXCEPTION 'contador de duelos gratis so muda pelo servidor';
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS trg_guard_duel_trial_counter ON public.profiles;
CREATE TRIGGER trg_guard_duel_trial_counter
  BEFORE UPDATE OF duel_free_trials_used ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.guard_duel_trial_counter();

-- Pode jogar agora? Premium sempre. Gratis: reserva/consumo deste
-- duelo vale mesmo com restantes zerados; sem duelo especifico,
-- precisa sobrar capacidade (usados + reservados < 3).
CREATE OR REPLACE FUNCTION public.duel_user_can_play(
  p_user UUID, p_duel_id UUID DEFAULT NULL)
RETURNS BOOLEAN
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT p_user IS NOT NULL AND (
    public.duel_user_is_premium(p_user)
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

-- Moedas do teste, uma vez por conta nao Premium. Se a entrada
-- mudar no futuro, concede pelo menos 3 entradas do valor atual.
CREATE OR REPLACE FUNCTION public.duel_trial_grant_coins(p_user UUID)
RETURNS INTEGER
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  cfg public.coin_settings%ROWTYPE;
  v_amount INTEGER;
  v_inserted BOOLEAN;
BEGIN
  IF p_user IS NULL OR public.duel_user_is_premium(p_user) THEN
    RETURN 0;
  END IF;
  SELECT * INTO cfg FROM public.coin_settings WHERE id = 1;
  v_amount := greatest(60, 3 * coalesce(cfg.entry_coins, 20));
  v_inserted := public.coin_credit(
    p_user, v_amount, 'free_trial', NULL,
    'duel-free-trial:' || p_user::text,
    'Moedas dos 3 duelos grátis');
  RETURN CASE WHEN v_inserted THEN v_amount ELSE 0 END;
END $$;
REVOKE ALL ON FUNCTION public.duel_trial_grant_coins(UUID)
  FROM PUBLIC, anon, authenticated;

-- Reserva 1 teste ao criar/aceitar. Premium nao reserva. Se ja
-- reservou ou consumiu neste duelo, nao conta de novo.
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
  IF public.duel_user_is_premium(p_user) THEN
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
    RAISE EXCEPTION 'teste_gratis_duelo_esgotado: assine para continuar jogando duelo';
  END IF;

  INSERT INTO public.duel_free_trial_usage(user_id, duel_id, status)
  VALUES (p_user, p_duel_id, 'reserved')
  ON CONFLICT (user_id, duel_id) DO UPDATE
    SET status = 'reserved', updated_at = now(), consumed_at = NULL;
  RETURN TRUE;
END $$;
REVOKE ALL ON FUNCTION public.duel_trial_reserve(UUID, UUID)
  FROM PUBLIC, anon, authenticated;

-- Consome 1 teste ao entrar para jogar. Premium nao consome.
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
  IF public.duel_user_is_premium(p_user) THEN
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
      RAISE EXCEPTION 'teste_gratis_duelo_esgotado: assine para continuar jogando duelo';
    END IF;
  END IF;
  IF v_used >= 3 THEN
    RAISE EXCEPTION 'teste_gratis_duelo_esgotado: assine para continuar jogando duelo';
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

-- Libera a reserva de um usuario neste duelo se ele nao entrou.
CREATE OR REPLACE FUNCTION public.duel_trial_release_user(
  p_user UUID, p_duel_id UUID)
RETURNS BOOLEAN
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_updated INTEGER;
BEGIN
  UPDATE public.duel_free_trial_usage u
     SET status = 'released', updated_at = now()
   WHERE u.user_id = p_user AND u.duel_id = p_duel_id
     AND u.status = 'reserved'
     AND NOT EXISTS (
       SELECT 1 FROM public.quiz_attempts a
        WHERE a.duel_id = p_duel_id AND a.user_id = p_user
          AND a.mode = 'duel');
  GET DIAGNOSTICS v_updated = ROW_COUNT;
  RETURN v_updated > 0;
END $$;
REVOKE ALL ON FUNCTION public.duel_trial_release_user(UUID, UUID)
  FROM PUBLIC, anon, authenticated;

-- Duelo cancelado/recusado/expirado: quem nao entrou libera a
-- reserva; quem entrou e ficou reservado por algum caminho antigo
-- consome, porque jogou.
CREATE OR REPLACE FUNCTION public.duel_trial_release_duel(p_duel_id UUID)
RETURNS INTEGER
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  r RECORD;
  n INTEGER := 0;
BEGIN
  FOR r IN
    SELECT u.user_id
      FROM public.duel_free_trial_usage u
     WHERE u.duel_id = p_duel_id AND u.status = 'reserved'
  LOOP
    IF EXISTS (
      SELECT 1 FROM public.quiz_attempts a
       WHERE a.duel_id = p_duel_id AND a.user_id = r.user_id
         AND a.mode = 'duel'
    ) THEN
      PERFORM public.duel_trial_consume(r.user_id, p_duel_id);
    ELSE
      PERFORM public.duel_trial_release_user(r.user_id, p_duel_id);
    END IF;
    n := n + 1;
  END LOOP;
  RETURN n;
END $$;
REVOKE ALL ON FUNCTION public.duel_trial_release_duel(UUID)
  FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.duel_trial_on_duel_expire()
RETURNS TRIGGER
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NEW.status = 'expired' AND OLD.status IS DISTINCT FROM 'expired' THEN
    PERFORM public.duel_trial_release_duel(NEW.id);
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS duel_trial_duel_expire_trigger ON public.duels;
CREATE TRIGGER duel_trial_duel_expire_trigger
  AFTER UPDATE OF status ON public.duels
  FOR EACH ROW EXECUTE FUNCTION public.duel_trial_on_duel_expire();

-- Estado do teste para a tela. Concede as moedas do teste de forma
-- preguiçosa e idempotente para conta gratis.
DROP FUNCTION IF EXISTS public.my_duel_trial(UUID);
DROP FUNCTION IF EXISTS public.my_duel_trial();
CREATE FUNCTION public.my_duel_trial(p_duel_id UUID DEFAULT NULL)
RETURNS TABLE(
  is_premium BOOLEAN,
  used INTEGER,
  reserved INTEGER,
  remaining INTEGER,
  can_play BOOLEAN,
  can_play_this_duel BOOLEAN,
  trial_coins INTEGER,
  balance INTEGER)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_premium BOOLEAN;
  v_used INTEGER;
  v_reserved INTEGER;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'login necessario'; END IF;
  v_premium := public.duel_user_is_premium(v_uid);
  IF NOT v_premium THEN
    PERFORM public.duel_trial_grant_coins(v_uid);
  ELSE
    PERFORM public.coin_grant_subscription(v_uid);
  END IF;

  SELECT coalesce(p.duel_free_trials_used, 0) INTO v_used
    FROM public.profiles p WHERE p.id = v_uid;
  v_used := coalesce(v_used, 0);
  SELECT count(*)::INTEGER INTO v_reserved
    FROM public.duel_free_trial_usage u
   WHERE u.user_id = v_uid AND u.status = 'reserved';

  RETURN QUERY SELECT
    v_premium,
    v_used,
    v_reserved,
    greatest(0, 3 - v_used - v_reserved)::INTEGER,
    (v_premium OR v_used + v_reserved < 3),
    public.duel_user_can_play(v_uid, p_duel_id),
    coalesce((
      SELECT sum(l.amount)::INTEGER FROM public.coin_ledger l
       WHERE l.user_id = v_uid AND l.kind = 'free_trial'
         AND l.reference_key = 'duel-free-trial:' || v_uid::text
    ), 0),
    public.coin_balance(v_uid);
END $$;
GRANT EXECUTE ON FUNCTION public.my_duel_trial(UUID) TO authenticated;

-- Criar duelo: Premium ou teste gratis com capacidade. Desafio
-- direto tambem confere o amigo, sem reservar teste por ele antes
-- do aceite. Base: migration 16.
CREATE OR REPLACE FUNCTION public.create_duel(
  p_subject TEXT DEFAULT NULL, p_opponent UUID DEFAULT NULL,
  p_question_count INTEGER DEFAULT 10)
RETURNS UUID LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_ids UUID[]; v_id UUID; v_count INTEGER; cfg public.coin_settings%ROWTYPE;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'login necessario'; END IF;
  v_count := coalesce(p_question_count, 10);
  IF v_count NOT IN (10, 25) THEN
    RAISE EXCEPTION 'quantidade de questoes invalida';
  END IF;
  IF NOT public.duel_user_can_play(auth.uid(), NULL) THEN
    RAISE EXCEPTION 'teste_gratis_duelo_esgotado: assine para continuar jogando duelo';
  END IF;
  IF p_opponent IS NOT NULL AND p_opponent = auth.uid() THEN
    RAISE EXCEPTION 'escolha um amigo para duelar';
  END IF;
  IF p_opponent IS NOT NULL AND NOT public.duel_user_can_play(p_opponent, NULL) THEN
    RAISE EXCEPTION 'amigo sem duelos gratis restantes para jogar duelo';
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
GRANT EXECUTE ON FUNCTION public.create_duel(TEXT, UUID, INTEGER) TO authenticated;

-- Aceitar: Premium ou teste gratis dos dois lados. Reserva os dois
-- lados gratis no aceite; consome so ao entrar para jogar.
-- Base: migration 31 (convite aberto vale 2h).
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
    RAISE EXCEPTION 'criador sem duelos gratis restantes para jogar duelo';
  END IF;
  IF NOT public.duel_user_can_play(auth.uid(), p_duel_id) THEN
    RAISE EXCEPTION 'teste_gratis_duelo_esgotado: assine para continuar jogando duelo';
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
    PERFORM public.duel_trial_grant_coins(d.creator_id);
    PERFORM public.coin_grant_subscription(auth.uid());
    PERFORM public.duel_trial_grant_coins(auth.uid());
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
    PERFORM public.duel_trial_reserve(d.creator_id, p_duel_id);
    PERFORM public.duel_trial_reserve(auth.uid(), p_duel_id);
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
    PERFORM public.duel_trial_reserve(auth.uid(), p_duel_id);
    UPDATE public.duels
       SET opponent_id = auth.uid(), question_ids = v_ids
     WHERE id = p_duel_id;
  END IF;
  RETURN QUERY SELECT d.accepted_at, d.starts_at, now();
END $$;
GRANT EXECUTE ON FUNCTION public.accept_duel(UUID) TO authenticated;

-- Questoes sem gabarito so para jogador deste duelo, depois do
-- aceite. Espectador usa spectate_duel, nunca esta RPC.
CREATE OR REPLACE FUNCTION public.get_duel_questions(p_duel_id UUID)
RETURNS TABLE(id UUID, statement TEXT, options TEXT[], image_url TEXT)
LANGUAGE sql SECURITY DEFINER SET search_path = public AS $$
  SELECT q.id, q.statement, q.options, q.image_url
  FROM public.duels d JOIN public.questions q ON q.id = ANY(d.question_ids)
  WHERE d.id = p_duel_id
    AND d.accepted_at IS NOT NULL
    AND auth.uid() IN (d.creator_id, d.opponent_id)
    AND public.duel_user_can_play(auth.uid(), p_duel_id)
  ORDER BY array_position(d.question_ids, q.id)
$$;
GRANT EXECUTE ON FUNCTION public.get_duel_questions(UUID) TO authenticated;

-- Entrar para jogar consome 1 teste gratis de quem entrou.
-- Base: migration 32 (aceito sem entrar expira em 2 minutos).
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
    PERFORM public.duel_trial_consume(auth.uid(), p_duel_id);
    RETURN QUERY SELECT v_id, v_started; RETURN;
  END IF;
  IF NOT public.duel_user_can_play(auth.uid(), p_duel_id) THEN
    RAISE EXCEPTION 'teste_gratis_duelo_esgotado: assine para continuar jogando duelo';
  END IF;
  IF NOT public.duel_user_can_play(d.creator_id, p_duel_id)
     OR NOT public.duel_user_can_play(d.opponent_id, p_duel_id) THEN
    RAISE EXCEPTION 'amigo sem duelos gratis restantes para jogar duelo';
  END IF;
  INSERT INTO public.quiz_attempts(user_id, duel_id, mode)
    VALUES (auth.uid(), p_duel_id, 'duel')
    RETURNING id, quiz_attempts.started_at INTO v_id, v_started;
  PERFORM public.duel_trial_consume(auth.uid(), p_duel_id);
  RETURN QUERY SELECT v_id, v_started;
END $$;
GRANT EXECUTE ON FUNCTION public.start_duel_attempt(UUID) TO authenticated;

-- Recusar convite aberto so esconde para quem recusou e libera a
-- reserva dele se ele estava como oponente sem jogar. Chamada
-- direta expirada libera as reservas pelo gatilho. Base: 29.
CREATE OR REPLACE FUNCTION public.decline_duel(p_duel_id UUID)
RETURNS BOOLEAN LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE d public.duels%ROWTYPE;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'login necessario'; END IF;
  SELECT * INTO d FROM public.duels WHERE id = p_duel_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'duelo nao encontrado'; END IF;
  IF d.accepted_at IS NOT NULL THEN RAISE EXCEPTION 'duelo ja aceito'; END IF;
  IF coalesce(d.open_challenge, FALSE) AND auth.uid() <> d.creator_id THEN
    IF d.opponent_id = auth.uid()
       AND NOT EXISTS (SELECT 1 FROM public.quiz_attempts a
                        WHERE a.duel_id = d.id AND a.user_id = auth.uid())
       AND NOT EXISTS (SELECT 1 FROM public.duel_coin_entries e
                        WHERE e.duel_id = d.id AND e.user_id = auth.uid()) THEN
      PERFORM public.duel_trial_release_user(auth.uid(), p_duel_id);
      UPDATE public.duels SET opponent_id = NULL WHERE id = p_duel_id;
    END IF;
    RETURN TRUE;
  END IF;
  IF d.opponent_id IS NULL OR d.opponent_id <> auth.uid() THEN
    RAISE EXCEPTION 'so o desafiado pode recusar';
  END IF;
  UPDATE public.duels SET status = 'expired' WHERE id = p_duel_id;
  RETURN TRUE;
END $$;
GRANT EXECUTE ON FUNCTION public.decline_duel(UUID) TO authenticated;

NOTIFY pgrst, 'reload schema';

SELECT proname FROM pg_proc
WHERE pronamespace = 'public'::regnamespace
  AND proname IN (
    'my_duel_trial', 'duel_user_can_play', 'create_duel',
    'accept_duel', 'get_duel_questions', 'start_duel_attempt',
    'decline_duel')
ORDER BY proname;

-- Conferencia: contador dentro do limite e sem reserva duplicada.
SELECT count(*) AS perfis_fora_do_limite
FROM public.profiles
WHERE duel_free_trials_used < 0 OR duel_free_trials_used > 3;
