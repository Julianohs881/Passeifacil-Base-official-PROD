-- Homologação: assistir/torcer/palpitar é para todo aluno logado;
-- jogar duelo é Premium, porque as questões vêm das provas pagas
-- da comunidade. Admin/dono (Juliano) passa sem assinatura, igual
-- ao restante do app. Premium temporário por pontos também vale.
-- Migration aditiva: só redefine RPCs do duelo, sem apagar dados.
-- Aplicar manualmente SÓ no Supabase de HOMOLOGAÇÃO
-- (ref gshegbecgsalstsebqjq). Produção não.

-- Quem pode jogar: dono/admin, assinante/manual vigente, acesso
-- vigente da assinatura ou Premium temporário trocado por pontos.
CREATE OR REPLACE FUNCTION public.duel_user_is_premium(p_user UUID)
RETURNS BOOLEAN
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT p_user IS NOT NULL AND (
    EXISTS (
      SELECT 1 FROM auth.users u
      WHERE u.id = p_user
        AND lower(coalesce(u.email::text, '')) = 'julianohs881@gmail.com'
    )
    OR EXISTS (SELECT 1 FROM public.app_admins a WHERE a.user_id = p_user)
    OR EXISTS (
      SELECT 1 FROM public.profiles p
      WHERE p.id = p_user
        AND (p.plan IN ('pro', 'assinante') OR p.manual_access = true
             OR p.has_access = true)
        AND (p.subscription_end_date IS NULL OR p.subscription_end_date > now())
    )
    OR EXISTS (
      SELECT 1 FROM public.community_points_redemptions r
      WHERE r.user_id = p_user AND r.ends_at > now()
    )
  )
$$;
REVOKE ALL ON FUNCTION public.duel_user_is_premium(UUID) FROM PUBLIC, anon, authenticated;

-- Criar duelo: só Premium. Desafiar amigo direto também exige amigo
-- Premium, para a chamada não nascer impossível de aceitar. Link sem
-- oponente continua: quem abrir só vira oponente se for Premium.
CREATE OR REPLACE FUNCTION public.create_duel(p_subject TEXT DEFAULT NULL, p_opponent UUID DEFAULT NULL)
RETURNS UUID LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_ids UUID[]; v_id UUID; v_prev UUID[];
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'login necessario'; END IF;
  IF NOT public.duel_user_is_premium(auth.uid()) THEN
    RAISE EXCEPTION 'premium necessario para jogar duelo';
  END IF;
  IF p_opponent IS NOT NULL AND p_opponent = auth.uid() THEN
    RAISE EXCEPTION 'escolha um amigo para duelar';
  END IF;
  IF p_opponent IS NOT NULL AND NOT public.duel_user_is_premium(p_opponent) THEN
    RAISE EXCEPTION 'amigo ainda nao assinante para jogar duelo';
  END IF;
  SELECT d.question_ids INTO v_prev
  FROM public.duels d
  WHERE p_opponent IS NOT NULL
    AND ((d.creator_id = auth.uid() AND d.opponent_id = p_opponent)
      OR (d.creator_id = p_opponent AND d.opponent_id = auth.uid()))
    AND coalesce(d.subject,'') = coalesce(nullif(p_subject,''),'')
  ORDER BY d.created_at DESC LIMIT 1;
  SELECT array_agg(id) INTO v_ids FROM (
    SELECT q.id FROM public.questions q JOIN public.quizzes z ON z.id = q.quiz_id
    WHERE z.visibility = 'public'
      AND (p_subject IS NULL OR p_subject = '' OR z.course ILIKE '%'||p_subject||'%'
           OR z.title ILIKE '%'||p_subject||'%')
    ORDER BY (v_prev IS NOT NULL AND q.id = ANY(v_prev)) ASC, random()
    LIMIT 10) s;
  IF v_ids IS NULL OR array_length(v_ids,1) < 10 THEN
    RAISE EXCEPTION 'questoes insuficientes para duelo';
  END IF;
  INSERT INTO public.duels(creator_id, opponent_id, subject, question_ids)
  VALUES (auth.uid(), p_opponent, nullif(p_subject,''), v_ids) RETURNING id INTO v_id;
  RETURN v_id;
END $$;
GRANT EXECUTE ON FUNCTION public.create_duel(TEXT, UUID) TO authenticated;

-- Aceitar: só Premium dos dois lados. Aluno gratuito continua podendo
-- recusar, assistir, torcer e palpitar.
CREATE OR REPLACE FUNCTION public.accept_duel(p_duel_id UUID)
RETURNS TABLE(accepted_at TIMESTAMPTZ, starts_at TIMESTAMPTZ, server_now TIMESTAMPTZ)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE d public.duels%ROWTYPE;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'login necessario'; END IF;
  IF NOT public.duel_user_is_premium(auth.uid()) THEN
    RAISE EXCEPTION 'premium necessario para jogar duelo';
  END IF;
  SELECT * INTO d FROM public.duels WHERE id = p_duel_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'duelo nao encontrado'; END IF;
  IF d.expires_at < now() THEN RAISE EXCEPTION 'duelo expirado'; END IF;
  IF auth.uid() = d.creator_id THEN
    RAISE EXCEPTION 'criador aguarda o aceite do amigo';
  END IF;
  IF NOT public.duel_user_is_premium(d.creator_id) THEN
    RAISE EXCEPTION 'criador nao assinante para jogar duelo';
  END IF;
  IF d.opponent_id IS NULL THEN
    UPDATE public.duels SET opponent_id = auth.uid() WHERE id = p_duel_id;
    d.opponent_id := auth.uid();
  ELSIF d.opponent_id <> auth.uid() THEN
    RAISE EXCEPTION 'duelo ja tem oponente';
  END IF;
  IF d.accepted_at IS NULL THEN
    UPDATE public.duels
       SET accepted_at = now(), starts_at = now() + interval '5 seconds'
     WHERE id = p_duel_id
     RETURNING duels.accepted_at, duels.starts_at INTO d.accepted_at, d.starts_at;
  END IF;
  RETURN QUERY SELECT d.accepted_at, d.starts_at, now();
