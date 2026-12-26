-- Duelo do quiz proprio sempre gratis (homologacao).
-- Sintoma: tela mostrando entrada 20, pote de 40 e teste da
-- comunidade num duelo criado do quiz do aluno.
-- Correcao: source_quiz_id tambem marca quiz proprio no servidor;
-- duelo ja criado com origem e saneado (entrada zero, reserva de
-- teste liberada, teste consumido devolvido ao contador e entrada
-- travada reembolsada). get_duel devolve coin_entry_amount zero e
-- duel_coin_state nunca devolve entrada/pote para quiz proprio.
-- Aplicar SO no Supabase de HOMOLOGACAO
-- (ref gshegbecgsalstsebqjq), depois de 20261226000005.
-- Producao nao.

-- 1) Saneia duelos ja criados do quiz do aluno.
UPDATE public.duels
   SET is_own_quiz = TRUE, coin_entry_amount = 0
 WHERE source_quiz_id IS NOT NULL
   AND (NOT coalesce(is_own_quiz, FALSE)
        OR coalesce(coin_entry_amount, 0) <> 0);

-- Entrada travada por engano volta para o jogador (idempotente).
DO $$
DECLARE e RECORD;
BEGIN
  FOR e IN
    SELECT en.duel_id, en.user_id, en.amount
      FROM public.duel_coin_entries en
      JOIN public.duels d ON d.id = en.duel_id
     WHERE (coalesce(d.is_own_quiz, FALSE) OR d.source_quiz_id IS NOT NULL)
       AND en.status = 'held'
  LOOP
    PERFORM public.coin_credit(
      e.user_id, e.amount, 'entry_refund', e.duel_id,
      'own-quiz-refund:' || e.duel_id::text || ':' || e.user_id::text,
      'Devolucao: duelo do seu quiz e gratis');
    UPDATE public.duel_coin_entries
       SET status = 'refunded', payout_coins = e.amount,
           settled_at = now()
     WHERE duel_id = e.duel_id AND user_id = e.user_id
       AND status = 'held';
  END LOOP;
END $$;

-- Teste da comunidade reservado/consumido por engano: libera e,
-- se ja tinha consumido, devolve 1 ao contador do aluno.
DO $$
DECLARE u RECORD;
BEGIN
  PERFORM set_config('app.duel_trial_update', '1', true);
  FOR u IN
    SELECT usage.user_id, count(*)::INTEGER AS consumed_count
      FROM public.duel_free_trial_usage usage
      JOIN public.duels d ON d.id = usage.duel_id
     WHERE (coalesce(d.is_own_quiz, FALSE) OR d.source_quiz_id IS NOT NULL)
       AND usage.status = 'consumed'
     GROUP BY usage.user_id
  LOOP
    UPDATE public.profiles
       SET duel_free_trials_used =
             greatest(0, coalesce(duel_free_trials_used, 0) - u.consumed_count)
     WHERE id = u.user_id;
  END LOOP;
END $$;
UPDATE public.duel_free_trial_usage usage
   SET status = 'released', consumed_at = NULL, updated_at = now()
  FROM public.duels d
 WHERE d.id = usage.duel_id
   AND (coalesce(d.is_own_quiz, FALSE) OR d.source_quiz_id IS NOT NULL)
   AND usage.status IN ('reserved', 'consumed');

-- 2) Quiz proprio tambem pela origem gravada, nao so pelo carimbo.
CREATE OR REPLACE FUNCTION public.duel_is_own_quiz(p_duel_id UUID)
RETURNS BOOLEAN
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT coalesce((
    SELECT coalesce(d.is_own_quiz, FALSE) OR d.source_quiz_id IS NOT NULL
      FROM public.duels d WHERE d.id = p_duel_id
  ), FALSE)
$$;
REVOKE ALL ON FUNCTION public.duel_is_own_quiz(UUID)
  FROM PUBLIC, anon, authenticated;

-- 3) Link do duelo: is_own_quiz pela origem e entrada zero.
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
         (coalesce(dd.is_own_quiz, FALSE) OR dd.source_quiz_id IS NOT NULL),
         dd.source_quiz_id,
         CASE WHEN coalesce(dd.is_own_quiz, FALSE) OR dd.source_quiz_id IS NOT NULL THEN 0 ELSE coalesce(dd.coin_entry_amount, 0) END,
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

-- 4) Estado de moedas: quiz proprio sem entrada nem pote.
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
      THEN CASE WHEN coalesce(d.is_own_quiz, FALSE) OR d.source_quiz_id IS NOT NULL THEN 'Jogador não palpita no próprio duelo. Duelo do quiz é grátis, sem entrada nem pote.' ELSE 'Jogador não palpita no próprio duelo. Sua entrada já está no pote.' END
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
    CASE WHEN coalesce(d.is_own_quiz, FALSE) OR d.source_quiz_id IS NOT NULL THEN 0 ELSE coalesce(d.coin_entry_amount,0) END,
    CASE WHEN coalesce(d.is_own_quiz, FALSE) OR d.source_quiz_id IS NOT NULL THEN 0 ELSE coalesce((SELECT sum(amount)::INTEGER FROM public.duel_coin_entries
               WHERE duel_id = p_duel_id AND status IN ('held','won')),0) END,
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

NOTIFY pgrst, 'reload schema';

-- Conferencia: nenhum duelo do quiz proprio com entrada, pote
-- travado ou teste da comunidade reservado/consumido.
SELECT count(*) AS duelos_proprio_com_entrada_pote_ou_teste
FROM public.duels d
WHERE (coalesce(d.is_own_quiz, FALSE) OR d.source_quiz_id IS NOT NULL)
  AND (coalesce(d.coin_entry_amount, 0) <> 0
       OR EXISTS (SELECT 1 FROM public.duel_coin_entries e
                   WHERE e.duel_id = d.id AND e.status = 'held')
       OR EXISTS (SELECT 1 FROM public.duel_free_trial_usage u
                   WHERE u.duel_id = d.id
                     AND u.status IN ('reserved', 'consumed')));
