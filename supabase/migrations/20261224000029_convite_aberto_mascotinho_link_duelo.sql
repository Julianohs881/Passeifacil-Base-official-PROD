-- Convite aberto invisivel + mascotinho no quiz + link carregando
-- infinito (homologacao). Causa raiz: get_duel, ao apenas LER o
-- link, gravava quem abriu como opponent_id sem aceite, sem moeda
-- e sem questoes. Com opponent_id preenchido, o convite aberto
-- sumia de open_duel_challenges/Desafios e do mascotinho dos
-- outros, e recusar expirava o convite para todo mundo.
-- Correcao: leitura nunca reserva oponente; so accept_duel ocupa
-- a vaga. Convite aberto ja poluido pela leitura antiga volta a
-- ficar com vaga livre. Recusar convite aberto nao expira para a
-- comunidade. Aplicar manualmente SO no Supabase de HOMOLOGACAO
-- (ref gshegbecgsalstsebqjq), depois da migration 28.
-- Producao nao.

-- Repara convite aberto reservado so por abrir o link: sem aceite,
-- sem tentativa do suposto oponente e sem entrada de moeda dele,
-- a vaga volta a ficar livre e o convite reaparece em Desafios e
-- no mascotinho (inclui o duelo 1dbb5b95 do teste).
UPDATE public.duels d
   SET opponent_id = NULL
 WHERE d.open_challenge
   AND d.status = 'open'
   AND d.accepted_at IS NULL
   AND d.opponent_id IS NOT NULL
   AND d.opponent_id <> d.creator_id
   AND NOT EXISTS (
     SELECT 1 FROM public.quiz_attempts a
      WHERE a.duel_id = d.id AND a.user_id = d.opponent_id)
   AND NOT EXISTS (
     SELECT 1 FROM public.duel_coin_entries e
      WHERE e.duel_id = d.id AND e.user_id = d.opponent_id);

-- Ler o duelo nunca grava oponente. Devolve open_challenge para a
-- tela mostrar Aceitar na vaga livre sem reservar ninguem antes.
DROP FUNCTION IF EXISTS public.get_duel(UUID);
CREATE FUNCTION public.get_duel(p_duel_id UUID)
RETURNS TABLE(id UUID, creator_id UUID, creator_name TEXT, opponent_id UUID,
              opponent_name TEXT, subject TEXT, status TEXT, expires_at TIMESTAMPTZ,
              accepted_at TIMESTAMPTZ, starts_at TIMESTAMPTZ, server_now TIMESTAMPTZ,
              question_count INTEGER, open_challenge BOOLEAN,
              my_attempt_id UUID, my_correct INTEGER, my_duration INTEGER,
              other_correct INTEGER, other_duration INTEGER, other_finished BOOLEAN)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE d public.duels%ROWTYPE;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'login necessario'; END IF;
  SELECT * INTO d FROM public.duels WHERE duels.id = p_duel_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'duelo nao encontrado'; END IF;
  RETURN QUERY SELECT d.id, d.creator_id,
    (SELECT coalesce(name,'Aluno') FROM public.profiles WHERE profiles.id=d.creator_id),
    d.opponent_id,
    (SELECT coalesce(name,'Aluno') FROM public.profiles WHERE profiles.id=d.opponent_id),
    d.subject, d.status, d.expires_at, d.accepted_at, d.starts_at, now(),
    coalesce(d.question_count, 10), coalesce(d.open_challenge, FALSE),
    (SELECT t.id FROM public.quiz_attempts t WHERE t.duel_id=d.id AND t.user_id=auth.uid() ORDER BY t.started_at DESC LIMIT 1),
    (SELECT t.correct_count FROM public.quiz_attempts t WHERE t.duel_id=d.id AND t.user_id=auth.uid() AND t.finished_at IS NOT NULL ORDER BY t.finished_at DESC LIMIT 1),
    (SELECT t.duration_seconds FROM public.quiz_attempts t WHERE t.duel_id=d.id AND t.user_id=auth.uid() AND t.finished_at IS NOT NULL ORDER BY t.finished_at DESC LIMIT 1),
    (SELECT t.correct_count FROM public.quiz_attempts t WHERE t.duel_id=d.id AND t.user_id<>auth.uid() AND t.finished_at IS NOT NULL ORDER BY t.finished_at DESC LIMIT 1),
    (SELECT t.duration_seconds FROM public.quiz_attempts t WHERE t.duel_id=d.id AND t.user_id<>auth.uid() AND t.finished_at IS NOT NULL ORDER BY t.finished_at DESC LIMIT 1),
    EXISTS(SELECT 1 FROM public.quiz_attempts t WHERE t.duel_id=d.id AND t.user_id<>auth.uid() AND t.finished_at IS NOT NULL);