END $$;
GRANT EXECUTE ON FUNCTION public.accept_duel(UUID) TO authenticated;

-- Abrir o link NÃO transforma aluno gratuito em oponente: ele vê a
-- trava Premium e pode ir para a arquibancada. Premium continua
-- virando oponente ao abrir link com vaga livre, como antes.
CREATE OR REPLACE FUNCTION public.get_duel(p_duel_id UUID)
RETURNS TABLE(id UUID, creator_id UUID, creator_name TEXT, opponent_id UUID,
              opponent_name TEXT, subject TEXT, status TEXT, expires_at TIMESTAMPTZ,
              accepted_at TIMESTAMPTZ, starts_at TIMESTAMPTZ, server_now TIMESTAMPTZ,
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
    (SELECT t.id FROM public.quiz_attempts t WHERE t.duel_id=d.id AND t.user_id=auth.uid() ORDER BY t.started_at DESC LIMIT 1),
    (SELECT t.correct_count FROM public.quiz_attempts t WHERE t.duel_id=d.id AND t.user_id=auth.uid() AND t.finished_at IS NOT NULL ORDER BY t.finished_at DESC LIMIT 1),
    (SELECT t.duration_seconds FROM public.quiz_attempts t WHERE t.duel_id=d.id AND t.user_id=auth.uid() AND t.finished_at IS NOT NULL ORDER BY t.finished_at DESC LIMIT 1),
    (SELECT t.correct_count FROM public.quiz_attempts t WHERE t.duel_id=d.id AND t.user_id<>auth.uid() AND t.finished_at IS NOT NULL ORDER BY t.finished_at DESC LIMIT 1),
    (SELECT t.duration_seconds FROM public.quiz_attempts t WHERE t.duel_id=d.id AND t.user_id<>auth.uid() AND t.finished_at IS NOT NULL ORDER BY t.finished_at DESC LIMIT 1),
    EXISTS(SELECT 1 FROM public.quiz_attempts t WHERE t.duel_id=d.id AND t.user_id<>auth.uid() AND t.finished_at IS NOT NULL);
END $$;
GRANT EXECUTE ON FUNCTION public.get_duel(UUID) TO authenticated;

-- Questões sem gabarito só para jogador Premium do duelo. Espectador
-- usa spectate_duel (placar), nunca esta RPC.
CREATE OR REPLACE FUNCTION public.get_duel_questions(p_duel_id UUID)
RETURNS TABLE(id UUID, statement TEXT, options TEXT[], image_url TEXT)
LANGUAGE sql SECURITY DEFINER SET search_path = public AS $$
  SELECT q.id, q.statement, q.options, q.image_url
  FROM public.duels d JOIN public.questions q ON q.id = ANY(d.question_ids)
  WHERE d.id = p_duel_id
    AND auth.uid() IN (d.creator_id, d.opponent_id)
    AND public.duel_user_is_premium(auth.uid())
  ORDER BY array_position(d.question_ids, q.id)
$$;
GRANT EXECUTE ON FUNCTION public.get_duel_questions(UUID) TO authenticated;

-- Começar a tentativa: trava final dos dois lados Premium.
CREATE OR REPLACE FUNCTION public.start_duel_attempt(p_duel_id UUID)
RETURNS TABLE(attempt_id UUID, started_at TIMESTAMPTZ)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE d public.duels%ROWTYPE; v_id UUID; v_started TIMESTAMPTZ;
BEGIN
  SELECT * INTO d FROM public.duels WHERE id = p_duel_id;
  IF NOT FOUND OR auth.uid() NOT IN (d.creator_id, d.opponent_id) THEN
    RAISE EXCEPTION 'sem acesso ao duelo';
  END IF;
  IF NOT public.duel_user_is_premium(auth.uid())
     OR NOT public.duel_user_is_premium(d.creator_id)
     OR NOT public.duel_user_is_premium(d.opponent_id) THEN
    RAISE EXCEPTION 'premium necessario para jogar duelo';
  END IF;
  IF d.expires_at < now() THEN RAISE EXCEPTION 'duelo expirado'; END IF;
  IF d.starts_at IS NULL THEN RAISE EXCEPTION 'aguardando aceite do amigo'; END IF;
  IF now() < d.starts_at - interval '1 second' THEN
    RAISE EXCEPTION 'duelo ainda nao comecou';
  END IF;
  SELECT t.id, t.started_at INTO v_id, v_started
    FROM public.quiz_attempts t
   WHERE t.duel_id = p_duel_id AND t.user_id = auth.uid()
   ORDER BY t.started_at DESC LIMIT 1;
  IF v_id IS NOT NULL THEN
    RETURN QUERY SELECT v_id, v_started; RETURN;
  END IF;
  RETURN QUERY INSERT INTO public.quiz_attempts(user_id, duel_id, mode)
    VALUES (auth.uid(), p_duel_id, 'duel') RETURNING id, quiz_attempts.started_at;
END $$;
GRANT EXECUTE ON FUNCTION public.start_duel_attempt(UUID) TO authenticated;

NOTIFY pgrst, 'reload schema';
