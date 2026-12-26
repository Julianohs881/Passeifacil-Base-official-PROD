-- Homologação: presença/arquibancada/feed privado (26/12/2026).
-- 1) Feed da comunidade NÃO mostra duelo de quiz próprio/privado
--    (is_own_quiz ou quiz de origem privado). Arquibancada direta
--    (spectate_duel) de duelo privado só para os dois jogadores.
-- 2) Placar do espectador conta questão DISTINCT do duelo e nunca
--    passa do total (resposta repetida/recontada não vira 12/10).
-- 3) Canais Realtime privados com policy em realtime.messages:
--    - duel-progress-<id>: só os dois jogadores leem/escrevem
--      (progresso e revanche; espectador não forja progresso).
--    - duel-live-<id>: arquibancada. Duelo da comunidade: logado
--      lê; espectador torce (broadcast) e anuncia presença;
--      jogador só lê e anuncia presença de jogador (broadcast de
--      jogador é barrado, torcida no próprio duelo não sai).
--      Duelo privado: só os jogadores entram.
--    - desafios-online: só logado lê/escreve presença/ping.
-- Aplicar SÓ no Supabase de HOMOLOGAÇÃO (ref gshegbecgsalstsebqjq).
-- Produção não. O front novo usa canal privado: aplicar esta
-- migration antes de testar presença/torcida/progresso ao vivo.
SELECT (SELECT COUNT(*) FROM public.profiles) AS profiles,
       (SELECT COUNT(*) FROM public.quizzes) AS quizzes,
       (SELECT COUNT(*) FROM public.questions) AS questions,
       (SELECT COUNT(*) FROM public.duels) AS duels,
       (SELECT COUNT(*) FROM public.duels WHERE coalesce(is_own_quiz, FALSE)) AS duelos_quiz_proprio;

-- Duelo privado: carimbo is_own_quiz ou quiz de origem privado.
CREATE OR REPLACE FUNCTION public.duel_is_private(p_duel_id UUID)
RETURNS BOOLEAN
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.duels d
    LEFT JOIN public.quizzes qz ON qz.id = d.source_quiz_id
    WHERE d.id = p_duel_id
      AND (coalesce(d.is_own_quiz, FALSE)
           OR (d.source_quiz_id IS NOT NULL
               AND coalesce(qz.visibility, 'private') = 'private'))
  )
