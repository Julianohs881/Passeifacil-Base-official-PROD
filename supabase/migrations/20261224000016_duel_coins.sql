-- Moedas do duelo (homologação): moeda separada dos pontos da
-- Comunidade. Ponto continua valendo acesso; moeda não vira dinheiro,
-- não compra acesso e não troca por ponto. Assinante ganha 200 moedas
-- por período de assinatura. Jogador paga 20 moedas de entrada
-- (criador ao criar, oponente ao aceitar), pote de 40 para o vencedor.
-- Empate nos acertos decide no menor tempo; empate total, recusa,
-- cancelamento, expiração ou duelo pausado há mais de 30 minutos
-- devolvem a entrada. Espectador só palpita grátis nos primeiros
-- 30 segundos, sem travar nem apostar moeda; jogador não palpita no
-- próprio duelo. Quem acerta ganha 10 moedas grátis, com limite de
-- 5 palpites e 50 moedas ganhas por dia. Saldo, extrato e ranking
-- por RPC. Palpite antigo com pontos é desligado para novas apostas
-- (abertos antigos ainda liquidam/devolvem pela regra antiga).
-- Aplicar manualmente SÓ no Supabase de HOMOLOGAÇÃO
-- (ref gshegbecgsalstsebqjq), depois das migrations 9 a 15.
-- Produção não.

CREATE TABLE IF NOT EXISTS public.coin_settings (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  subscription_coins INTEGER NOT NULL DEFAULT 200 CHECK (subscription_coins >= 0),
  entry_coins INTEGER NOT NULL DEFAULT 20 CHECK (entry_coins > 0),
  guess_reward_coins INTEGER NOT NULL DEFAULT 10 CHECK (guess_reward_coins >= 0),
  guess_window_seconds INTEGER NOT NULL DEFAULT 30 CHECK (guess_window_seconds > 0),
  guess_daily_limit INTEGER NOT NULL DEFAULT 5 CHECK (guess_daily_limit >= 0),
  guess_daily_reward_cap INTEGER NOT NULL DEFAULT 50 CHECK (guess_daily_reward_cap >= 0)
);
INSERT INTO public.coin_settings(id) VALUES (1) ON CONFLICT (id) DO NOTHING;
ALTER TABLE public.coin_settings
  ADD COLUMN IF NOT EXISTS guess_reward_coins INTEGER NOT NULL DEFAULT 10,
  ADD COLUMN IF NOT EXISTS guess_window_seconds INTEGER NOT NULL DEFAULT 30,
  ADD COLUMN IF NOT EXISTS guess_daily_limit INTEGER NOT NULL DEFAULT 5,
  ADD COLUMN IF NOT EXISTS guess_daily_reward_cap INTEGER NOT NULL DEFAULT 50;

