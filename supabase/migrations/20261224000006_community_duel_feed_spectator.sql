-- Feed de duelos da comunidade + espectador (teste, leve e divertido).
-- Migration ADITIVA: só RPCs novas de leitura. Aplicar manualmente SÓ
-- no Supabase de HOMOLOGAÇÃO (ref gshegbecgsalstsebqjq).
-- Privacidade: só duelos aceitos (com oponente), primeiro nome,
-- matéria, placar parcial (respondidas/acertos) e série. Nunca
-- e-mail, pergunta, alternativa ou gabarito.

-- Série melhor de 3 do par/matéria até este duelo, mesma regra da
-- tela de resultado: quem faz 2 fecha a série e a próxima começa
-- nova. Duelo ainda ao vivo depois de série fechada = série nova 0x0.
CREATE OR REPLACE FUNCTION public.duel_series_wins(p_duel_id UUID)
RETURNS TABLE(creator_wins INTEGER, opponent_wins INTEGER)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  cur public.duels%ROWTYPE;
  r RECORD;
  cw INTEGER := 0;
  ow INTEGER := 0;
BEGIN
  SELECT * INTO cur FROM public.duels WHERE id = p_duel_id;
  IF NOT FOUND OR cur.opponent_id IS NULL THEN
    RETURN QUERY SELECT 0, 0; RETURN;
  END IF;
  FOR r IN
    SELECT * FROM (
      SELECT d.id, d.creator_id, d.opponent_id, d.created_at,
        (SELECT t.correct_count FROM public.quiz_attempts t
          WHERE t.duel_id = d.id AND t.user_id = d.creator_id
            AND t.finished_at IS NOT NULL
          ORDER BY t.finished_at DESC LIMIT 1) AS c_correct,
        (SELECT t.duration_seconds FROM public.quiz_attempts t
          WHERE t.duel_id = d.id AND t.user_id = d.creator_id
            AND t.finished_at IS NOT NULL
          ORDER BY t.finished_at DESC LIMIT 1) AS c_duration,
        (SELECT t.correct_count FROM public.quiz_attempts t
          WHERE t.duel_id = d.id AND t.user_id = d.opponent_id
            AND t.finished_at IS NOT NULL
          ORDER BY t.finished_at DESC LIMIT 1) AS o_correct,
        (SELECT t.duration_seconds FROM public.quiz_attempts t
          WHERE t.duel_id = d.id AND t.user_id = d.opponent_id
            AND t.finished_at IS NOT NULL
          ORDER BY t.finished_at DESC LIMIT 1) AS o_duration
      FROM public.duels d
      WHERE d.accepted_at IS NOT NULL AND d.opponent_id IS NOT NULL
        AND coalesce(d.subject, '') = coalesce(cur.subject, '')
        AND ((d.creator_id = cur.creator_id AND d.opponent_id = cur.opponent_id)
          OR (d.creator_id = cur.opponent_id AND d.opponent_id = cur.creator_id))
        AND d.created_at <= cur.created_at
      ORDER BY d.created_at DESC LIMIT 9
    ) recent ORDER BY created_at ASC
  LOOP
    IF r.c_correct IS NULL OR r.o_correct IS NULL THEN CONTINUE; END IF;
    IF cw >= 2 OR ow >= 2 THEN cw := 0; ow := 0; END IF;
    -- Vencedor na orientação do duelo atual (criador x oponente).
    IF r.c_correct = r.o_correct
       AND coalesce(r.c_duration, 2147483647) = coalesce(r.o_duration, 2147483647) THEN
      CONTINUE; -- empate não conta na série
    ELSIF r.c_correct > r.o_correct
       OR (r.c_correct = r.o_correct
           AND coalesce(r.c_duration, 2147483647) < coalesce(r.o_duration, 2147483647)) THEN
      IF r.creator_id = cur.creator_id THEN cw := cw + 1; ELSE ow := ow + 1; END IF;
    ELSE
      IF r.creator_id = cur.creator_id THEN ow := ow + 1; ELSE cw := cw + 1; END IF;
    END IF;
  END LOOP;
  -- Série anterior já fechada e este duelo ainda não terminou:
  -- a rodada atual é série nova.
  IF (cw >= 2 OR ow >= 2) AND NOT EXISTS (
    SELECT 1 FROM public.quiz_attempts t
    WHERE t.duel_id = cur.id AND t.finished_at IS NOT NULL
    GROUP BY t.duel_id HAVING count(DISTINCT t.user_id) >= 2
  ) THEN
    cw := 0; ow := 0;
  END IF;
  RETURN QUERY SELECT cw, ow;
END $$;

-- Feed público da comunidade (só logado): duelos aceitos recentes,
-- ao vivo primeiro. p_duel_id filtra um duelo (tela do espectador).
CREATE OR REPLACE FUNCTION public.community_duel_feed(
  p_limit INTEGER DEFAULT 8, p_duel_id UUID DEFAULT NULL)
