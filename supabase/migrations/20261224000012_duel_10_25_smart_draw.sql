-- Homologação: duelo rápido de 10 ou longo de 25 questões, com
-- sorteio inteligente em rodízio pelo banco da matéria.
-- Os dois jogadores recebem as MESMAS questões. O sorteio prefere
-- questão nunca vista por nenhum dos dois; depois, a que foi vista
-- há mais tempo por qualquer um deles. Com 100 questões e duelo de
-- 25, o mesmo par joga 4 rodadas sem repetir; na quinta volta a
-- rodada mais antiga, misturada de novo.
-- Link sem oponente só sorteia no aceite, quando os dois jogadores
-- são conhecidos. Desafio direto sorteia na criação.
-- Aplicar manualmente SÓ no Supabase de HOMOLOGAÇÃO
-- (ref gshegbecgsalstsebqjq). Produção não.

ALTER TABLE public.duels
  ADD COLUMN IF NOT EXISTS question_count INTEGER NOT NULL DEFAULT 10;
UPDATE public.duels
   SET question_count = CASE
     WHEN coalesce(array_length(question_ids, 1), 0) = 25 THEN 25
     ELSE 10 END
 WHERE question_count NOT IN (10, 25)
    OR (coalesce(array_length(question_ids, 1), 0) = 25 AND question_count <> 25);
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
     WHERE conname = 'duels_question_count_check'
       AND conrelid = 'public.duels'::regclass
  ) THEN
    ALTER TABLE public.duels
      ADD CONSTRAINT duels_question_count_check
      CHECK (question_count IN (10, 25));
  END IF;