END $$;
GRANT EXECUTE ON FUNCTION public.get_duel(UUID) TO authenticated;

-- Convites abertos: criador ve o proprio (is_mine), os outros veem
-- para aceitar. Quem abriu o link antes da correcao e ficou como
-- opponent_id sem aceite continua enxergando o convite.
DROP FUNCTION IF EXISTS public.open_duel_challenges(INTEGER);
CREATE FUNCTION public.open_duel_challenges(p_limit INTEGER DEFAULT 10)
RETURNS TABLE(id UUID, subject TEXT, question_count INTEGER,
              creator_name TEXT, created_at TIMESTAMPTZ, is_mine BOOLEAN)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'login necessario'; END IF;
  UPDATE public.duels SET status = 'expired'
   WHERE open_challenge AND accepted_at IS NULL
     AND status = 'open' AND expires_at <= now();
  RETURN QUERY
  SELECT d.id, d.subject, coalesce(d.question_count, 10),
    (SELECT coalesce(name, 'Aluno') FROM public.profiles WHERE id = d.creator_id),
    d.created_at,
    d.creator_id = auth.uid()
  FROM public.duels d
  WHERE d.open_challenge
    AND d.accepted_at IS NULL
    AND d.status = 'open'
    AND (d.opponent_id IS NULL OR d.opponent_id = auth.uid())
    AND d.created_at > now() - interval '24 hours'
    AND coalesce(d.expires_at, d.created_at + interval '24 hours') > now()
  ORDER BY (d.creator_id = auth.uid()) DESC, d.created_at DESC
  LIMIT least(greatest(coalesce(p_limit, 10), 1), 30);
END $$;
GRANT EXECUTE ON FUNCTION public.open_duel_challenges(INTEGER) TO authenticated;

-- Aceitar e o unico momento que ocupa a vaga. Convite aberto com
-- opponent_id gravado so pela leitura antiga (sem aceite/tentativa/
-- moeda) nao bloqueia quem aceita de verdade. Base: migration 16.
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
     AND ((d.opponent_id IS NOT NULL AND NOT coalesce(d.open_challenge, FALSE)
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
  IF NOT public.duel_user_is_premium(d.creator_id) THEN
    RAISE EXCEPTION 'criador nao assinante para jogar duelo';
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

-- Recusar convite aberto so esconde para quem recusou (front guarda
-- local); nao expira o convite da comunidade nem devolve a entrada
-- do criador. Chamada direta continua expirando ao recusar.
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
  AND proname IN ('get_duel', 'open_duel_challenges',
                  'accept_duel', 'decline_duel')
ORDER BY proname;

-- Conferencia do convite do teste: vaga livre e status open fazem
-- ele voltar para Desafios/mascotinho ate expirar.
SELECT id, subject, question_count, status, open_challenge,
       opponent_id IS NULL AS vaga_livre, accepted_at, expires_at
FROM public.duels
WHERE id = '1dbb5b95-1a90-47cd-a9de-4cd2ad4a9d0f'::UUID;