RETURNS TABLE(
  id UUID, subject TEXT, created_at TIMESTAMPTZ, accepted_at TIMESTAMPTZ,
  starts_at TIMESTAMPTZ, server_now TIMESTAMPTZ, phase TEXT,
  creator_name TEXT, opponent_name TEXT, total_questions INTEGER,
  creator_answered INTEGER, creator_correct INTEGER,
  creator_finished BOOLEAN, creator_duration INTEGER,
  opponent_answered INTEGER, opponent_correct INTEGER,
  opponent_finished BOOLEAN, opponent_duration INTEGER,
  series_creator_wins INTEGER, series_opponent_wins INTEGER,
  is_mine BOOLEAN)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'login necessario'; END IF;
  RETURN QUERY
  WITH base AS (
    SELECT d.*,
      ca.answered AS c_answered, ca.correct AS c_correct,
      ca.finished AS c_finished, ca.duration AS c_duration,
      oa.answered AS o_answered, oa.correct AS o_correct,
      oa.finished AS o_finished, oa.duration AS o_duration
    FROM public.duels d
    LEFT JOIN LATERAL (
      SELECT
        (SELECT count(*)::INTEGER FROM public.quiz_attempt_answers aa
          WHERE aa.attempt_id = t.id) AS answered,
        (SELECT count(*)::INTEGER FROM public.quiz_attempt_answers aa
          WHERE aa.attempt_id = t.id AND aa.is_correct) AS correct,
        t.finished_at IS NOT NULL AS finished,
        t.duration_seconds AS duration
      FROM public.quiz_attempts t
      WHERE t.duel_id = d.id AND t.user_id = d.creator_id AND t.mode = 'duel'
      ORDER BY t.started_at DESC LIMIT 1
    ) ca ON TRUE
    LEFT JOIN LATERAL (
      SELECT
        (SELECT count(*)::INTEGER FROM public.quiz_attempt_answers aa
          WHERE aa.attempt_id = t.id) AS answered,
        (SELECT count(*)::INTEGER FROM public.quiz_attempt_answers aa
          WHERE aa.attempt_id = t.id AND aa.is_correct) AS correct,
        t.finished_at IS NOT NULL AS finished,
        t.duration_seconds AS duration
      FROM public.quiz_attempts t
      WHERE t.duel_id = d.id AND t.user_id = d.opponent_id AND t.mode = 'duel'
      ORDER BY t.started_at DESC LIMIT 1
    ) oa ON TRUE
    WHERE d.accepted_at IS NOT NULL AND d.opponent_id IS NOT NULL
      AND d.status <> 'expired'
      AND (p_duel_id IS NOT NULL OR d.accepted_at >= now() - interval '7 days')
      AND (p_duel_id IS NULL OR d.id = p_duel_id)
  ), phased AS (
    SELECT b.*,
      CASE
        WHEN coalesce(b.c_finished, FALSE) AND coalesce(b.o_finished, FALSE)
          THEN 'finished'
        WHEN b.starts_at IS NOT NULL AND b.starts_at > now() THEN 'countdown'
        WHEN b.starts_at IS NOT NULL AND b.starts_at >= now() - interval '30 minutes'
          THEN 'live'
        ELSE 'stalled'
      END AS phase
    FROM base b
  )
  SELECT p.id, p.subject, p.created_at, p.accepted_at, p.starts_at, now(),
    p.phase,
    split_part(coalesce((SELECT name FROM public.profiles WHERE profiles.id = p.creator_id), 'Aluno'), ' ', 1),
    split_part(coalesce((SELECT name FROM public.profiles WHERE profiles.id = p.opponent_id), 'Aluno'), ' ', 1),
    coalesce(array_length(p.question_ids, 1), 10),
    coalesce(p.c_answered, 0), coalesce(p.c_correct, 0),
    coalesce(p.c_finished, FALSE), p.c_duration,
    coalesce(p.o_answered, 0), coalesce(p.o_correct, 0),
    coalesce(p.o_finished, FALSE), p.o_duration,
    sw.creator_wins, sw.opponent_wins,
    auth.uid() IN (p.creator_id, p.opponent_id)
  FROM phased p
  CROSS JOIN LATERAL public.duel_series_wins(p.id) sw
  ORDER BY CASE p.phase WHEN 'live' THEN 0 WHEN 'countdown' THEN 1
                        WHEN 'finished' THEN 2 ELSE 3 END,
           p.accepted_at DESC
  LIMIT LEAST(GREATEST(coalesce(p_limit, 8), 1), 20);
END $$;

-- Espectador: mesmo placar seguro do feed, um duelo só. Não vira
-- oponente, não devolve pergunta/alternativa/gabarito.
CREATE OR REPLACE FUNCTION public.spectate_duel(p_duel_id UUID)
RETURNS TABLE(
  id UUID, subject TEXT, created_at TIMESTAMPTZ, accepted_at TIMESTAMPTZ,
  starts_at TIMESTAMPTZ, server_now TIMESTAMPTZ, phase TEXT,
  creator_name TEXT, opponent_name TEXT, total_questions INTEGER,
  creator_answered INTEGER, creator_correct INTEGER,
  creator_finished BOOLEAN, creator_duration INTEGER,
  opponent_answered INTEGER, opponent_correct INTEGER,
  opponent_finished BOOLEAN, opponent_duration INTEGER,
  series_creator_wins INTEGER, series_opponent_wins INTEGER,
  is_mine BOOLEAN)
LANGUAGE sql SECURITY DEFINER SET search_path = public AS $$
  SELECT * FROM public.community_duel_feed(1, p_duel_id)
$$;

GRANT EXECUTE ON FUNCTION public.community_duel_feed(INTEGER, UUID),
  public.spectate_duel(UUID), public.duel_series_wins(UUID)
  TO authenticated;