CREATE TABLE IF NOT EXISTS public.coin_ledger (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  amount INTEGER NOT NULL CHECK (amount <> 0),
  kind TEXT NOT NULL CHECK (kind IN (
    'subscription','entry','pot_win','entry_refund',
    'bet_stake','bet_win','bet_refund','guess_win','admin_adjust')),
  duel_id UUID REFERENCES public.duels(id) ON DELETE SET NULL,
  reference_key TEXT NOT NULL UNIQUE,
  description TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_coin_ledger_user
  ON public.coin_ledger(user_id, created_at DESC);
ALTER TABLE public.coin_ledger
  DROP CONSTRAINT IF EXISTS coin_ledger_kind_check;
ALTER TABLE public.coin_ledger
  ADD CONSTRAINT coin_ledger_kind_check CHECK (kind IN (
    'subscription','entry','pot_win','entry_refund',
    'bet_stake','bet_win','bet_refund','guess_win','admin_adjust'));

CREATE TABLE IF NOT EXISTS public.duel_coin_entries (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  duel_id UUID NOT NULL REFERENCES public.duels(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  amount INTEGER NOT NULL CHECK (amount > 0),
  status TEXT NOT NULL DEFAULT 'held'
    CHECK (status IN ('held','won','lost','refunded')),
  payout_coins INTEGER NOT NULL DEFAULT 0 CHECK (payout_coins >= 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  settled_at TIMESTAMPTZ,
  UNIQUE (duel_id, user_id)
);
CREATE INDEX IF NOT EXISTS idx_duel_coin_entries_duel
  ON public.duel_coin_entries(duel_id, status);

CREATE TABLE IF NOT EXISTS public.duel_coin_bets (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  duel_id UUID NOT NULL REFERENCES public.duels(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  predicted_side TEXT NOT NULL CHECK (predicted_side IN ('creator','opponent')),
  stake INTEGER NOT NULL DEFAULT 0 CHECK (stake IN (0,10,20,50)),
  status TEXT NOT NULL DEFAULT 'open'
    CHECK (status IN ('open','won','lost','refunded')),
  payout_coins INTEGER NOT NULL DEFAULT 0 CHECK (payout_coins >= 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  settled_at TIMESTAMPTZ,
  UNIQUE (duel_id, user_id)
);
CREATE INDEX IF NOT EXISTS idx_duel_coin_bets_user
  ON public.duel_coin_bets(user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_duel_coin_bets_duel
  ON public.duel_coin_bets(duel_id, status);
-- Palpite novo é grátis (stake 0). Valores antigos ficam só para
-- liquidar/devolver aposta de rascunho anterior, se existir.
ALTER TABLE public.duel_coin_bets ALTER COLUMN stake SET DEFAULT 0;
ALTER TABLE public.duel_coin_bets
  DROP CONSTRAINT IF EXISTS duel_coin_bets_stake_check;
ALTER TABLE public.duel_coin_bets
  ADD CONSTRAINT duel_coin_bets_stake_check CHECK (stake IN (0,10,20,50));

-- Duelo antigo (antes das moedas) fica com entrada 0 e não cobra
-- ninguém retroativo. Duelo novo nasce com entrada de 20.
ALTER TABLE public.duels
  ADD COLUMN IF NOT EXISTS coin_entry_amount INTEGER NOT NULL DEFAULT 0;
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint
                  WHERE conname = 'duels_coin_entry_amount_check'
                    AND conrelid = 'public.duels'::regclass) THEN
    ALTER TABLE public.duels
      ADD CONSTRAINT duels_coin_entry_amount_check
      CHECK (coin_entry_amount >= 0);
  END IF;
END $$;
ALTER TABLE public.duels ALTER COLUMN coin_entry_amount SET DEFAULT 20;

ALTER TABLE public.coin_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.coin_ledger ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.duel_coin_entries ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.duel_coin_bets ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.coin_settings, public.coin_ledger,
  public.duel_coin_entries, public.duel_coin_bets FROM anon, authenticated;
-- Sem policies: leitura/escrita só pelas RPCs SECURITY DEFINER abaixo.

-- Assinante para moeda: dono/admin ou assinatura/manual vigente.
-- Premium temporário trocado por pontos não é assinatura e não gera
-- moeda nova (saldo antigo, se tiver, continua valendo).
CREATE OR REPLACE FUNCTION public.coin_user_is_subscriber(p_user UUID)
RETURNS BOOLEAN
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT p_user IS NOT NULL AND (
    EXISTS (SELECT 1 FROM auth.users u
             WHERE u.id = p_user
               AND lower(coalesce(u.email::text,'')) = 'julianohs881@gmail.com')
    OR EXISTS (SELECT 1 FROM public.app_admins a WHERE a.user_id = p_user)
    OR EXISTS (SELECT 1 FROM public.profiles p
                WHERE p.id = p_user
                  AND (p.plan IN ('pro','assinante')
                       OR p.manual_access = true OR p.has_access = true)
                  AND (p.subscription_end_date IS NULL
                       OR p.subscription_end_date > now()))
  )
$$;
REVOKE ALL ON FUNCTION public.coin_user_is_subscriber(UUID)
  FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.coin_balance(p_user UUID)
RETURNS INTEGER
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT coalesce(sum(amount),0)::INTEGER
    FROM public.coin_ledger WHERE user_id = p_user
$$;
REVOKE ALL ON FUNCTION public.coin_balance(UUID)
  FROM PUBLIC, anon, authenticated;

-- 200 moedas por período: a chave usa o vencimento da assinatura,
-- então renovar (vencimento novo) credita de novo e abrir a tela
-- mil vezes não duplica. Sem vencimento, um crédito só.
CREATE OR REPLACE FUNCTION public.coin_grant_subscription(p_user UUID)
RETURNS INTEGER
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  cfg public.coin_settings%ROWTYPE;
  v_period TEXT;
  v_inserted INTEGER;
BEGIN
  IF p_user IS NULL OR NOT public.coin_user_is_subscriber(p_user) THEN
    RETURN 0;
  END IF;
  PERFORM pg_advisory_xact_lock(hashtext('coins:' || p_user::text));
  SELECT * INTO cfg FROM public.coin_settings WHERE id = 1;
  SELECT coalesce(to_char(p.subscription_end_date,'YYYY-MM-DD'),'sem-vencimento')
    INTO v_period
    FROM public.profiles p WHERE p.id = p_user;
  v_period := coalesce(v_period, 'sem-vencimento');
  INSERT INTO public.coin_ledger(user_id, amount, kind, reference_key, description)
  VALUES (p_user, cfg.subscription_coins, 'subscription',
          'subscription:' || p_user::text || ':' || v_period,
          'Moedas da assinatura')
  ON CONFLICT (reference_key) DO NOTHING;
  GET DIAGNOSTICS v_inserted = ROW_COUNT;
  RETURN CASE WHEN v_inserted > 0 THEN cfg.subscription_coins ELSE 0 END;
END $$;
REVOKE ALL ON FUNCTION public.coin_grant_subscription(UUID)
  FROM PUBLIC, anon, authenticated;

-- Assinatura ativada/renovada no perfil credita na hora.
CREATE OR REPLACE FUNCTION public.coin_grant_on_profile_change()
RETURNS TRIGGER
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  PERFORM public.coin_grant_subscription(NEW.id);
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS coin_grant_profile_trigger ON public.profiles;
CREATE TRIGGER coin_grant_profile_trigger
  AFTER INSERT OR UPDATE OF plan, manual_access, has_access, subscription_end_date
  ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.coin_grant_on_profile_change();

-- Quem já é assinante/admin na homologação recebe o período atual.
SELECT public.coin_grant_subscription(p.id) FROM public.profiles p;
SELECT public.coin_grant_subscription(a.user_id) FROM public.app_admins a;

-- Débito/crédito idempotentes por reference_key, com trava por
-- usuário para saldo nunca ficar negativo em corrida.
CREATE OR REPLACE FUNCTION public.coin_debit(
  p_user UUID, p_amount INTEGER, p_kind TEXT, p_duel UUID,
  p_ref TEXT, p_description TEXT)
RETURNS BOOLEAN
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_inserted INTEGER;
BEGIN
  PERFORM public.coin_grant_subscription(p_user);
  PERFORM pg_advisory_xact_lock(hashtext('coins:' || p_user::text));
  IF EXISTS (SELECT 1 FROM public.coin_ledger WHERE reference_key = p_ref) THEN
    RETURN TRUE;
  END IF;
  IF public.coin_balance(p_user) < p_amount THEN
    RAISE EXCEPTION 'moedas insuficientes: precisa % moedas, saldo %',
      p_amount, public.coin_balance(p_user);
  END IF;
  INSERT INTO public.coin_ledger(user_id, amount, kind, duel_id, reference_key, description)
  VALUES (p_user, -p_amount, p_kind, p_duel, p_ref, p_description)
  ON CONFLICT (reference_key) DO NOTHING;
  GET DIAGNOSTICS v_inserted = ROW_COUNT;
  RETURN v_inserted > 0;
END $$;
REVOKE ALL ON FUNCTION public.coin_debit(UUID,INTEGER,TEXT,UUID,TEXT,TEXT)
  FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.coin_credit(
  p_user UUID, p_amount INTEGER, p_kind TEXT, p_duel UUID,
  p_ref TEXT, p_description TEXT)
RETURNS BOOLEAN
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_inserted INTEGER;
BEGIN
  IF p_amount <= 0 THEN RETURN FALSE; END IF;
  PERFORM pg_advisory_xact_lock(hashtext('coins:' || p_user::text));
  INSERT INTO public.coin_ledger(user_id, amount, kind, duel_id, reference_key, description)
  VALUES (p_user, p_amount, p_kind, p_duel, p_ref, p_description)
  ON CONFLICT (reference_key) DO NOTHING;
  GET DIAGNOSTICS v_inserted = ROW_COUNT;
  RETURN v_inserted > 0;
END $$;
REVOKE ALL ON FUNCTION public.coin_credit(UUID,INTEGER,TEXT,UUID,TEXT,TEXT)
  FROM PUBLIC, anon, authenticated;

-- Entrada do jogador: uma vez por duelo, valor travado no pote.
CREATE OR REPLACE FUNCTION public.charge_duel_coin_entry(
  p_duel UUID, p_user UUID)
RETURNS BOOLEAN
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE d public.duels%ROWTYPE;
BEGIN
  SELECT * INTO d FROM public.duels WHERE id = p_duel;
  IF NOT FOUND OR coalesce(d.coin_entry_amount,0) <= 0 THEN RETURN FALSE; END IF;
  IF EXISTS (SELECT 1 FROM public.duel_coin_entries
              WHERE duel_id = p_duel AND user_id = p_user) THEN
    RETURN TRUE;
  END IF;
  INSERT INTO public.duel_coin_entries(duel_id, user_id, amount)
  VALUES (p_duel, p_user, d.coin_entry_amount)
  ON CONFLICT (duel_id, user_id) DO NOTHING;
  PERFORM public.coin_debit(
    p_user, d.coin_entry_amount, 'entry', p_duel,
    'entry:' || p_duel::text || ':' || p_user::text,
    'Entrada do duelo');
  RETURN TRUE;
END $$;
REVOKE ALL ON FUNCTION public.charge_duel_coin_entry(UUID,UUID)
  FROM PUBLIC, anon, authenticated;

-- Liquidação idempotente do pote + apostas de espectador.
-- Vencedor: mais acertos; empate, menor tempo. Empate total,
-- expirado/recusado/cancelado e pausado 30min devolvem tudo.
CREATE OR REPLACE FUNCTION public.settle_duel_coins(p_duel_id UUID)
RETURNS TEXT
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  d public.duels%ROWTYPE;
  c_correct INTEGER; c_duration INTEGER;
  o_correct INTEGER; o_duration INTEGER;
  winner_side TEXT; winner_id UUID; loser_id UUID;
  pot INTEGER; winning_pool INTEGER; losing_pool INTEGER;
  floor_total INTEGER; remainder_coins INTEGER;
  cfg public.coin_settings%ROWTYPE;
  reward_coins INTEGER; rewarded_today INTEGER;
  bet RECORD; entry RECORD;
BEGIN
  SELECT * INTO cfg FROM public.coin_settings WHERE id = 1;
  SELECT * INTO d FROM public.duels WHERE id = p_duel_id FOR UPDATE;
  IF NOT FOUND THEN RETURN 'none'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.duel_coin_entries
                  WHERE duel_id = p_duel_id AND status = 'held')
     AND NOT EXISTS (SELECT 1 FROM public.duel_coin_bets
                      WHERE duel_id = p_duel_id AND status = 'open') THEN
    RETURN 'none';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtext('coins:' || u.user_id::text))
    FROM (SELECT user_id FROM public.duel_coin_entries
           WHERE duel_id = p_duel_id AND status = 'held'
          UNION
          SELECT user_id FROM public.duel_coin_bets
           WHERE duel_id = p_duel_id AND status = 'open'
          ORDER BY 1) u;

  SELECT t.correct_count, t.duration_seconds INTO c_correct, c_duration
    FROM public.quiz_attempts t
   WHERE t.duel_id = p_duel_id AND t.user_id = d.creator_id
     AND t.mode = 'duel' AND t.finished_at IS NOT NULL
   ORDER BY t.finished_at DESC LIMIT 1;
  SELECT t.correct_count, t.duration_seconds INTO o_correct, o_duration
    FROM public.quiz_attempts t
   WHERE t.duel_id = p_duel_id AND t.user_id = d.opponent_id
     AND t.mode = 'duel' AND t.finished_at IS NOT NULL
   ORDER BY t.finished_at DESC LIMIT 1;

  IF d.status = 'expired'
     OR (c_correct IS NULL OR o_correct IS NULL) AND (
          d.expires_at < now()
          OR (d.starts_at IS NOT NULL
              AND d.starts_at < now() - interval '30 minutes')) THEN
    FOR entry IN SELECT * FROM public.duel_coin_entries
                  WHERE duel_id = p_duel_id AND status = 'held' LOOP
      UPDATE public.duel_coin_entries
         SET status = 'refunded', payout_coins = entry.amount,
             settled_at = now()
       WHERE id = entry.id;
      PERFORM public.coin_credit(
        entry.user_id, entry.amount, 'entry_refund', p_duel_id,
        'entry-refund:' || p_duel_id::text || ':' || entry.user_id::text,
        'Entrada do duelo devolvida');
    END LOOP;
    FOR bet IN SELECT * FROM public.duel_coin_bets
                WHERE duel_id = p_duel_id AND status = 'open' LOOP
      UPDATE public.duel_coin_bets
         SET status = 'refunded', payout_coins = bet.stake,
             settled_at = now()
       WHERE id = bet.id;
      PERFORM public.coin_credit(
        bet.user_id, bet.stake, 'bet_refund', p_duel_id,
        'bet-refund:' || bet.id::text,
        CASE WHEN bet.stake = 0 THEN 'Palpite grátis cancelado' ELSE 'Aposta de moedas devolvida' END);
    END LOOP;
    RETURN 'refunded';
  END IF;

  IF c_correct IS NULL OR o_correct IS NULL THEN
    RETURN 'open';
  END IF;

  IF c_correct = o_correct
     AND coalesce(c_duration,2147483647) = coalesce(o_duration,2147483647) THEN
    FOR entry IN SELECT * FROM public.duel_coin_entries
                  WHERE duel_id = p_duel_id AND status = 'held' LOOP
      UPDATE public.duel_coin_entries
         SET status = 'refunded', payout_coins = entry.amount,
             settled_at = now()
       WHERE id = entry.id;
      PERFORM public.coin_credit(
        entry.user_id, entry.amount, 'entry_refund', p_duel_id,
        'entry-refund:' || p_duel_id::text || ':' || entry.user_id::text,
        'Empate total: entrada devolvida');
    END LOOP;
    FOR bet IN SELECT * FROM public.duel_coin_bets
                WHERE duel_id = p_duel_id AND status = 'open' LOOP
      UPDATE public.duel_coin_bets
         SET status = 'refunded', payout_coins = bet.stake,
             settled_at = now()
       WHERE id = bet.id;
      PERFORM public.coin_credit(
        bet.user_id, bet.stake, 'bet_refund', p_duel_id,
        'bet-refund:' || bet.id::text,
        CASE WHEN bet.stake = 0 THEN 'Empate total: palpite grátis sem prêmio' ELSE 'Empate total: aposta devolvida' END);
    END LOOP;
    RETURN 'refunded';
  END IF;

  winner_side := CASE
    WHEN c_correct > o_correct
      OR (c_correct = o_correct
          AND coalesce(c_duration,2147483647) < coalesce(o_duration,2147483647))
    THEN 'creator' ELSE 'opponent' END;
  winner_id := CASE WHEN winner_side = 'creator'
                    THEN d.creator_id ELSE d.opponent_id END;
  loser_id := CASE WHEN winner_side = 'creator'
                   THEN d.opponent_id ELSE d.creator_id END;

  -- Pote: só paga se os dois pagaram entrada. Se faltar um lado
  -- (duelo antigo/inconsistente), devolve quem pagou.
  SELECT coalesce(sum(amount),0)::INTEGER INTO pot
    FROM public.duel_coin_entries
   WHERE duel_id = p_duel_id AND status = 'held';
  IF EXISTS (SELECT 1 FROM public.duel_coin_entries
              WHERE duel_id = p_duel_id AND user_id = winner_id
                AND status = 'held')
     AND EXISTS (SELECT 1 FROM public.duel_coin_entries
                  WHERE duel_id = p_duel_id AND user_id = loser_id
                    AND status = 'held') THEN
    UPDATE public.duel_coin_entries
       SET status = 'won', payout_coins = pot, settled_at = now()
     WHERE duel_id = p_duel_id AND user_id = winner_id AND status = 'held';
    UPDATE public.duel_coin_entries
       SET status = 'lost', payout_coins = 0, settled_at = now()
     WHERE duel_id = p_duel_id AND user_id = loser_id AND status = 'held';
    PERFORM public.coin_credit(
      winner_id, pot, 'pot_win', p_duel_id,
      'pot-win:' || p_duel_id::text || ':' || winner_id::text,
      'Pote do duelo');
  ELSE
    FOR entry IN SELECT * FROM public.duel_coin_entries
                  WHERE duel_id = p_duel_id AND status = 'held' LOOP
      UPDATE public.duel_coin_entries
         SET status = 'refunded', payout_coins = entry.amount,
             settled_at = now()
       WHERE id = entry.id;
      PERFORM public.coin_credit(
        entry.user_id, entry.amount, 'entry_refund', p_duel_id,
        'entry-refund:' || p_duel_id::text || ':' || entry.user_id::text,
        'Entrada do duelo devolvida');
    END LOOP;
  END IF;

  -- Apostas antigas com moeda travada, se existirem de rascunho
  -- anterior, liquidam pela regra antiga. Palpite novo é grátis.
  SELECT coalesce(sum(stake) FILTER (WHERE predicted_side = winner_side),0),
         coalesce(sum(stake) FILTER (WHERE predicted_side <> winner_side),0)
    INTO winning_pool, losing_pool
    FROM public.duel_coin_bets
   WHERE duel_id = p_duel_id AND status = 'open' AND stake > 0;
  IF winning_pool = 0 OR losing_pool = 0 THEN
    FOR bet IN SELECT * FROM public.duel_coin_bets
                WHERE duel_id = p_duel_id AND status = 'open' AND stake > 0 LOOP
      UPDATE public.duel_coin_bets
         SET status = 'refunded', payout_coins = bet.stake,
             settled_at = now()
       WHERE id = bet.id;
      PERFORM public.coin_credit(
        bet.user_id, bet.stake, 'bet_refund', p_duel_id,
        'bet-refund:' || bet.id::text, 'Aposta de moedas devolvida');
    END LOOP;
  ELSE
    SELECT coalesce(sum((losing_pool * stake) / winning_pool),0)
      INTO floor_total
      FROM public.duel_coin_bets
     WHERE duel_id = p_duel_id AND status = 'open' AND stake > 0
       AND predicted_side = winner_side;
    remainder_coins := losing_pool - floor_total;

    FOR bet IN
      SELECT b.*,
             (losing_pool * b.stake) / winning_pool AS base_profit,
             row_number() OVER (
               ORDER BY ((losing_pool * b.stake) % winning_pool) DESC,
                        b.created_at ASC, b.id ASC) AS rn
        FROM public.duel_coin_bets b
       WHERE b.duel_id = p_duel_id AND b.status = 'open' AND b.stake > 0
         AND b.predicted_side = winner_side
    LOOP
      UPDATE public.duel_coin_bets
         SET status = 'won',
             payout_coins = bet.stake + bet.base_profit
               + CASE WHEN bet.rn <= remainder_coins THEN 1 ELSE 0 END,
             settled_at = now()
       WHERE id = bet.id;
      PERFORM public.coin_credit(
        bet.user_id,
        bet.stake + bet.base_profit
          + CASE WHEN bet.rn <= remainder_coins THEN 1 ELSE 0 END,
        'bet_win', p_duel_id, 'bet-win:' || bet.id::text,
        'Aposta de moedas ganha');
    END LOOP;
    UPDATE public.duel_coin_bets
       SET status = 'lost', payout_coins = 0, settled_at = now()
     WHERE duel_id = p_duel_id AND status = 'open' AND stake > 0
       AND predicted_side <> winner_side;
  END IF;

  -- Palpite grátis: acertou ganha moeda nova da casa, sem debitar
  -- ninguém. Teto diário de prêmio confere no extrato do dia
  -- (America/Sao_Paulo), na ordem em que os palpites entraram.
  FOR bet IN
    SELECT * FROM public.duel_coin_bets
     WHERE duel_id = p_duel_id AND status = 'open' AND stake = 0
     ORDER BY created_at ASC, id ASC
  LOOP
    IF bet.predicted_side <> winner_side THEN
      UPDATE public.duel_coin_bets
         SET status = 'lost', payout_coins = 0, settled_at = now()
       WHERE id = bet.id;
    ELSE
      SELECT coalesce(sum(amount),0)::INTEGER INTO rewarded_today
        FROM public.coin_ledger
       WHERE user_id = bet.user_id AND kind = 'guess_win'
         AND (created_at AT TIME ZONE 'America/Sao_Paulo')::date
           = (now() AT TIME ZONE 'America/Sao_Paulo')::date;
      reward_coins := least(
        coalesce(cfg.guess_reward_coins,10),
        greatest(coalesce(cfg.guess_daily_reward_cap,50) - rewarded_today, 0));
      UPDATE public.duel_coin_bets
         SET status = 'won', payout_coins = reward_coins,
             settled_at = now()
       WHERE id = bet.id;
      IF reward_coins > 0 THEN
        PERFORM public.coin_credit(
          bet.user_id, reward_coins, 'guess_win', p_duel_id,
          'guess-win:' || bet.id::text,
          'Palpite grátis certo na arquibancada');
      END IF;
    END IF;
  END LOOP;
  RETURN 'settled';
END $$;
REVOKE ALL ON FUNCTION public.settle_duel_coins(UUID)
  FROM PUBLIC, anon, authenticated;

-- Criar duelo cobra a entrada do criador (20). Sem moeda, não cria.
-- Base: migration 12 (10/25, sorteio inteligente, Premium).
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
  IF NOT public.duel_user_is_premium(auth.uid()) THEN
    RAISE EXCEPTION 'premium necessario para jogar duelo';
  END IF;
  IF p_opponent IS NOT NULL AND p_opponent = auth.uid() THEN
    RAISE EXCEPTION 'escolha um amigo para duelar';
  END IF;
  IF p_opponent IS NOT NULL AND NOT public.duel_user_is_premium(p_opponent) THEN
    RAISE EXCEPTION 'amigo ainda nao assinante para jogar duelo';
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
GRANT EXECUTE ON FUNCTION public.create_duel(TEXT, UUID, INTEGER) TO authenticated;

-- Aceitar cobra a entrada do oponente (20) e confirma a do criador.
-- Sem moeda dos dois lados, o duelo não começa. Base: migration 12.
CREATE OR REPLACE FUNCTION public.accept_duel(p_duel_id UUID)
RETURNS TABLE(accepted_at TIMESTAMPTZ, starts_at TIMESTAMPTZ, server_now TIMESTAMPTZ)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE d public.duels%ROWTYPE; v_ids UUID[];
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'login necessario'; END IF;
  IF NOT public.duel_user_is_premium(auth.uid()) THEN
    RAISE EXCEPTION 'premium necessario para jogar duelo';
  END IF;
  SELECT * INTO d FROM public.duels WHERE id = p_duel_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'duelo nao encontrado'; END IF;
  IF d.accepted_at IS NULL AND d.status = 'open'
     AND ((d.opponent_id IS NOT NULL AND d.created_at < now() - interval '24 hours')
          OR d.expires_at < now()) THEN
    UPDATE public.duels SET status = 'expired' WHERE id = p_duel_id;
    RAISE EXCEPTION 'chamada expirada';
  END IF;
  IF d.status <> 'open' AND d.accepted_at IS NULL THEN
    RAISE EXCEPTION 'chamada expirada';
  END IF;
  IF auth.uid() = d.creator_id THEN
    RAISE EXCEPTION 'criador aguarda o aceite do amigo';
  END IF;
  IF NOT public.duel_user_is_premium(d.creator_id) THEN
    RAISE EXCEPTION 'criador nao assinante para jogar duelo';
  END IF;
  IF d.opponent_id IS NOT NULL AND d.opponent_id <> auth.uid() THEN
    RAISE EXCEPTION 'duelo ja tem oponente';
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

  IF d.accepted_at IS NULL AND coalesce(d.coin_entry_amount,0) > 0 THEN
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

-- Liquidar no fim da tentativa e devolver em recusa/cancelamento/
-- expiração (status vira expired nos três casos).
CREATE OR REPLACE FUNCTION public.duel_coins_on_attempt_finish()
RETURNS TRIGGER
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NEW.mode = 'duel' AND NEW.duel_id IS NOT NULL
     AND NEW.finished_at IS NOT NULL AND OLD.finished_at IS NULL THEN
    PERFORM public.settle_duel_coins(NEW.duel_id);
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS duel_coins_attempt_finish_trigger ON public.quiz_attempts;
CREATE TRIGGER duel_coins_attempt_finish_trigger
  AFTER UPDATE OF finished_at ON public.quiz_attempts
  FOR EACH ROW EXECUTE FUNCTION public.duel_coins_on_attempt_finish();

CREATE OR REPLACE FUNCTION public.duel_coins_on_duel_expire()
RETURNS TRIGGER
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NEW.status = 'expired' AND OLD.status <> 'expired' THEN
    PERFORM public.settle_duel_coins(NEW.id);
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS duel_coins_duel_expire_trigger ON public.duels;
CREATE TRIGGER duel_coins_duel_expire_trigger
  AFTER UPDATE OF status ON public.duels
  FOR EACH ROW EXECUTE FUNCTION public.duel_coins_on_duel_expire();

-- Carteira: saldo, regras e valores travados. Abrir credita o
-- período da assinatura se ainda não creditou.
DROP FUNCTION IF EXISTS public.my_coins();
CREATE FUNCTION public.my_coins()
RETURNS TABLE(
  balance INTEGER, subscription_coins INTEGER, entry_coins INTEGER,
  is_subscriber BOOLEAN, held_entry_coins INTEGER,
  subscription_total INTEGER, pot_wins INTEGER, guesses_won INTEGER,
  guess_reward_coins INTEGER, guess_daily_limit INTEGER,
  guess_daily_reward_cap INTEGER, daily_guesses INTEGER,
  daily_guess_reward INTEGER)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE cfg public.coin_settings%ROWTYPE;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'login necessario'; END IF;
  PERFORM public.coin_grant_subscription(auth.uid());
  SELECT * INTO cfg FROM public.coin_settings WHERE id = 1;
  RETURN QUERY SELECT
    public.coin_balance(auth.uid()),
    cfg.subscription_coins,
    cfg.entry_coins,
    public.coin_user_is_subscriber(auth.uid()),
    coalesce((SELECT sum(amount)::INTEGER FROM public.duel_coin_entries
               WHERE user_id = auth.uid() AND status = 'held'),0),
    coalesce((SELECT sum(amount)::INTEGER FROM public.coin_ledger
               WHERE user_id = auth.uid() AND kind = 'subscription'),0),
    coalesce((SELECT count(*)::INTEGER FROM public.duel_coin_entries
               WHERE user_id = auth.uid() AND status = 'won'),0),
    coalesce((SELECT count(*)::INTEGER FROM public.duel_coin_bets
               WHERE user_id = auth.uid() AND status = 'won' AND stake = 0),0),
    cfg.guess_reward_coins,
    cfg.guess_daily_limit,
    cfg.guess_daily_reward_cap,
    coalesce((SELECT count(*)::INTEGER FROM public.duel_coin_bets
               WHERE user_id = auth.uid() AND stake = 0
                 AND (created_at AT TIME ZONE 'America/Sao_Paulo')::date
                   = (now() AT TIME ZONE 'America/Sao_Paulo')::date),0),
    coalesce((SELECT sum(amount)::INTEGER FROM public.coin_ledger
               WHERE user_id = auth.uid() AND kind = 'guess_win'
                 AND (created_at AT TIME ZONE 'America/Sao_Paulo')::date
                   = (now() AT TIME ZONE 'America/Sao_Paulo')::date),0);
END $$;
REVOKE ALL ON FUNCTION public.my_coins() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.my_coins() TO authenticated;

-- Extrato com saldo depois de cada movimento.
CREATE OR REPLACE FUNCTION public.my_coin_statement(p_limit INTEGER DEFAULT 30)
RETURNS TABLE(
  id UUID, amount INTEGER, kind TEXT, description TEXT,
  duel_id UUID, balance_after INTEGER, created_at TIMESTAMPTZ)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT l.id, l.amount, l.kind, l.description, l.duel_id,
         (sum(l.amount) OVER (
            PARTITION BY l.user_id ORDER BY l.created_at, l.id
            ROWS BETWEEN UNBOUNDED PRECEDING AND CURRENT ROW))::INTEGER,
         l.created_at
    FROM public.coin_ledger l
   WHERE l.user_id = auth.uid()
   ORDER BY l.created_at DESC, l.id DESC
   LIMIT greatest(1, least(coalesce(p_limit,30), 100))
$$;
REVOKE ALL ON FUNCTION public.my_coin_statement(INTEGER) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.my_coin_statement(INTEGER) TO authenticated;

-- Ranking de moedas: saldo primeiro, desempate por potes ganhos.
DROP FUNCTION IF EXISTS public.coin_ranking(INTEGER);
CREATE FUNCTION public.coin_ranking(p_limit INTEGER DEFAULT 10)
RETURNS TABLE(
  user_id UUID, name TEXT, avatar_url TEXT, balance INTEGER,
  pot_wins BIGINT, guesses_won BIGINT)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT l.user_id,
         coalesce(p.name,'Aluno'),
         p.avatar_url,
         sum(l.amount)::INTEGER,
         coalesce((SELECT count(*) FROM public.duel_coin_entries e
                    WHERE e.user_id = l.user_id AND e.status = 'won'),0),
         coalesce((SELECT count(*) FROM public.duel_coin_bets b
                    WHERE b.user_id = l.user_id AND b.status = 'won'
                      AND b.stake = 0),0)
    FROM public.coin_ledger l
    LEFT JOIN public.profiles p ON p.id = l.user_id
   WHERE auth.uid() IS NOT NULL
   GROUP BY l.user_id, p.name, p.avatar_url
   ORDER BY sum(l.amount) DESC, 5 DESC, 6 DESC
   LIMIT greatest(1, least(coalesce(p_limit,10), 20))
$$;
REVOKE ALL ON FUNCTION public.coin_ranking(INTEGER) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.coin_ranking(INTEGER) TO authenticated;

-- Estado das moedas de um duelo: pote dos jogadores, palpites
-- grátis da arquibancada, meu palpite e janela de 30 segundos.
-- Abrir liquida terminado/pausado/expirado.
DROP FUNCTION IF EXISTS public.place_duel_coin_bet(UUID,TEXT,INTEGER);
DROP FUNCTION IF EXISTS public.duel_coin_state(UUID);
CREATE FUNCTION public.duel_coin_state(p_duel_id UUID)
RETURNS TABLE(
  guessing_open BOOLEAN, closes_at TIMESTAMPTZ, reason TEXT,
  creator_guesses INTEGER, opponent_guesses INTEGER,
  my_side TEXT, my_status TEXT, my_payout INTEGER,
  balance INTEGER, held_coins INTEGER,
  daily_guesses INTEGER, daily_guess_reward INTEGER,
  guess_reward_coins INTEGER, guess_daily_limit INTEGER,
  guess_daily_reward_cap INTEGER, guess_window_seconds INTEGER,
  settlement TEXT, winner_side TEXT,
  entry_coins INTEGER, pot_coins INTEGER,
  creator_entry_status TEXT, opponent_entry_status TEXT,
  my_entry_status TEXT, my_entry_payout INTEGER)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  d public.duels%ROWTYPE;
  cfg public.coin_settings%ROWTYPE;
  c_finished BOOLEAN; o_finished BOOLEAN;
  v_daily_guesses INTEGER; v_daily_reward INTEGER;
  pair_today INTEGER; pair_week INTEGER;
  v_reason TEXT; v_winner TEXT; v_settlement TEXT;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'login necessario'; END IF;
  PERFORM public.coin_grant_subscription(auth.uid());
  PERFORM public.settle_duel_coins(p_duel_id);
  SELECT * INTO cfg FROM public.coin_settings WHERE id = 1;
  SELECT * INTO d FROM public.duels WHERE id = p_duel_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'duelo nao encontrado'; END IF;

  c_finished := EXISTS (SELECT 1 FROM public.quiz_attempts t
    WHERE t.duel_id = p_duel_id AND t.user_id = d.creator_id
      AND t.mode = 'duel' AND t.finished_at IS NOT NULL);
  o_finished := EXISTS (SELECT 1 FROM public.quiz_attempts t
    WHERE t.duel_id = p_duel_id AND t.user_id = d.opponent_id
      AND t.mode = 'duel' AND t.finished_at IS NOT NULL);

  IF c_finished AND o_finished THEN
    SELECT CASE
      WHEN ca.correct_count = oa.correct_count
       AND coalesce(ca.duration_seconds,2147483647)
         = coalesce(oa.duration_seconds,2147483647) THEN 'tie'
      WHEN ca.correct_count > oa.correct_count
        OR (ca.correct_count = oa.correct_count
            AND coalesce(ca.duration_seconds,2147483647)
              < coalesce(oa.duration_seconds,2147483647)) THEN 'creator'
      ELSE 'opponent' END INTO v_winner
      FROM (SELECT correct_count, duration_seconds FROM public.quiz_attempts
             WHERE duel_id = p_duel_id AND user_id = d.creator_id
               AND mode = 'duel' AND finished_at IS NOT NULL
             ORDER BY finished_at DESC LIMIT 1) ca,
           (SELECT correct_count, duration_seconds FROM public.quiz_attempts
             WHERE duel_id = p_duel_id AND user_id = d.opponent_id
               AND mode = 'duel' AND finished_at IS NOT NULL
             ORDER BY finished_at DESC LIMIT 1) oa;
  END IF;

  SELECT CASE
    WHEN count(*) = 0 THEN 'none'
    WHEN count(*) FILTER (WHERE status = 'open') > 0 THEN 'open'
    WHEN count(*) FILTER (WHERE status IN ('won','lost')) > 0 THEN 'settled'
    ELSE 'refunded' END INTO v_settlement
    FROM public.duel_coin_bets WHERE duel_id = p_duel_id;

  SELECT count(*)::INTEGER INTO v_daily_guesses
    FROM public.duel_coin_bets
   WHERE user_id = auth.uid() AND stake = 0
     AND (created_at AT TIME ZONE 'America/Sao_Paulo')::date
       = (now() AT TIME ZONE 'America/Sao_Paulo')::date;
  SELECT coalesce(sum(amount),0)::INTEGER INTO v_daily_reward
    FROM public.coin_ledger
   WHERE user_id = auth.uid() AND kind = 'guess_win'
     AND (created_at AT TIME ZONE 'America/Sao_Paulo')::date
       = (now() AT TIME ZONE 'America/Sao_Paulo')::date;

  SELECT count(*) FILTER (
           WHERE (b.created_at AT TIME ZONE 'America/Sao_Paulo')::date
               = (now() AT TIME ZONE 'America/Sao_Paulo')::date)::INTEGER,
         count(*)::INTEGER
    INTO pair_today, pair_week
    FROM public.duel_coin_bets b
    JOIN public.duels other ON other.id = b.duel_id
   WHERE b.user_id = auth.uid() AND b.stake = 0
     AND b.duel_id <> p_duel_id
     AND b.created_at >= now() - interval '7 days'
     AND d.opponent_id IS NOT NULL
     AND ((other.creator_id = d.creator_id AND other.opponent_id = d.opponent_id)
       OR (other.creator_id = d.opponent_id AND other.opponent_id = d.creator_id));

  v_reason := CASE
    WHEN auth.uid() IN (d.creator_id, d.opponent_id)
      THEN 'Jogador não palpita no próprio duelo. Sua entrada já está no pote.'
    WHEN EXISTS (SELECT 1 FROM public.duel_coin_bets
                  WHERE duel_id = p_duel_id AND user_id = auth.uid())
      THEN 'Seu palpite grátis já está registrado'
    WHEN d.opponent_id IS NULL OR d.accepted_at IS NULL OR d.starts_at IS NULL
      THEN 'Palpite abre quando o amigo aceitar o duelo'
    WHEN d.status = 'expired' OR d.expires_at < now()
      THEN 'Esse duelo já acabou'
    WHEN now() < d.starts_at
      THEN 'Palpite abre quando o duelo começar'
    WHEN c_finished AND o_finished THEN 'Esse duelo já terminou'
    WHEN now() > d.starts_at + make_interval(secs => cfg.guess_window_seconds)
      THEN 'Palpite fechado: só vale nos primeiros 30 segundos'
    WHEN v_daily_guesses >= cfg.guess_daily_limit
      THEN 'Limite de hoje: ' || cfg.guess_daily_limit || ' palpites grátis'
    WHEN pair_today >= 1 OR pair_week >= 2
      THEN 'Você já palpitou nesse par de amigos. Espera o próximo par'
    ELSE NULL END;

  RETURN QUERY SELECT
    v_reason IS NULL,
    CASE WHEN d.starts_at IS NULL THEN NULL
         ELSE d.starts_at + make_interval(secs => cfg.guess_window_seconds) END,
    v_reason,
    coalesce((SELECT count(*)::INTEGER FROM public.duel_coin_bets
               WHERE duel_id = p_duel_id AND predicted_side = 'creator'
                 AND stake = 0),0),
    coalesce((SELECT count(*)::INTEGER FROM public.duel_coin_bets
               WHERE duel_id = p_duel_id AND predicted_side = 'opponent'
                 AND stake = 0),0),
    (SELECT predicted_side FROM public.duel_coin_bets
      WHERE duel_id = p_duel_id AND user_id = auth.uid()),
    (SELECT status FROM public.duel_coin_bets
      WHERE duel_id = p_duel_id AND user_id = auth.uid()),
    (SELECT payout_coins FROM public.duel_coin_bets
      WHERE duel_id = p_duel_id AND user_id = auth.uid()),
    public.coin_balance(auth.uid()),
    coalesce((SELECT sum(amount)::INTEGER FROM public.duel_coin_entries
               WHERE user_id = auth.uid() AND status = 'held'),0),
    v_daily_guesses,
    v_daily_reward,
    cfg.guess_reward_coins,
    cfg.guess_daily_limit,
    cfg.guess_daily_reward_cap,
    cfg.guess_window_seconds,
    v_settlement,
    v_winner,
    coalesce(d.coin_entry_amount,0),
    coalesce((SELECT sum(amount)::INTEGER FROM public.duel_coin_entries
               WHERE duel_id = p_duel_id AND status IN ('held','won')),0),
    (SELECT status FROM public.duel_coin_entries
      WHERE duel_id = p_duel_id AND user_id = d.creator_id),
    (SELECT status FROM public.duel_coin_entries
      WHERE duel_id = p_duel_id AND user_id = d.opponent_id),
    (SELECT status FROM public.duel_coin_entries
      WHERE duel_id = p_duel_id AND user_id = auth.uid()),
    (SELECT payout_coins FROM public.duel_coin_entries
      WHERE duel_id = p_duel_id AND user_id = auth.uid());
END $$;
REVOKE ALL ON FUNCTION public.duel_coin_state(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.duel_coin_state(UUID) TO authenticated;

-- Palpite grátis na arquibancada: só espectador, só nos primeiros
-- 30 segundos, sem debitar moeda. Máx. 5 palpites por dia, mesmo
-- par no máximo 1 por dia e 2 em 7 dias. Acertou ganha 10 moedas
-- grátis na liquidação, teto de 50 moedas ganhas por dia.
CREATE OR REPLACE FUNCTION public.place_duel_coin_guess(
  p_duel_id UUID, p_side TEXT)
RETURNS TABLE(
  guessing_open BOOLEAN, closes_at TIMESTAMPTZ, reason TEXT,
  creator_guesses INTEGER, opponent_guesses INTEGER,
  my_side TEXT, my_status TEXT, my_payout INTEGER,
  balance INTEGER, held_coins INTEGER,
  daily_guesses INTEGER, daily_guess_reward INTEGER,
  guess_reward_coins INTEGER, guess_daily_limit INTEGER,
  guess_daily_reward_cap INTEGER, guess_window_seconds INTEGER,
  settlement TEXT, winner_side TEXT,
  entry_coins INTEGER, pot_coins INTEGER,
  creator_entry_status TEXT, opponent_entry_status TEXT,
  my_entry_status TEXT, my_entry_payout INTEGER)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  d public.duels%ROWTYPE;
  cfg public.coin_settings%ROWTYPE;
  daily_count INTEGER;
  pair_today INTEGER; pair_week INTEGER;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'login necessario'; END IF;
  IF p_side NOT IN ('creator','opponent') THEN
    RAISE EXCEPTION 'Escolha quem você acha que ganha';
  END IF;
  SELECT * INTO cfg FROM public.coin_settings WHERE id = 1;

  SELECT * INTO d FROM public.duels WHERE id = p_duel_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'duelo nao encontrado'; END IF;
  PERFORM pg_advisory_xact_lock(hashtext('coins:' || auth.uid()::text));

  IF auth.uid() IN (d.creator_id, d.opponent_id) THEN
    RAISE EXCEPTION 'Jogador não palpita no próprio duelo';
  END IF;
  IF d.opponent_id IS NULL OR d.accepted_at IS NULL OR d.starts_at IS NULL THEN
    RAISE EXCEPTION 'Palpite abre quando o amigo aceitar o duelo';
  END IF;
  IF d.status = 'expired' OR d.expires_at < now() THEN
    RAISE EXCEPTION 'Esse duelo já acabou';
  END IF;
  IF now() < d.starts_at THEN
    RAISE EXCEPTION 'Palpite abre quando o duelo começar';
  END IF;
  IF now() > d.starts_at + make_interval(secs => cfg.guess_window_seconds) THEN
    RAISE EXCEPTION 'Palpite fechado: só vale nos primeiros 30 segundos';
  END IF;
  IF EXISTS (SELECT 1 FROM public.duel_coin_bets
              WHERE duel_id = p_duel_id AND user_id = auth.uid()) THEN
    RAISE EXCEPTION 'Seu palpite grátis já está registrado';
  END IF;
  IF EXISTS (SELECT 1 FROM public.quiz_attempts t
              WHERE t.duel_id = p_duel_id AND t.mode = 'duel'
                AND t.finished_at IS NOT NULL) THEN
    RAISE EXCEPTION 'Esse duelo já terminou';
  END IF;

  SELECT count(*)::INTEGER INTO daily_count
    FROM public.duel_coin_bets
   WHERE user_id = auth.uid() AND stake = 0
     AND (created_at AT TIME ZONE 'America/Sao_Paulo')::date
       = (now() AT TIME ZONE 'America/Sao_Paulo')::date;
  IF daily_count >= cfg.guess_daily_limit THEN
    RAISE EXCEPTION 'Limite de hoje: % palpites grátis', cfg.guess_daily_limit;
  END IF;

  SELECT count(*) FILTER (
           WHERE (b.created_at AT TIME ZONE 'America/Sao_Paulo')::date
               = (now() AT TIME ZONE 'America/Sao_Paulo')::date)::INTEGER,
         count(*)::INTEGER
    INTO pair_today, pair_week
    FROM public.duel_coin_bets b
    JOIN public.duels other ON other.id = b.duel_id
   WHERE b.user_id = auth.uid() AND b.stake = 0
     AND b.created_at >= now() - interval '7 days'
     AND ((other.creator_id = d.creator_id AND other.opponent_id = d.opponent_id)
       OR (other.creator_id = d.opponent_id AND other.opponent_id = d.creator_id));
  IF pair_today >= 1 OR pair_week >= 2 THEN
    RAISE EXCEPTION 'Você já palpitou nesse par de amigos. Espera o próximo par';
  END IF;

  INSERT INTO public.duel_coin_bets(duel_id, user_id, predicted_side, stake)
  VALUES (p_duel_id, auth.uid(), p_side, 0);

  RETURN QUERY SELECT * FROM public.duel_coin_state(p_duel_id);
END $$;
REVOKE ALL ON FUNCTION public.place_duel_coin_guess(UUID,TEXT)
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.place_duel_coin_guess(UUID,TEXT)
  TO authenticated;

-- Ponto não aposta mais: fecha novas apostas com pontos, mantendo a
-- liquidação dos palpites antigos já abertos. Espectador agora só
-- palpita grátis em moedas, sem apostar saldo.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_proc
              WHERE pronamespace = 'public'::regnamespace
                AND proname = 'place_duel_bet') THEN
    REVOKE ALL ON FUNCTION public.place_duel_bet(UUID,TEXT,INTEGER)
      FROM PUBLIC, anon, authenticated;
  END IF;
END $$;

NOTIFY pgrst, 'reload schema';