END $$;
CREATE INDEX IF NOT EXISTS idx_duels_creator_created
  ON public.duels(creator_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_attempts_duel_user
  ON public.quiz_attempts(duel_id, user_id);

-- Histórico de exposição de um aluno: duelos reservados/jogados,
-- tentativas cronometradas normais e respostas salvas da prova.
-- Chamada expirada sem aceite não queima questão do rodízio.
CREATE OR REPLACE FUNCTION public.duel_question_history(
  p_user UUID, p_exclude_duel UUID DEFAULT NULL)
RETURNS TABLE(question_id UUID, last_seen TIMESTAMPTZ, seen_count INTEGER)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  WITH seen AS (
    SELECT qid AS question_id,
           coalesce(d.accepted_at, d.created_at) AS seen_at
      FROM public.duels d
      CROSS JOIN LATERAL unnest(d.question_ids) AS qid
     WHERE p_user IN (d.creator_id, d.opponent_id)
       AND (p_exclude_duel IS NULL OR d.id <> p_exclude_duel)
       AND d.status <> 'expired'
       AND coalesce(array_length(d.question_ids, 1), 0) > 0
       AND NOT (
         d.accepted_at IS NULL AND (
           (d.opponent_id IS NOT NULL AND d.created_at < now() - interval '24 hours')
           OR d.expires_at < now()
         )
       )
    UNION ALL
    SELECT aa.question_id, aa.answered_at
      FROM public.quiz_attempt_answers aa
      JOIN public.quiz_attempts t ON t.id = aa.attempt_id
     WHERE t.user_id = p_user AND t.mode = 'normal'
    UNION ALL
    SELECT a.question_id, coalesce(a.updated_at, '-infinity'::timestamptz)
      FROM public.quiz_answers a
     WHERE a.user_id = p_user
  )
  SELECT question_id, max(seen_at), count(*)::INTEGER
    FROM seen
   GROUP BY question_id
$$;
REVOKE ALL ON FUNCTION public.duel_question_history(UUID, UUID)
  FROM PUBLIC, anon, authenticated;

-- Sorteio: nunca vista pelos dois primeiro; depois a exposição mais
-- antiga de qualquer um dos dois; empate mistura com random().
CREATE OR REPLACE FUNCTION public.pick_duel_questions(
  p_subject TEXT, p_creator UUID, p_opponent UUID,
  p_count INTEGER, p_exclude_duel UUID DEFAULT NULL)
RETURNS UUID[]
LANGUAGE sql SECURITY DEFINER SET search_path = public AS $$
  WITH pool AS (
    SELECT q.id
      FROM public.questions q
      JOIN public.quizzes z ON z.id = q.quiz_id
     WHERE z.visibility = 'public'
       AND (p_subject IS NULL OR p_subject = ''
            OR z.course ILIKE '%'||p_subject||'%'
            OR z.title ILIKE '%'||p_subject||'%')
     GROUP BY q.id
  ), ranked AS (
    SELECT p.id,
           row_number() OVER (
             ORDER BY greatest(
                        coalesce(ch.last_seen, '-infinity'::timestamptz),
                        coalesce(oh.last_seen, '-infinity'::timestamptz)) ASC,
                      (coalesce(ch.seen_count, 0) + coalesce(oh.seen_count, 0)) ASC,
                      random()
           ) AS rn
      FROM pool p
      LEFT JOIN public.duel_question_history(p_creator, p_exclude_duel) ch
        ON ch.question_id = p.id
      LEFT JOIN public.duel_question_history(p_opponent, p_exclude_duel) oh
        ON p_opponent IS NOT NULL AND oh.question_id = p.id
  )
  SELECT array_agg(id ORDER BY rn)
    FROM ranked
   WHERE rn <= p_count
$$;
REVOKE ALL ON FUNCTION public.pick_duel_questions(TEXT, UUID, UUID, INTEGER, UUID)
  FROM PUBLIC, anon, authenticated;

-- Criar duelo de 10 ou 25. Mantém a trava Premium dos dois lados no
-- desafio direto. Link guarda só o tamanho e sorteia no aceite,
-- para considerar o histórico de quem entrar pelo link também.
DROP FUNCTION IF EXISTS public.create_duel(TEXT, UUID);
CREATE OR REPLACE FUNCTION public.create_duel(
  p_subject TEXT DEFAULT NULL, p_opponent UUID DEFAULT NULL,
  p_question_count INTEGER DEFAULT 10)
RETURNS UUID LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_ids UUID[]; v_id UUID; v_count INTEGER;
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

  -- No link, esta chamada só confere se o banco da matéria aguenta
  -- o tamanho escolhido; as questões finais saem no aceite.
  v_ids := public.pick_duel_questions(
    nullif(p_subject, ''), auth.uid(), p_opponent, v_count, NULL);
  IF v_ids IS NULL OR coalesce(array_length(v_ids, 1), 0) < v_count THEN
    RAISE EXCEPTION 'questoes insuficientes para duelo';
  END IF;

  INSERT INTO public.duels(
    creator_id, opponent_id, subject, question_ids, question_count)
  VALUES (
    auth.uid(), p_opponent, nullif(p_subject, ''),
    CASE WHEN p_opponent IS NULL THEN '{}'::UUID[] ELSE v_ids END,
    v_count)
  RETURNING id INTO v_id;
  RETURN v_id;
END $$;
GRANT EXECUTE ON FUNCTION public.create_duel(TEXT, UUID, INTEGER) TO authenticated;

-- Aceitar mantém expiração e Premium. Se veio por link, sorteia
-- agora com o histórico dos dois e congela as mesmas questões.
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

-- Tela do duelo recebe o tamanho escolhido antes das questões.
DROP FUNCTION IF EXISTS public.get_duel(UUID);
CREATE FUNCTION public.get_duel(p_duel_id UUID)
RETURNS TABLE(id UUID, creator_id UUID, creator_name TEXT, opponent_id UUID,
              opponent_name TEXT, subject TEXT, status TEXT, expires_at TIMESTAMPTZ,
              accepted_at TIMESTAMPTZ, starts_at TIMESTAMPTZ, server_now TIMESTAMPTZ,
              question_count INTEGER,
              my_attempt_id UUID, my_correct INTEGER, my_duration INTEGER,
              other_correct INTEGER, other_duration INTEGER, other_finished BOOLEAN)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE d public.duels%ROWTYPE;
BEGIN
  SELECT * INTO d FROM public.duels WHERE duels.id = p_duel_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'duelo nao encontrado'; END IF;
  IF auth.uid() IS NOT NULL AND auth.uid() <> d.creator_id AND d.opponent_id IS NULL
     AND public.duel_user_is_premium(auth.uid()) THEN
    UPDATE public.duels SET opponent_id = auth.uid() WHERE duels.id = p_duel_id;
    d.opponent_id := auth.uid();
  END IF;
  RETURN QUERY SELECT d.id, d.creator_id,
    (SELECT coalesce(name,'Aluno') FROM public.profiles WHERE profiles.id=d.creator_id),
    d.opponent_id,
    (SELECT coalesce(name,'Aluno') FROM public.profiles WHERE profiles.id=d.opponent_id),
    d.subject, d.status, d.expires_at, d.accepted_at, d.starts_at, now(),
    coalesce(d.question_count, 10),
    (SELECT t.id FROM public.quiz_attempts t WHERE t.duel_id=d.id AND t.user_id=auth.uid() ORDER BY t.started_at DESC LIMIT 1),
    (SELECT t.correct_count FROM public.quiz_attempts t WHERE t.duel_id=d.id AND t.user_id=auth.uid() AND t.finished_at IS NOT NULL ORDER BY t.finished_at DESC LIMIT 1),
    (SELECT t.duration_seconds FROM public.quiz_attempts t WHERE t.duel_id=d.id AND t.user_id=auth.uid() AND t.finished_at IS NOT NULL ORDER BY t.finished_at DESC LIMIT 1),
    (SELECT t.correct_count FROM public.quiz_attempts t WHERE t.duel_id=d.id AND t.user_id<>auth.uid() AND t.finished_at IS NOT NULL ORDER BY t.finished_at DESC LIMIT 1),
    (SELECT t.duration_seconds FROM public.quiz_attempts t WHERE t.duel_id=d.id AND t.user_id<>auth.uid() AND t.finished_at IS NOT NULL ORDER BY t.finished_at DESC LIMIT 1),
    EXISTS(SELECT 1 FROM public.quiz_attempts t WHERE t.duel_id=d.id AND t.user_id<>auth.uid() AND t.finished_at IS NOT NULL);
END $$;
GRANT EXECUTE ON FUNCTION public.get_duel(UUID) TO authenticated;

-- Chamadas mostram 10 ou 25 e continuam expirando as antigas.
DROP FUNCTION IF EXISTS public.my_duels();
CREATE FUNCTION public.my_duels()
RETURNS TABLE(id UUID, subject TEXT, status TEXT, created_at TIMESTAMPTZ,
              creator_name TEXT, opponent_name TEXT, i_am_creator BOOLEAN,
              accepted_at TIMESTAMPTZ, starts_at TIMESTAMPTZ, expires_at TIMESTAMPTZ,
              question_count INTEGER)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  PERFORM public.expire_old_duel_calls();
  RETURN QUERY
  SELECT d.id, d.subject, d.status, d.created_at,
    (SELECT coalesce(name,'Aluno') FROM public.profiles WHERE id=d.creator_id),
    (SELECT coalesce(name,'Aluno') FROM public.profiles WHERE id=d.opponent_id),
    d.creator_id = auth.uid(), d.accepted_at, d.starts_at, d.expires_at,
    coalesce(d.question_count, 10)
  FROM public.duels d
  WHERE auth.uid() IN (d.creator_id, d.opponent_id)
  ORDER BY d.created_at DESC LIMIT 20;
END $$;
GRANT EXECUTE ON FUNCTION public.my_duels() TO authenticated;

-- Série melhor de 3 separa matéria E tamanho: revanche de 25 não
-- mistura com série de 10 do mesmo par.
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
        AND coalesce(d.question_count, 10) = coalesce(cur.question_count, 10)
        AND ((d.creator_id = cur.creator_id AND d.opponent_id = cur.opponent_id)
          OR (d.creator_id = cur.opponent_id AND d.opponent_id = cur.creator_id))
        AND d.created_at <= cur.created_at
      ORDER BY d.created_at DESC LIMIT 9
    ) recent ORDER BY created_at ASC
  LOOP
    IF r.c_correct IS NULL OR r.o_correct IS NULL THEN CONTINUE; END IF;
    IF cw >= 2 OR ow >= 2 THEN cw := 0; ow := 0; END IF;
    IF r.c_correct = r.o_correct
       AND coalesce(r.c_duration, 2147483647) = coalesce(r.o_duration, 2147483647) THEN
      CONTINUE;
    ELSIF r.c_correct > r.o_correct
       OR (r.c_correct = r.o_correct
           AND coalesce(r.c_duration, 2147483647) < coalesce(r.o_duration, 2147483647)) THEN
      IF r.creator_id = cur.creator_id THEN cw := cw + 1; ELSE ow := ow + 1; END IF;
    ELSE
      IF r.creator_id = cur.creator_id THEN ow := ow + 1; ELSE cw := cw + 1; END IF;
    END IF;
  END LOOP;
  IF (cw >= 2 OR ow >= 2) AND NOT EXISTS (
    SELECT 1 FROM public.quiz_attempts t
    WHERE t.duel_id = cur.id AND t.finished_at IS NOT NULL
    GROUP BY t.duel_id HAVING count(DISTINCT t.user_id) >= 2
  ) THEN
    cw := 0; ow := 0;
  END IF;
  RETURN QUERY SELECT cw, ow;
END $$;
REVOKE ALL ON FUNCTION public.duel_series_wins(UUID) FROM PUBLIC, anon, authenticated;

NOTIFY pgrst, 'reload schema';
