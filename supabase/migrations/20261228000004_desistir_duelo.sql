-- Desistir do duelo depois de aceitar (pedido do Juliano, 28/12/2026).
-- Botao Desistir com confirmacao na tela; quem desiste perde e o
-- outro ganha na hora, pote de moedas incluido. Vale duelo de quiz
-- e de flashcards (mesmo duelo por baixo, so muda o assunto).
-- Aplicar SO no Supabase de HOMOLOGACAO (ref gshegbecgsalstsebqjq).

ALTER TABLE public.duels
  ADD COLUMN IF NOT EXISTS forfeited_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS forfeited_at TIMESTAMPTZ;

-- get_duel devolve quem desistiu (base: 20261226000007).
DROP FUNCTION IF EXISTS public.get_duel(UUID);
CREATE FUNCTION public.get_duel(p_duel_id UUID)
RETURNS TABLE(id UUID, creator_id UUID, creator_name TEXT, opponent_id UUID,
              opponent_name TEXT, subject TEXT, status TEXT,
              expires_at TIMESTAMPTZ, accepted_at TIMESTAMPTZ,
              starts_at TIMESTAMPTZ, server_now TIMESTAMPTZ,
              question_count INTEGER, open_challenge BOOLEAN,
              is_own_quiz BOOLEAN, source_quiz_id UUID,
              coin_entry_amount INTEGER,
              my_attempt_id UUID, my_correct INTEGER, my_duration INTEGER,
              other_correct INTEGER, other_duration INTEGER,
              other_finished BOOLEAN,
              forfeited_by UUID, forfeited_at TIMESTAMPTZ)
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
         CASE WHEN coalesce(dd.is_own_quiz, FALSE) THEN 0 ELSE coalesce(dd.coin_entry_amount, 0) END,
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
                    AND qa.finished_at IS NOT NULL),
         dd.forfeited_by, dd.forfeited_at
;
END $$;
GRANT EXECUTE ON FUNCTION public.get_duel(UUID) TO authenticated, anon;

-- Liquidacao respeita a desistencia (base: 20261224000016):
-- vencedor e quem nao desistiu, sem devolucao por empate/expiracao.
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

  IF d.forfeited_by IS NULL AND (d.status = 'expired'
     OR (c_correct IS NULL OR o_correct IS NULL) AND (
          d.expires_at < now()
          OR (d.starts_at IS NOT NULL
              AND d.starts_at < now() - interval '30 minutes'))) THEN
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

  IF d.forfeited_by IS NULL AND c_correct = o_correct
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
    WHEN d.forfeited_by IS NOT NULL THEN
      CASE WHEN d.forfeited_by = d.creator_id THEN 'opponent' ELSE 'creator' END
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

-- Ranking da semana: desistencia conta vitoria do outro.
CREATE OR REPLACE FUNCTION public.duel_week_ranking(p_limit INTEGER DEFAULT 5)
RETURNS TABLE(user_id UUID, name TEXT, wins BIGINT, duels BIGINT, correct BIGINT)
LANGUAGE sql SECURITY DEFINER SET search_path = public AS $$
  WITH finished AS (
    SELECT a.duel_id, a.user_id, a.correct_count, a.duration_seconds
    FROM public.quiz_attempts a
    WHERE a.mode = 'duel' AND a.finished_at IS NOT NULL
      AND a.finished_at >= now() - interval '7 days'
  ), paired AS (
    SELECT f.user_id, f.correct_count,
      CASE WHEN d.forfeited_by IS NOT NULL
             THEN CASE WHEN d.forfeited_by = o.user_id THEN 1 ELSE 0 END
           WHEN f.correct_count > o.correct_count
             OR (f.correct_count = o.correct_count
                 AND f.duration_seconds < o.duration_seconds)
           THEN 1 ELSE 0 END AS win
    FROM finished f
    JOIN finished o ON o.duel_id = f.duel_id AND o.user_id <> f.user_id
    JOIN public.duels d ON d.id = f.duel_id
  )
  SELECT p.user_id, coalesce(pr.name, 'Aluno') AS name,
         sum(p.win)::BIGINT AS wins, count(*)::BIGINT AS duels,
         sum(p.correct_count)::BIGINT AS correct
  FROM paired p LEFT JOIN public.profiles pr ON pr.id = p.user_id
  GROUP BY p.user_id, pr.name
  ORDER BY wins DESC, correct DESC, duels DESC
  LIMIT p_limit
