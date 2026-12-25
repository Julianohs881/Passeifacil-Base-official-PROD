-- Gamificação (teste): cronômetro+ranking, duelo 10 questões, top ajudantes,
-- sequência/meta e revisão de erradas. Sem IA. Migration ADITIVA.
-- Aplicar manualmente SÓ no Supabase de HOMOLOGAÇÃO (ref gshegbecgsalstsebqjq)
-- antes de qualquer promoção. Não altera tabelas existentes.

CREATE TABLE IF NOT EXISTS public.quiz_attempts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  quiz_id UUID REFERENCES public.quizzes(id) ON DELETE CASCADE,
  duel_id UUID,
  mode TEXT NOT NULL DEFAULT 'normal' CHECK (mode IN ('normal','duel')),
  started_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  finished_at TIMESTAMPTZ,
  duration_seconds INTEGER,
  correct_count INTEGER,
  total_questions INTEGER,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS public.quiz_attempt_answers (
  attempt_id UUID NOT NULL REFERENCES public.quiz_attempts(id) ON DELETE CASCADE,
  question_id UUID NOT NULL REFERENCES public.questions(id) ON DELETE CASCADE,
  selected_option INTEGER NOT NULL,
  is_correct BOOLEAN NOT NULL,
  answered_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (attempt_id, question_id)
);
CREATE TABLE IF NOT EXISTS public.duels (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  creator_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  opponent_id UUID REFERENCES auth.users(id) ON DELETE CASCADE,
  subject TEXT,
  question_ids UUID[] NOT NULL,
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open','finished','expired')),
  expires_at TIMESTAMPTZ NOT NULL DEFAULT (now() + interval '7 days'),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE public.quiz_attempts
  ADD CONSTRAINT quiz_attempts_duel_fk FOREIGN KEY (duel_id)
  REFERENCES public.duels(id) ON DELETE CASCADE;
CREATE INDEX IF NOT EXISTS idx_attempts_quiz_rank
  ON public.quiz_attempts(quiz_id, correct_count DESC, duration_seconds ASC)
  WHERE finished_at IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_attempts_user ON public.quiz_attempts(user_id, started_at DESC);
CREATE INDEX IF NOT EXISTS idx_duels_opponent ON public.duels(opponent_id, created_at DESC);

ALTER TABLE public.quiz_attempts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.quiz_attempt_answers ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.duels ENABLE ROW LEVEL SECURITY;
-- Sem policies diretas: acesso só pelas RPCs SECURITY DEFINER abaixo.

-- Inicia tentativa cronometrada de uma prova (tempo do servidor).
CREATE OR REPLACE FUNCTION public.start_quiz_attempt(p_quiz_id UUID)
RETURNS TABLE(attempt_id UUID, started_at TIMESTAMPTZ)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'login necessario'; END IF;
  RETURN QUERY INSERT INTO public.quiz_attempts(user_id, quiz_id)
    VALUES (auth.uid(), p_quiz_id) RETURNING id, quiz_attempts.started_at;
END $$;

-- Finaliza: banco confere gabarito e calcula tempo/acerto.
-- p_answers: [{"question_id":"...","selected_option":0}, ...]
CREATE OR REPLACE FUNCTION public.finish_quiz_attempt(p_attempt_id UUID, p_answers JSONB)
RETURNS TABLE(correct_count INTEGER, total_questions INTEGER, duration_seconds INTEGER)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE a public.quiz_attempts%ROWTYPE; v_correct INTEGER; v_total INTEGER; v_dur INTEGER;
BEGIN
  SELECT * INTO a FROM public.quiz_attempts WHERE id = p_attempt_id AND user_id = auth.uid();
  IF NOT FOUND THEN RAISE EXCEPTION 'tentativa nao encontrada'; END IF;
  IF a.finished_at IS NOT NULL THEN
    RETURN QUERY SELECT a.correct_count, a.total_questions, a.duration_seconds; RETURN;
  END IF;
  INSERT INTO public.quiz_attempt_answers(attempt_id, question_id, selected_option, is_correct)
  SELECT p_attempt_id, q.id, (e->>'selected_option')::INTEGER,
         (e->>'selected_option')::INTEGER = q.correct_index
  FROM jsonb_array_elements(p_answers) e
  JOIN public.questions q ON q.id = (e->>'question_id')::UUID
  ON CONFLICT (attempt_id, question_id) DO NOTHING;
  SELECT count(*) FILTER (WHERE is_correct), count(*) INTO v_correct, v_total
    FROM public.quiz_attempt_answers WHERE attempt_id = p_attempt_id;
  v_dur := GREATEST(1, EXTRACT(EPOCH FROM (now() - a.started_at))::INTEGER);
  UPDATE public.quiz_attempts SET finished_at = now(), duration_seconds = v_dur,
    correct_count = v_correct, total_questions = v_total WHERE id = p_attempt_id;
  RETURN QUERY SELECT v_correct, v_total, v_dur;
END $$;

-- Ranking da prova: mais acertos, depois menor tempo. Melhor tentativa por aluno.
CREATE OR REPLACE FUNCTION public.quiz_ranking(p_quiz_id UUID, p_limit INTEGER DEFAULT 20)
RETURNS TABLE(user_id UUID, name TEXT, avatar_url TEXT, correct_count INTEGER,
              total_questions INTEGER, duration_seconds INTEGER, finished_at TIMESTAMPTZ)
LANGUAGE sql SECURITY DEFINER SET search_path = public AS $$
  SELECT * FROM (
    SELECT DISTINCT ON (t.user_id) t.user_id, coalesce(p.name,'Aluno') AS name,
           p.avatar_url, t.correct_count, t.total_questions,
           t.duration_seconds, t.finished_at
    FROM public.quiz_attempts t LEFT JOIN public.profiles p ON p.id = t.user_id
    WHERE t.quiz_id = p_quiz_id AND t.mode='normal' AND t.finished_at IS NOT NULL
    ORDER BY t.user_id, t.correct_count DESC, t.duration_seconds ASC, t.finished_at ASC
  ) best
  ORDER BY correct_count DESC, duration_seconds ASC, finished_at ASC
  LIMIT p_limit
$$;

-- Top ajudantes da Comunidade no período (semana/mês): respostas, aceitas,
-- "Confio" recebidos e pontos ganhos no período (não saldo trocável).
CREATE OR REPLACE FUNCTION public.community_top_helpers(p_days INTEGER DEFAULT 7, p_limit INTEGER DEFAULT 10)
RETURNS TABLE(user_id UUID, name TEXT, avatar_url TEXT, answers BIGINT,
              accepted BIGINT, trust_received BIGINT, points_earned BIGINT)
LANGUAGE sql SECURITY DEFINER SET search_path = public AS $$
  WITH since AS (SELECT now() - make_interval(days => p_days) AS ts),
  ans AS (
    SELECT a.user_id, count(*) AS answers,
      count(*) FILTER (WHERE q.accepted_answer_id = a.id) AS accepted
    FROM public.community_answers a
    LEFT JOIN public.community_questions q ON q.id = a.question_id, since
    WHERE a.created_at >= since.ts GROUP BY a.user_id),
  tr AS (
    SELECT a.user_id, count(*) AS trust_received
    FROM public.community_answer_votes v
    JOIN public.community_answers a ON a.id = v.answer_id, since
    WHERE v.trust AND v.created_at >= since.ts GROUP BY a.user_id),
  pts AS (
    SELECT l.user_id, sum(l.points) AS points_earned
    FROM public.community_points_ledger l, since
    WHERE l.created_at >= since.ts GROUP BY l.user_id),
  ids AS (SELECT user_id FROM ans UNION SELECT user_id FROM tr UNION SELECT user_id FROM pts)
  SELECT i.user_id, coalesce(p.name,'Aluno'), p.avatar_url,
         coalesce(ans.answers,0), coalesce(ans.accepted,0),
         coalesce(tr.trust_received,0), coalesce(pts.points_earned,0)
  FROM ids i
  LEFT JOIN public.profiles p ON p.id = i.user_id
  LEFT JOIN ans ON ans.user_id = i.user_id
  LEFT JOIN tr ON tr.user_id = i.user_id
  LEFT JOIN pts ON pts.user_id = i.user_id
  ORDER BY coalesce(pts.points_earned,0) DESC, coalesce(ans.accepted,0) DESC,
           coalesce(tr.trust_received,0) DESC, coalesce(ans.answers,0) DESC
  LIMIT p_limit
$$;

-- Duelo: sorteia 10 questões de provas públicas (matéria opcional = course do quiz),
-- congela os ids para os dois responderem as mesmas.
CREATE OR REPLACE FUNCTION public.create_duel(p_subject TEXT DEFAULT NULL, p_opponent UUID DEFAULT NULL)
RETURNS UUID LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_ids UUID[]; v_id UUID;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'login necessario'; END IF;
  SELECT array_agg(id) INTO v_ids FROM (
    SELECT q.id FROM public.questions q JOIN public.quizzes z ON z.id = q.quiz_id
    WHERE z.visibility = 'public'
      AND (p_subject IS NULL OR p_subject = '' OR z.course ILIKE '%'||p_subject||'%'
           OR z.title ILIKE '%'||p_subject||'%')
    ORDER BY random() LIMIT 10) s;
  IF v_ids IS NULL OR array_length(v_ids,1) < 10 THEN
    RAISE EXCEPTION 'questoes insuficientes para duelo';
  END IF;
  INSERT INTO public.duels(creator_id, opponent_id, subject, question_ids)
  VALUES (auth.uid(), p_opponent, nullif(p_subject,''), v_ids) RETURNING id INTO v_id;
  RETURN v_id;
END $$;

CREATE OR REPLACE FUNCTION public.get_duel(p_duel_id UUID)
RETURNS TABLE(id UUID, creator_id UUID, creator_name TEXT, opponent_id UUID,
              opponent_name TEXT, subject TEXT, status TEXT, expires_at TIMESTAMPTZ,
              my_attempt_id UUID, my_correct INTEGER, my_duration INTEGER,
              other_correct INTEGER, other_duration INTEGER, other_finished BOOLEAN)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE d public.duels%ROWTYPE;
BEGIN
  SELECT * INTO d FROM public.duels WHERE duels.id = p_duel_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'duelo nao encontrado'; END IF;
  -- Quem abre o link vira o oponente (se não for o criador e vaga livre).
  IF auth.uid() IS NOT NULL AND auth.uid() <> d.creator_id AND d.opponent_id IS NULL THEN
    UPDATE public.duels SET opponent_id = auth.uid() WHERE duels.id = p_duel_id;
    d.opponent_id := auth.uid();
  END IF;
  RETURN QUERY SELECT d.id, d.creator_id,
    (SELECT coalesce(name,'Aluno') FROM public.profiles WHERE profiles.id=d.creator_id),
    d.opponent_id,
    (SELECT coalesce(name,'Aluno') FROM public.profiles WHERE profiles.id=d.opponent_id),
    d.subject, d.status, d.expires_at,
    (SELECT t.id FROM public.quiz_attempts t WHERE t.duel_id=d.id AND t.user_id=auth.uid() ORDER BY t.started_at DESC LIMIT 1),
    (SELECT t.correct_count FROM public.quiz_attempts t WHERE t.duel_id=d.id AND t.user_id=auth.uid() AND t.finished_at IS NOT NULL ORDER BY t.finished_at DESC LIMIT 1),
    (SELECT t.duration_seconds FROM public.quiz_attempts t WHERE t.duel_id=d.id AND t.user_id=auth.uid() AND t.finished_at IS NOT NULL ORDER BY t.finished_at DESC LIMIT 1),
    (SELECT t.correct_count FROM public.quiz_attempts t WHERE t.duel_id=d.id AND t.user_id<>auth.uid() AND t.finished_at IS NOT NULL ORDER BY t.finished_at DESC LIMIT 1),
    (SELECT t.duration_seconds FROM public.quiz_attempts t WHERE t.duel_id=d.id AND t.user_id<>auth.uid() AND t.finished_at IS NOT NULL ORDER BY t.finished_at DESC LIMIT 1),
    EXISTS(SELECT 1 FROM public.quiz_attempts t WHERE t.duel_id=d.id AND t.user_id<>auth.uid() AND t.finished_at IS NOT NULL);
END $$;

-- Questões do duelo SEM gabarito.
CREATE OR REPLACE FUNCTION public.get_duel_questions(p_duel_id UUID)
RETURNS TABLE(id UUID, statement TEXT, options TEXT[], image_url TEXT)
LANGUAGE sql SECURITY DEFINER SET search_path = public AS $$
  SELECT q.id, q.statement, q.options, q.image_url
  FROM public.duels d JOIN public.questions q ON q.id = ANY(d.question_ids)
  WHERE d.id = p_duel_id
  ORDER BY array_position(d.question_ids, q.id)
$$;

CREATE OR REPLACE FUNCTION public.start_duel_attempt(p_duel_id UUID)
RETURNS TABLE(attempt_id UUID, started_at TIMESTAMPTZ)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE d public.duels%ROWTYPE;
BEGIN
  SELECT * INTO d FROM public.duels WHERE id = p_duel_id;
  IF NOT FOUND OR auth.uid() NOT IN (d.creator_id, d.opponent_id) THEN
    RAISE EXCEPTION 'sem acesso ao duelo';
  END IF;
  IF d.expires_at < now() THEN RAISE EXCEPTION 'duelo expirado'; END IF;
  RETURN QUERY INSERT INTO public.quiz_attempts(user_id, duel_id, mode)
    VALUES (auth.uid(), p_duel_id, 'duel') RETURNING id, quiz_attempts.started_at;
END $$;

CREATE OR REPLACE FUNCTION public.my_duels()
RETURNS TABLE(id UUID, subject TEXT, status TEXT, created_at TIMESTAMPTZ,
              creator_name TEXT, opponent_name TEXT, i_am_creator BOOLEAN)
LANGUAGE sql SECURITY DEFINER SET search_path = public AS $$
  SELECT d.id, d.subject, d.status, d.created_at,
    (SELECT coalesce(name,'Aluno') FROM public.profiles WHERE id=d.creator_id),
    (SELECT coalesce(name,'Aluno') FROM public.profiles WHERE id=d.opponent_id),
    d.creator_id = auth.uid()
  FROM public.duels d
  WHERE auth.uid() IN (d.creator_id, d.opponent_id)
  ORDER BY d.created_at DESC LIMIT 20
$$;

-- Sequência de dias + meta do dia (10 questões), fuso America/Sao_Paulo.
CREATE OR REPLACE FUNCTION public.my_study_streak()
RETURNS TABLE(streak_days INTEGER, answered_today INTEGER, daily_goal INTEGER)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_streak INTEGER := 0; v_day DATE := (now() AT TIME ZONE 'America/Sao_Paulo')::DATE;
BEGIN
  -- hoje ainda sem resposta não quebra a sequência de ontem
  IF NOT EXISTS (SELECT 1 FROM public.quiz_attempt_answers aa
      JOIN public.quiz_attempts t ON t.id=aa.attempt_id
      WHERE t.user_id=auth.uid()
        AND (aa.answered_at AT TIME ZONE 'America/Sao_Paulo')::DATE = v_day) THEN
    v_day := v_day - 1;
  END IF;
  WHILE EXISTS (SELECT 1 FROM public.quiz_attempt_answers aa
      JOIN public.quiz_attempts t ON t.id=aa.attempt_id
      WHERE t.user_id=auth.uid()
        AND (aa.answered_at AT TIME ZONE 'America/Sao_Paulo')::DATE = v_day) LOOP
    v_streak := v_streak + 1; v_day := v_day - 1;
  END LOOP;
  RETURN QUERY SELECT v_streak,
    (SELECT count(*)::INTEGER FROM public.quiz_attempt_answers aa
     JOIN public.quiz_attempts t ON t.id=aa.attempt_id
     WHERE t.user_id=auth.uid()
       AND (aa.answered_at AT TIME ZONE 'America/Sao_Paulo')::DATE
           = (now() AT TIME ZONE 'America/Sao_Paulo')::DATE),
    10;
END $$;

-- Revisão: questões que o aluno errou (quiz_answers), lote simples.
CREATE OR REPLACE FUNCTION public.my_wrong_questions(p_limit INTEGER DEFAULT 10)
RETURNS TABLE(id UUID, statement TEXT, options TEXT[], correct_index INTEGER,
              explanation TEXT, quiz_title TEXT)
LANGUAGE sql SECURITY DEFINER SET search_path = public AS $$
  SELECT q.id, q.statement, q.options, q.correct_index, q.explanation, z.title
  FROM public.quiz_answers a
  JOIN public.questions q ON q.id = a.question_id
  JOIN public.quizzes z ON z.id = q.quiz_id
  WHERE a.user_id = auth.uid() AND a.is_correct = false
  ORDER BY a.updated_at DESC LIMIT p_limit
$$;

REVOKE ALL ON public.quiz_attempts, public.quiz_attempt_answers, public.duels FROM anon, authenticated;
GRANT EXECUTE ON FUNCTION public.start_quiz_attempt(UUID),
  public.finish_quiz_attempt(UUID, JSONB), public.quiz_ranking(UUID, INTEGER),
  public.community_top_helpers(INTEGER, INTEGER),
  public.create_duel(TEXT, UUID), public.get_duel(UUID),
  public.get_duel_questions(UUID), public.start_duel_attempt(UUID),
  public.my_duels(), public.my_study_streak(), public.my_wrong_questions(INTEGER)
  TO authenticated;