$$;
REVOKE ALL ON FUNCTION public.duel_is_private(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.duel_is_private(UUID) TO authenticated;

-- Feed/arquibancada: mesma assinatura e retorno de antes.
CREATE OR REPLACE FUNCTION public.community_duel_feed(p_limit int default 8, p_duel_id uuid default null)
RETURNS TABLE(id uuid, subject text, created_at timestamptz, accepted_at timestamptz,
              starts_at timestamptz, server_now timestamptz, phase text,
              creator_name text, opponent_name text, total_questions int,
              creator_answered int, creator_correct int, creator_finished bool,
              creator_duration int, opponent_answered int, opponent_correct int,
              opponent_finished bool, opponent_duration int,
              series_creator_wins int, series_opponent_wins int,
              is_mine bool, is_creator bool, is_opponent bool)
LANGUAGE sql SECURITY DEFINER SET search_path = public AS $$
WITH base AS (
  SELECT d.id, d.subject, d.created_at,
         coalesce(d.accepted_at, d.created_at) AS acc, d.starts_at, d.creator_id,
         coalesce(d.opponent_id,
                  (SELECT t.user_id FROM public.quiz_attempts t
                    WHERE t.duel_id = d.id AND t.user_id <> d.creator_id
                    ORDER BY t.started_at LIMIT 1)) AS opp_id,
         d.question_ids,
         (SELECT count(DISTINCT qid)::int FROM unnest(d.question_ids) AS qid) AS total_q,
         (SELECT count(DISTINCT aa.question_id)::int
            FROM public.quiz_attempt_answers aa
            JOIN public.quiz_attempts t ON t.id = aa.attempt_id
           WHERE t.duel_id = d.id AND t.user_id = d.creator_id AND t.mode = 'duel'
             AND aa.question_id = ANY(d.question_ids)) AS c_ans,
         (SELECT count(DISTINCT aa.question_id) FILTER (WHERE aa.is_correct)::int
            FROM public.quiz_attempt_answers aa
            JOIN public.quiz_attempts t ON t.id = aa.attempt_id
           WHERE t.duel_id = d.id AND t.user_id = d.creator_id AND t.mode = 'duel'
             AND aa.question_id = ANY(d.question_ids)) AS c_cor,
         EXISTS (SELECT 1 FROM public.quiz_attempts t
                  WHERE t.duel_id = d.id AND t.user_id = d.creator_id
                    AND t.mode = 'duel' AND t.finished_at IS NOT NULL) AS c_fin,
         (SELECT t.duration_seconds FROM public.quiz_attempts t
           WHERE t.duel_id = d.id AND t.user_id = d.creator_id AND t.mode = 'duel'
             AND t.finished_at IS NOT NULL
           ORDER BY t.finished_at DESC LIMIT 1) AS c_dur,
         (SELECT count(DISTINCT aa.question_id)::int
            FROM public.quiz_attempt_answers aa
            JOIN public.quiz_attempts t ON t.id = aa.attempt_id
           WHERE t.duel_id = d.id AND t.mode = 'duel'
             AND aa.question_id = ANY(d.question_ids)
             AND t.user_id = coalesce(d.opponent_id,
                   (SELECT t2.user_id FROM public.quiz_attempts t2
                     WHERE t2.duel_id = d.id AND t2.user_id <> d.creator_id
                     ORDER BY t2.started_at LIMIT 1))) AS o_ans,
         (SELECT count(DISTINCT aa.question_id) FILTER (WHERE aa.is_correct)::int
            FROM public.quiz_attempt_answers aa
            JOIN public.quiz_attempts t ON t.id = aa.attempt_id
           WHERE t.duel_id = d.id AND t.mode = 'duel'
             AND aa.question_id = ANY(d.question_ids)
             AND t.user_id = coalesce(d.opponent_id,
                   (SELECT t2.user_id FROM public.quiz_attempts t2
                     WHERE t2.duel_id = d.id AND t2.user_id <> d.creator_id
                     ORDER BY t2.started_at LIMIT 1))) AS o_cor,
         EXISTS (SELECT 1 FROM public.quiz_attempts t
                  WHERE t.duel_id = d.id AND t.mode = 'duel'
                    AND t.finished_at IS NOT NULL
                    AND t.user_id = coalesce(d.opponent_id,
                          (SELECT t2.user_id FROM public.quiz_attempts t2
                            WHERE t2.duel_id = d.id AND t2.user_id <> d.creator_id
                            ORDER BY t2.started_at LIMIT 1))) AS o_fin,
         (SELECT t.duration_seconds FROM public.quiz_attempts t
           WHERE t.duel_id = d.id AND t.mode = 'duel' AND t.finished_at IS NOT NULL
             AND t.user_id = coalesce(d.opponent_id,
                   (SELECT t2.user_id FROM public.quiz_attempts t2
                     WHERE t2.duel_id = d.id AND t2.user_id <> d.creator_id
                     ORDER BY t2.started_at LIMIT 1))
           ORDER BY t.finished_at DESC LIMIT 1) AS o_dur
    FROM public.duels d
   WHERE auth.uid() IS NOT NULL
     AND d.status <> 'expired'
     AND (p_duel_id IS NOT NULL
          OR coalesce(d.accepted_at, d.created_at) >= now() - interval '7 days')
     AND (p_duel_id IS NULL OR d.id = p_duel_id)
     -- Privado fora do feed; direto só para quem joga.
     AND ((p_duel_id IS NULL AND NOT public.duel_is_private(d.id))
          OR (p_duel_id IS NOT NULL
              AND (NOT public.duel_is_private(d.id)
                   OR auth.uid() IN (d.creator_id, d.opponent_id))))
)
SELECT b.id, b.subject, b.created_at, b.acc, b.starts_at, now(),
       CASE WHEN b.c_fin AND b.o_fin THEN 'finished'
            WHEN b.starts_at > now() THEN 'countdown'
            WHEN coalesce(b.starts_at, b.acc) >= now() - interval '30 minutes' THEN 'live'
            ELSE 'stalled' END,
       split_part(coalesce((SELECT p.name FROM public.profiles p WHERE p.id = b.creator_id), 'Aluno'), ' ', 1),
       split_part(coalesce((SELECT p.name FROM public.profiles p WHERE p.id = b.opp_id), 'Aluno'), ' ', 1),
       coalesce(nullif(b.total_q, 0), 10),
       least(b.c_ans, coalesce(nullif(b.total_q, 0), 10)),
       least(b.c_cor, coalesce(nullif(b.total_q, 0), 10)),
       b.c_fin, b.c_dur,
       least(b.o_ans, coalesce(nullif(b.total_q, 0), 10)),
       least(b.o_cor, coalesce(nullif(b.total_q, 0), 10)),
       b.o_fin, b.o_dur,
       coalesce(s.creator_wins, 0), coalesce(s.opponent_wins, 0),
       auth.uid() IN (b.creator_id, b.opp_id),
       auth.uid() = b.creator_id,
       auth.uid() = b.opp_id
  FROM base b
  LEFT JOIN LATERAL public.duel_series_wins(b.id) s ON TRUE
 WHERE b.opp_id IS NOT NULL
 ORDER BY CASE WHEN b.c_fin AND b.o_fin THEN 2
               WHEN b.starts_at > now() THEN 1
               WHEN coalesce(b.starts_at, b.acc) >= now() - interval '30 minutes' THEN 0
               ELSE 3 END,
          b.acc DESC
 LIMIT least(greatest(coalesce(p_limit, 8), 1), 20)
$$;

CREATE OR REPLACE FUNCTION public.spectate_duel(p_duel_id uuid)
RETURNS TABLE(id uuid, subject text, created_at timestamptz, accepted_at timestamptz,
              starts_at timestamptz, server_now timestamptz, phase text,
              creator_name text, opponent_name text, total_questions int,
              creator_answered int, creator_correct int, creator_finished bool,
              creator_duration int, opponent_answered int, opponent_correct int,
              opponent_finished bool, opponent_duration int,
              series_creator_wins int, series_opponent_wins int,
              is_mine bool, is_creator bool, is_opponent bool)
LANGUAGE sql SECURITY DEFINER SET search_path = public AS $$
  SELECT * FROM public.community_duel_feed(1, p_duel_id)
$$;
GRANT EXECUTE ON FUNCTION public.community_duel_feed(int, uuid),
  public.spectate_duel(uuid) TO authenticated;

-- Autorização Realtime (canais privados do front novo).
-- Helpers SECURITY DEFINER: a policy roda como authenticated e a
-- leitura de public.duels passaria pela RLS da tabela.
CREATE OR REPLACE FUNCTION public.realtime_duel_progress_access(p_topic TEXT)
RETURNS BOOLEAN
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT auth.uid() IS NOT NULL
     AND p_topic ~ '^duel-progress-[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$'
     AND EXISTS (
       SELECT 1 FROM public.duels d
        WHERE d.id = substring(p_topic FROM 15)::uuid
          AND auth.uid() IN (d.creator_id, d.opponent_id))
$$;

CREATE OR REPLACE FUNCTION public.realtime_duel_live_read(p_topic TEXT)
RETURNS BOOLEAN
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT auth.uid() IS NOT NULL
     AND p_topic ~ '^duel-live-[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$'
     AND EXISTS (
       SELECT 1 FROM public.duels d
        WHERE d.id = substring(p_topic FROM 11)::uuid
          AND (NOT public.duel_is_private(d.id)
               OR auth.uid() IN (d.creator_id, d.opponent_id)))
$$;

CREATE OR REPLACE FUNCTION public.realtime_duel_live_write(p_topic TEXT, p_extension TEXT)
RETURNS BOOLEAN
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT auth.uid() IS NOT NULL
     AND p_topic ~ '^duel-live-[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$'
     AND EXISTS (
       SELECT 1 FROM public.duels d
        WHERE d.id = substring(p_topic FROM 11)::uuid
          AND CASE
                -- Presença: quem pode ler pode anunciar (jogador
                -- anuncia player:true, espectador spectator:true).
                WHEN p_extension = 'presence'
                  THEN (NOT public.duel_is_private(d.id)
                        OR auth.uid() IN (d.creator_id, d.opponent_id))
                -- Torcida (broadcast): só espectador de duelo da
                -- comunidade. Jogador não torce no próprio duelo,
                -- nem para o adversário, nem "para os dois".
                WHEN p_extension = 'broadcast'
                  THEN (NOT public.duel_is_private(d.id)
                        AND auth.uid() <> d.creator_id
                        AND (d.opponent_id IS NULL OR auth.uid() <> d.opponent_id))
                ELSE FALSE
              END)
$$;

REVOKE ALL ON FUNCTION public.realtime_duel_progress_access(TEXT),
  public.realtime_duel_live_read(TEXT),
  public.realtime_duel_live_write(TEXT, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.realtime_duel_progress_access(TEXT),
  public.realtime_duel_live_read(TEXT),
  public.realtime_duel_live_write(TEXT, TEXT) TO authenticated;

-- RLS de realtime.messages já vem ligada pelo Supabase; NÃO dar
-- ALTER TABLE ... ENABLE ROW LEVEL SECURITY aqui (falha por dono).
DROP POLICY IF EXISTS "passei_duel_realtime_read" ON realtime.messages;
CREATE POLICY "passei_duel_realtime_read"
  ON realtime.messages FOR SELECT TO authenticated
  USING (
    realtime.messages.extension IN ('broadcast', 'presence')
    AND (
      realtime.topic() = 'desafios-online'
      OR public.realtime_duel_live_read(realtime.topic())
      OR public.realtime_duel_progress_access(realtime.topic())
    )
  );

DROP POLICY IF EXISTS "passei_duel_realtime_write" ON realtime.messages;
CREATE POLICY "passei_duel_realtime_write"
  ON realtime.messages FOR INSERT TO authenticated
  WITH CHECK (
    (realtime.topic() = 'desafios-online'
     AND realtime.messages.extension IN ('broadcast', 'presence'))
    OR public.realtime_duel_live_write(realtime.topic(), realtime.messages.extension)
    OR (realtime.messages.extension = 'broadcast'
        AND public.realtime_duel_progress_access(realtime.topic()))
  );

NOTIFY pgrst, 'reload schema';

-- Conferência (só leitura):
SELECT proname FROM pg_proc
 WHERE pronamespace = 'public'::regnamespace
   AND proname IN ('community_duel_feed', 'spectate_duel', 'duel_is_private',
                   'realtime_duel_progress_access', 'realtime_duel_live_read',
                   'realtime_duel_live_write')
 ORDER BY proname;
SELECT policyname, cmd, roles FROM pg_policies
 WHERE schemaname = 'realtime' AND tablename = 'messages'
 ORDER BY policyname, cmd;
SELECT (SELECT COUNT(*) FROM public.profiles) AS profiles,
       (SELECT COUNT(*) FROM public.quizzes) AS quizzes,
       (SELECT COUNT(*) FROM public.questions) AS questions,
       (SELECT COUNT(*) FROM public.duels) AS duels;