$$;
GRANT EXECUTE ON FUNCTION public.duel_week_ranking(INTEGER) TO authenticated;

-- Desistir: so participante, so depois do aceite, so uma vez.
-- Fecha os dois placares com os acertos ja travados (quem nao
-- entrou fica 0), marca quem desistiu e liquida o pote pro outro.
CREATE OR REPLACE FUNCTION public.forfeit_duel(p_duel_id UUID)
RETURNS BOOLEAN
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  d public.duels%ROWTYPE;
  v_user UUID;
  v_attempt UUID;
  v_total INTEGER;
  v_correct INTEGER;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'login necessario'; END IF;
  SELECT * INTO d FROM public.duels WHERE id = p_duel_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'duelo nao encontrado'; END IF;
  IF auth.uid() NOT IN (d.creator_id, d.opponent_id) THEN
    RAISE EXCEPTION 'sem acesso ao duelo';
  END IF;
  IF d.accepted_at IS NULL OR d.opponent_id IS NULL THEN
    RAISE EXCEPTION 'duelo ainda nao foi aceito';
  END IF;
  IF d.forfeited_by IS NOT NULL THEN
    RETURN d.forfeited_by = auth.uid();
  END IF;
  IF d.status = 'expired' THEN RAISE EXCEPTION 'duelo expirado'; END IF;
  -- Os dois ja terminaram: resultado vale, nao da pra desistir.
  IF EXISTS (SELECT 1 FROM public.quiz_attempts t
              WHERE t.duel_id = p_duel_id AND t.user_id = d.creator_id
                AND t.mode = 'duel' AND t.finished_at IS NOT NULL)
     AND EXISTS (SELECT 1 FROM public.quiz_attempts t
              WHERE t.duel_id = p_duel_id AND t.user_id = d.opponent_id
                AND t.mode = 'duel' AND t.finished_at IS NOT NULL) THEN
    RAISE EXCEPTION 'duelo ja terminou';
  END IF;

  SELECT count(DISTINCT qid)::INTEGER INTO v_total
    FROM unnest(d.question_ids) AS qid;

  UPDATE public.duels
     SET forfeited_by = auth.uid(), forfeited_at = now(), status = 'finished'
   WHERE id = p_duel_id;

  FOREACH v_user IN ARRAY ARRAY[d.creator_id, d.opponent_id] LOOP
    SELECT t.id INTO v_attempt FROM public.quiz_attempts t
     WHERE t.duel_id = p_duel_id AND t.user_id = v_user AND t.mode = 'duel'
     ORDER BY t.started_at DESC LIMIT 1;
    IF v_attempt IS NULL THEN
      INSERT INTO public.quiz_attempts(user_id, duel_id, mode)
      VALUES (v_user, p_duel_id, 'duel') RETURNING id INTO v_attempt;
    END IF;
    SELECT count(*) FILTER (WHERE aa.is_correct)::INTEGER INTO v_correct
      FROM public.quiz_attempt_answers aa
     WHERE aa.attempt_id = v_attempt
       AND aa.question_id = ANY(d.question_ids);
    UPDATE public.quiz_attempts
       SET finished_at = coalesce(finished_at, now()),
           duration_seconds = coalesce(duration_seconds,
             GREATEST(1, EXTRACT(EPOCH FROM (now() - started_at))::INTEGER)),
           correct_count = coalesce(correct_count, least(coalesce(v_correct, 0), v_total)),
           total_questions = coalesce(total_questions, v_total)
     WHERE id = v_attempt;
  END LOOP;

  PERFORM public.settle_duel_coins(p_duel_id);
  RETURN TRUE;
END $$;
GRANT EXECUTE ON FUNCTION public.forfeit_duel(UUID) TO authenticated;

-- Conferencia
SELECT count(*) AS duelos_com_desistencia
  FROM public.duels WHERE forfeited_by IS NOT NULL;
