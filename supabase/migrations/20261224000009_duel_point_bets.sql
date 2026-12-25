-- Palpite com pontos da Comunidade no duelo (teste, só HOMOLOGAÇÃO).
-- Sem dinheiro e sem criar ponto novo: espectador aposta 2, 5 ou 10
-- pontos já ganhos. O valor fica travado no saldo; quem acerta recebe
-- a aposta de volta + parte proporcional do pool de quem errou.
-- Empate, pool de um lado só, duelo cancelado/expirado ou pausado
-- devolvem tudo. Teto de saldo de 150 continua valendo no lucro.
-- Jogador não aposta no próprio duelo. Janela curta: até 1 minuto
-- depois do início sincronizado, placar ainda inicial (máx. 4
-- respostas somadas, máx. 3 por lado, diferença de acertos até 2).
-- Limites anti-abuso: 1 palpite por duelo, máx. 3 palpites e 20
-- pontos apostados por dia, máx. 1 por dia e 2 em 7 dias no mesmo
-- par de jogadores. Aplicar manualmente SÓ no Supabase de
-- HOMOLOGAÇÃO (ref gshegbecgsalstsebqjq). Produção não.

CREATE TABLE IF NOT EXISTS public.duel_point_bets (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  duel_id UUID NOT NULL REFERENCES public.duels(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  predicted_side TEXT NOT NULL CHECK (predicted_side IN ('creator','opponent')),
  stake INTEGER NOT NULL CHECK (stake IN (2,5,10)),
  status TEXT NOT NULL DEFAULT 'open'
    CHECK (status IN ('open','won','lost','refunded')),
  payout_points INTEGER NOT NULL DEFAULT 0 CHECK (payout_points >= 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  settled_at TIMESTAMPTZ,
  UNIQUE (duel_id, user_id)
);
CREATE INDEX IF NOT EXISTS idx_duel_point_bets_user
  ON public.duel_point_bets(user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_duel_point_bets_duel
  ON public.duel_point_bets(duel_id, status);
ALTER TABLE public.duel_point_bets ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.duel_point_bets FROM anon, authenticated;
-- Sem policies: leitura/escrita só pelas RPCs SECURITY DEFINER abaixo.

-- Saldo gastável passa a descontar palpite aberto/perdido e somar só
-- o lucro de palpite ganho (aposta de volta não é ponto novo).
-- Palpite devolvido não mexe no saldo. Assim o valor apostado fica
-- travado: não dá para trocar por acesso enquanto o duelo não fecha.
CREATE OR REPLACE FUNCTION public.community_points_balance(p_user UUID)
RETURNS INTEGER AS $$
  SELECT
    coalesce((
      SELECT sum(l.points)
      FROM public.community_points_ledger l
      JOIN public.community_answers a ON a.id = l.answer_id
      JOIN public.community_questions q ON q.id = a.question_id
      WHERE l.user_id = p_user
        AND NOT EXISTS (
          SELECT 1 FROM public.community_reports r WHERE r.answer_id = l.answer_id
        )
        AND (
          (l.kind = 'answer'
            AND char_length(trim(a.body)) >= (
              SELECT min_answer_chars FROM public.community_points_settings WHERE id = 1
            ))
          OR (l.kind = 'accepted' AND q.accepted_answer_id = l.answer_id)
          OR (l.kind = 'trust' AND EXISTS (
            SELECT 1 FROM public.community_answer_votes v
            WHERE v.answer_id = l.answer_id
              AND v.user_id = l.source_user_id
              AND v.trust
          ))
        )
    ), 0)
    - coalesce((
      SELECT sum(points_spent)
      FROM public.community_points_redemptions
      WHERE user_id = p_user
    ), 0)
    + coalesce((
      SELECT sum(CASE
        WHEN b.status IN ('open','lost') THEN -b.stake
        WHEN b.status = 'won' THEN b.payout_points - b.stake
        ELSE 0 END)
      FROM public.duel_point_bets b
      WHERE b.user_id = p_user
    ), 0);
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public;

-- Crédito novo respeita o teto contando também o valor travado em
-- palpites abertos (que pode voltar), para devolução/lucro não
-- furarem o teto de 150. Lock por usuário serializa com aposta,
-- troca e liquidação do pool.
CREATE OR REPLACE FUNCTION public.award_community_points(
  p_user UUID,
  p_answer UUID,
  p_kind TEXT,
  p_points INTEGER,
  p_source UUID DEFAULT NULL
) RETURNS INTEGER AS $$
DECLARE
  cfg public.community_points_settings%ROWTYPE;
  amount INTEGER;
  held INTEGER;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtext('community_points:' || p_user::text));
  SELECT * INTO cfg FROM public.community_points_settings WHERE id = 1;
  SELECT coalesce(sum(stake),0) INTO held
    FROM public.duel_point_bets
   WHERE user_id = p_user AND status = 'open';
  amount := least(
    p_points,
    cfg.balance_cap - (public.community_points_balance(p_user) + held),
    cfg.daily_cap - public.community_points_daily_earned(p_user)
  );
  IF amount <= 0 THEN
    RETURN 0;
  END IF;
  INSERT INTO public.community_points_ledger (user_id, answer_id, kind, points, source_user_id)
  VALUES (p_user, p_answer, p_kind, amount, p_source)
  ON CONFLICT DO NOTHING;
  IF NOT FOUND THEN
    RETURN 0;
  END IF;
  RETURN amount;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public;

-- Liquidação idempotente e transacional. Chamada pelo gatilho de
-- fim de tentativa, pelo cancelamento e ao abrir o estado do
-- palpite (cobre duelo pausado/expirado sem ninguém terminar).
CREATE OR REPLACE FUNCTION public.settle_duel_point_bets(p_duel_id UUID)
RETURNS TEXT
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  d public.duels%ROWTYPE;
  c_correct INTEGER; c_duration INTEGER;
  o_correct INTEGER; o_duration INTEGER;
  winner_side TEXT;
  winning_pool INTEGER; losing_pool INTEGER;
  floor_total INTEGER; remainder_points INTEGER;
  bet RECORD; cfg public.community_points_settings%ROWTYPE;
  held INTEGER; room INTEGER; profit INTEGER;
BEGIN
  SELECT * INTO d FROM public.duels WHERE id = p_duel_id FOR UPDATE;
  IF NOT FOUND THEN RETURN 'none'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.duel_point_bets
                  WHERE duel_id = p_duel_id AND status = 'open') THEN
    RETURN 'none';
  END IF;

  -- Trava todos os apostadores em ordem fixa antes de mexer no saldo.
  PERFORM pg_advisory_xact_lock(hashtext('community_points:' || u.user_id::text))
    FROM (SELECT DISTINCT user_id FROM public.duel_point_bets
           WHERE duel_id = p_duel_id AND status = 'open'
           ORDER BY user_id) u;

  IF d.status = 'expired' OR d.expires_at < now() THEN
    UPDATE public.duel_point_bets
       SET status = 'refunded', payout_points = stake, settled_at = now()
     WHERE duel_id = p_duel_id AND status = 'open';
    RETURN 'refunded';
  END IF;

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

  IF c_correct IS NULL OR o_correct IS NULL THEN
    -- Pausado há mais de 30 minutos sem os dois terminarem: devolve.
    IF d.starts_at IS NOT NULL AND d.starts_at < now() - interval '30 minutes' THEN
      UPDATE public.duel_point_bets
         SET status = 'refunded', payout_points = stake, settled_at = now()
       WHERE duel_id = p_duel_id AND status = 'open';
      RETURN 'refunded';
    END IF;
    RETURN 'open';
  END IF;

  IF c_correct = o_correct
     AND coalesce(c_duration, 2147483647) = coalesce(o_duration, 2147483647) THEN
    UPDATE public.duel_point_bets
       SET status = 'refunded', payout_points = stake, settled_at = now()
     WHERE duel_id = p_duel_id AND status = 'open';
    RETURN 'refunded';
  END IF;

  winner_side := CASE
    WHEN c_correct > o_correct
      OR (c_correct = o_correct
          AND coalesce(c_duration, 2147483647) < coalesce(o_duration, 2147483647))
    THEN 'creator' ELSE 'opponent' END;

  SELECT coalesce(sum(stake) FILTER (WHERE predicted_side = winner_side),0),
         coalesce(sum(stake) FILTER (WHERE predicted_side <> winner_side),0)
    INTO winning_pool, losing_pool
    FROM public.duel_point_bets
   WHERE duel_id = p_duel_id AND status = 'open';

  -- Pool de um lado só não tem de quem tirar ponto: devolve tudo,
  -- sem criar ponto do nada nem queimar aposta sem contrapartida.
  IF winning_pool = 0 OR losing_pool = 0 THEN
    UPDATE public.duel_point_bets
       SET status = 'refunded', payout_points = stake, settled_at = now()
     WHERE duel_id = p_duel_id AND status = 'open';
    RETURN 'refunded';
  END IF;

  SELECT * INTO cfg FROM public.community_points_settings WHERE id = 1;
  SELECT coalesce(sum((losing_pool * stake) / winning_pool),0) INTO floor_total
    FROM public.duel_point_bets
   WHERE duel_id = p_duel_id AND status = 'open'
     AND predicted_side = winner_side;
  remainder_points := losing_pool - floor_total;

  -- Vencedores: aposta de volta + fatia proporcional do pool
  -- perdedor. Resto da divisão inteira vai 1 ponto por vez para as
  -- maiores frações (desempate por ordem de aposta). Lucro corta no
  -- teto de saldo; o excedente não vira ponto.
  FOR bet IN
    SELECT b.*,
           (losing_pool * b.stake) / winning_pool AS base_profit,
           row_number() OVER (
             ORDER BY ((losing_pool * b.stake) % winning_pool) DESC,
                      b.created_at ASC, b.id ASC) AS rn
      FROM public.duel_point_bets b
     WHERE b.duel_id = p_duel_id AND b.status = 'open'
       AND b.predicted_side = winner_side
  LOOP
    profit := bet.base_profit + CASE WHEN bet.rn <= remainder_points THEN 1 ELSE 0 END;
    SELECT coalesce(sum(stake),0) INTO held
      FROM public.duel_point_bets
     WHERE user_id = bet.user_id AND status = 'open';
    room := cfg.balance_cap
      - (public.community_points_balance(bet.user_id) + held);
    profit := least(profit, greatest(room, 0));
    UPDATE public.duel_point_bets
       SET status = 'won', payout_points = bet.stake + profit,
           settled_at = now()
     WHERE id = bet.id;
  END LOOP;

  UPDATE public.duel_point_bets
     SET status = 'lost', payout_points = 0, settled_at = now()
   WHERE duel_id = p_duel_id AND status = 'open'
     AND predicted_side <> winner_side;
  RETURN 'settled';
END $$;

-- Estado do palpite para a arquibancada: pool dos dois lados, meu
-- palpite, saldo gastável, valor travado e se a janela está aberta.
-- Abrir o estado liquida duelo já terminado/pausado/expirado.
CREATE OR REPLACE FUNCTION public.duel_bet_state(p_duel_id UUID)
RETURNS TABLE(
  betting_open BOOLEAN, closes_at TIMESTAMPTZ, reason TEXT,
  creator_pool INTEGER, opponent_pool INTEGER,
  creator_bettors INTEGER, opponent_bettors INTEGER,
  my_side TEXT, my_stake INTEGER, my_status TEXT, my_payout INTEGER,
  balance INTEGER, held_points INTEGER,
  daily_staked INTEGER, daily_bets INTEGER,
  settlement TEXT, winner_side TEXT
)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  d public.duels%ROWTYPE;
  c_answered INTEGER; o_answered INTEGER;
  c_correct INTEGER; o_correct INTEGER;
  c_finished BOOLEAN; o_finished BOOLEAN;
  v_reason TEXT; v_open BOOLEAN;
  v_winner TEXT; v_settlement TEXT;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'login necessario'; END IF;
  PERFORM public.settle_duel_point_bets(p_duel_id);
  SELECT * INTO d FROM public.duels WHERE id = p_duel_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'duelo nao encontrado'; END IF;

  SELECT count(aa.*)::INTEGER,
         count(aa.*) FILTER (WHERE aa.is_correct)::INTEGER
    INTO c_answered, c_correct
    FROM public.quiz_attempts t
    LEFT JOIN public.quiz_attempt_answers aa ON aa.attempt_id = t.id
   WHERE t.duel_id = p_duel_id AND t.user_id = d.creator_id AND t.mode = 'duel';
  SELECT count(aa.*)::INTEGER,
         count(aa.*) FILTER (WHERE aa.is_correct)::INTEGER
    INTO o_answered, o_correct
    FROM public.quiz_attempts t
    LEFT JOIN public.quiz_attempt_answers aa ON aa.attempt_id = t.id
   WHERE t.duel_id = p_duel_id AND t.user_id = d.opponent_id AND t.mode = 'duel';
  c_answered := coalesce(c_answered,0); c_correct := coalesce(c_correct,0);
  o_answered := coalesce(o_answered,0); o_correct := coalesce(o_correct,0);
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
    FROM public.duel_point_bets WHERE duel_id = p_duel_id;

  v_reason := CASE
    WHEN auth.uid() IN (d.creator_id, d.opponent_id)
      THEN 'Jogador não aposta no próprio duelo'
    WHEN EXISTS (SELECT 1 FROM public.duel_point_bets
                  WHERE duel_id = p_duel_id AND user_id = auth.uid())
      THEN 'Seu palpite já está travado'
    WHEN d.opponent_id IS NULL OR d.accepted_at IS NULL OR d.starts_at IS NULL
      THEN 'Palpite abre quando o amigo aceitar o duelo'
    WHEN d.status = 'expired' OR d.expires_at < now()
      THEN 'Esse duelo já acabou'
    WHEN c_finished AND o_finished THEN 'Esse duelo já terminou'
    WHEN now() > d.starts_at + interval '60 seconds'
      THEN 'Palpite fechado: só vale no comecinho do duelo'
    WHEN c_answered + o_answered > 4 OR c_answered > 3 OR o_answered > 3
      OR abs(c_correct - o_correct) > 2
      THEN 'Palpite fechado: o placar já andou'
    ELSE NULL END;
  v_open := v_reason IS NULL;

  RETURN QUERY SELECT
    v_open,
    CASE WHEN d.starts_at IS NULL THEN NULL
         ELSE d.starts_at + interval '60 seconds' END,
    v_reason,
    coalesce((SELECT sum(stake)::INTEGER FROM public.duel_point_bets
               WHERE duel_id = p_duel_id AND predicted_side = 'creator'
                 AND status <> 'refunded'),0),
    coalesce((SELECT sum(stake)::INTEGER FROM public.duel_point_bets
               WHERE duel_id = p_duel_id AND predicted_side = 'opponent'
                 AND status <> 'refunded'),0),
    coalesce((SELECT count(*)::INTEGER FROM public.duel_point_bets
               WHERE duel_id = p_duel_id AND predicted_side = 'creator'
                 AND status <> 'refunded'),0),
    coalesce((SELECT count(*)::INTEGER FROM public.duel_point_bets
               WHERE duel_id = p_duel_id AND predicted_side = 'opponent'
                 AND status <> 'refunded'),0),
    (SELECT predicted_side FROM public.duel_point_bets
      WHERE duel_id = p_duel_id AND user_id = auth.uid()),
    (SELECT stake FROM public.duel_point_bets
      WHERE duel_id = p_duel_id AND user_id = auth.uid()),
    (SELECT status FROM public.duel_point_bets
      WHERE duel_id = p_duel_id AND user_id = auth.uid()),
    (SELECT payout_points FROM public.duel_point_bets
      WHERE duel_id = p_duel_id AND user_id = auth.uid()),
    greatest(public.community_points_balance(auth.uid()),0),
    coalesce((SELECT sum(stake)::INTEGER FROM public.duel_point_bets
               WHERE user_id = auth.uid() AND status = 'open'),0),
    coalesce((SELECT sum(stake)::INTEGER FROM public.duel_point_bets
               WHERE user_id = auth.uid()
                 AND (created_at AT TIME ZONE 'America/Sao_Paulo')::date
                   = (now() AT TIME ZONE 'America/Sao_Paulo')::date),0),
    coalesce((SELECT count(*)::INTEGER FROM public.duel_point_bets
               WHERE user_id = auth.uid()
                 AND (created_at AT TIME ZONE 'America/Sao_Paulo')::date
                   = (now() AT TIME ZONE 'America/Sao_Paulo')::date),0),
    v_settlement,
    v_winner;
END $$;

-- Apostar: trava duelo + saldo do apostador na mesma transação,
-- confere janela/placar/limites/saldo e grava um palpite só.
CREATE OR REPLACE FUNCTION public.place_duel_bet(
  p_duel_id UUID, p_side TEXT, p_stake INTEGER)
RETURNS TABLE(
  betting_open BOOLEAN, closes_at TIMESTAMPTZ, reason TEXT,
  creator_pool INTEGER, opponent_pool INTEGER,
  creator_bettors INTEGER, opponent_bettors INTEGER,
  my_side TEXT, my_stake INTEGER, my_status TEXT, my_payout INTEGER,
  balance INTEGER, held_points INTEGER,
  daily_staked INTEGER, daily_bets INTEGER,
  settlement TEXT, winner_side TEXT
)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  d public.duels%ROWTYPE;
  c_answered INTEGER; o_answered INTEGER;
  c_correct INTEGER; o_correct INTEGER;
  daily_count INTEGER; daily_sum INTEGER;
  pair_today INTEGER; pair_week INTEGER;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'login necessario'; END IF;
  IF p_side NOT IN ('creator','opponent') THEN
    RAISE EXCEPTION 'Escolha quem você acha que ganha';
  END IF;
  IF p_stake NOT IN (2,5,10) THEN
    RAISE EXCEPTION 'Palpite só de 2, 5 ou 10 pontos';
  END IF;

  SELECT * INTO d FROM public.duels WHERE id = p_duel_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'duelo nao encontrado'; END IF;
  PERFORM pg_advisory_xact_lock(hashtext('community_points:' || auth.uid()::text));

  IF auth.uid() IN (d.creator_id, d.opponent_id) THEN
    RAISE EXCEPTION 'Jogador não aposta no próprio duelo';
  END IF;
  IF d.opponent_id IS NULL OR d.accepted_at IS NULL OR d.starts_at IS NULL THEN
    RAISE EXCEPTION 'Palpite abre quando o amigo aceitar o duelo';
  END IF;
  IF d.status = 'expired' OR d.expires_at < now() THEN
    RAISE EXCEPTION 'Esse duelo já acabou';
  END IF;
  IF now() > d.starts_at + interval '60 seconds' THEN
    RAISE EXCEPTION 'Palpite fechado: só vale no comecinho do duelo';
  END IF;
  IF EXISTS (SELECT 1 FROM public.duel_point_bets
              WHERE duel_id = p_duel_id AND user_id = auth.uid()) THEN
    RAISE EXCEPTION 'Seu palpite já está travado';
  END IF;

  SELECT count(aa.*)::INTEGER,
         count(aa.*) FILTER (WHERE aa.is_correct)::INTEGER
    INTO c_answered, c_correct
    FROM public.quiz_attempts t
    LEFT JOIN public.quiz_attempt_answers aa ON aa.attempt_id = t.id
   WHERE t.duel_id = p_duel_id AND t.user_id = d.creator_id AND t.mode = 'duel';
  SELECT count(aa.*)::INTEGER,
         count(aa.*) FILTER (WHERE aa.is_correct)::INTEGER
    INTO o_answered, o_correct
    FROM public.quiz_attempts t
    LEFT JOIN public.quiz_attempt_answers aa ON aa.attempt_id = t.id
   WHERE t.duel_id = p_duel_id AND t.user_id = d.opponent_id AND t.mode = 'duel';
  IF coalesce(c_answered,0) + coalesce(o_answered,0) > 4
     OR coalesce(c_answered,0) > 3 OR coalesce(o_answered,0) > 3
     OR abs(coalesce(c_correct,0) - coalesce(o_correct,0)) > 2
     OR EXISTS (SELECT 1 FROM public.quiz_attempts t
                 WHERE t.duel_id = p_duel_id AND t.mode = 'duel'
                   AND t.finished_at IS NOT NULL) THEN
    RAISE EXCEPTION 'Palpite fechado: o placar já andou';
  END IF;

  SELECT count(*)::INTEGER, coalesce(sum(stake),0)::INTEGER
    INTO daily_count, daily_sum
    FROM public.duel_point_bets
   WHERE user_id = auth.uid()
     AND (created_at AT TIME ZONE 'America/Sao_Paulo')::date
       = (now() AT TIME ZONE 'America/Sao_Paulo')::date;
  IF daily_count >= 3 OR daily_sum + p_stake > 20 THEN
    RAISE EXCEPTION 'Limite de hoje: 3 palpites e 20 pontos no total';
  END IF;

  SELECT count(*) FILTER (
           WHERE (b.created_at AT TIME ZONE 'America/Sao_Paulo')::date
               = (now() AT TIME ZONE 'America/Sao_Paulo')::date)::INTEGER,
         count(*)::INTEGER
    INTO pair_today, pair_week
    FROM public.duel_point_bets b
    JOIN public.duels other ON other.id = b.duel_id
   WHERE b.user_id = auth.uid()
     AND b.created_at >= now() - interval '7 days'
     AND ((other.creator_id = d.creator_id AND other.opponent_id = d.opponent_id)
       OR (other.creator_id = d.opponent_id AND other.opponent_id = d.creator_id));
  IF pair_today >= 1 OR pair_week >= 2 THEN
    RAISE EXCEPTION 'Você já palpitou nesse par de amigos. Espera o próximo par';
  END IF;

  IF public.community_points_balance(auth.uid()) < p_stake THEN
    RAISE EXCEPTION 'Você não tem % pontos livres para esse palpite', p_stake;
  END IF;

  INSERT INTO public.duel_point_bets(duel_id, user_id, predicted_side, stake)
  VALUES (p_duel_id, auth.uid(), p_side, p_stake);

  RETURN QUERY SELECT * FROM public.duel_bet_state(p_duel_id);
END $$;

-- Liquidar assim que uma tentativa termina (o segundo a terminar
-- fecha o pool) e devolver se o duelo for cancelado/recusado.
CREATE OR REPLACE FUNCTION public.duel_bets_on_attempt_finish()
RETURNS TRIGGER
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NEW.mode = 'duel' AND NEW.duel_id IS NOT NULL
     AND NEW.finished_at IS NOT NULL AND OLD.finished_at IS NULL THEN
    PERFORM public.settle_duel_point_bets(NEW.duel_id);
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS duel_bets_attempt_finish_trigger ON public.quiz_attempts;
CREATE TRIGGER duel_bets_attempt_finish_trigger
  AFTER UPDATE OF finished_at ON public.quiz_attempts
  FOR EACH ROW EXECUTE FUNCTION public.duel_bets_on_attempt_finish();

CREATE OR REPLACE FUNCTION public.duel_bets_on_duel_expire()
RETURNS TRIGGER
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NEW.status = 'expired' AND OLD.status <> 'expired' THEN
    PERFORM public.settle_duel_point_bets(NEW.id);
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS duel_bets_duel_expire_trigger ON public.duels;
CREATE TRIGGER duel_bets_duel_expire_trigger
  AFTER UPDATE OF status ON public.duels
  FOR EACH ROW EXECUTE FUNCTION public.duel_bets_on_duel_expire();

REVOKE ALL ON FUNCTION public.community_points_balance(UUID) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.award_community_points(UUID, UUID, TEXT, INTEGER, UUID)
  FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.settle_duel_point_bets(UUID) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.duel_bet_state(UUID) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.place_duel_bet(UUID, TEXT, INTEGER) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.duel_bet_state(UUID),
  public.place_duel_bet(UUID, TEXT, INTEGER) TO authenticated;

NOTIFY pgrst, 'reload schema';
