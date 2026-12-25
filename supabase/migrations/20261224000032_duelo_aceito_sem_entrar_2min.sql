-- Duelo aceito sem entrar expira em 2 minutos (homologacao).
-- Alguem aceitou e um dos dois nao entrou de verdade (sem
-- tentativa do duelo) em 2 minutos: status vira 'expired', o
-- gatilho de moedas da migration 16 devolve a entrada dos dois
-- (e palpite aberto) e o mascotinho some, liberando o proximo
-- convite da fila. Os dois entraram: nao expira por esta regra,
-- mesmo se a partida passar de 2 minutos.
-- Aplicar manualmente SO no Supabase de HOMOLOGACAO
-- (ref gshegbecgsalstsebqjq), depois da migration 31.
-- Producao nao.

-- 1) Expiracao geral ganha a regra do aceito sem entrar.
--    my_duels (mascotinho) ja chama esta funcao a cada polling,
--    entao o convite aceito velho some sozinho da tela.
CREATE OR REPLACE FUNCTION public.expire_old_duel_calls()
RETURNS INTEGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE n INTEGER; m INTEGER;
BEGIN
  -- Sem aceite: convite aberto 2h, direta 24h, link no expires_at.
  UPDATE public.duels SET status = 'expired'
   WHERE status = 'open' AND accepted_at IS NULL
     AND ((open_challenge AND created_at <= now() - interval '2 hours')
          OR (opponent_id IS NOT NULL AND NOT coalesce(open_challenge, FALSE)
              AND created_at < now() - interval '24 hours')
          OR expires_at < now());
  GET DIAGNOSTICS n = ROW_COUNT;

  -- Aceito sem entrar: 2 minutos depois do aceite, se um dos
  -- dois nao tem tentativa neste duelo, expira e devolve as
  -- moedas dos dois (gatilho duel_coins_duel_expire_trigger).
  UPDATE public.duels dd SET status = 'expired'
   WHERE dd.status = 'open'
     AND dd.accepted_at IS NOT NULL
     AND dd.accepted_at <= now() - interval '2 minutes'
     AND dd.opponent_id IS NOT NULL
     AND NOT (
       EXISTS (SELECT 1 FROM public.quiz_attempts qa
                WHERE qa.duel_id = dd.id
                  AND qa.user_id = dd.creator_id
                  AND qa.mode = 'duel')
       AND EXISTS (SELECT 1 FROM public.quiz_attempts qa
                WHERE qa.duel_id = dd.id
                  AND qa.user_id = dd.opponent_id
                  AND qa.mode = 'duel')
     );
  GET DIAGNOSTICS m = ROW_COUNT;
  RETURN n + m;
END $$;
REVOKE ALL ON FUNCTION public.expire_old_duel_calls() FROM PUBLIC, anon, authenticated;

-- 2) Limpa agora os aceitos velhos que estavam pendurados
--    chamando no mascotinho (devolve a entrada dos dois).
SELECT public.expire_old_duel_calls() AS duelos_expirados_agora;

-- 3) Abrir o link do duelo tambem expira antes de devolver:
--    quem chega depois dos 2 minutos ve 'expired', nao entra
--    num duelo morto. Mesmo formato da migration 30.
DROP FUNCTION IF EXISTS public.get_duel(UUID);
CREATE FUNCTION public.get_duel(p_duel_id UUID)
RETURNS TABLE(id UUID, creator_id UUID, creator_name TEXT, opponent_id UUID,
              opponent_name TEXT, subject TEXT, status TEXT,
              expires_at TIMESTAMPTZ, accepted_at TIMESTAMPTZ,
              starts_at TIMESTAMPTZ, server_now TIMESTAMPTZ,
              question_count INTEGER, open_challenge BOOLEAN,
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

-- 4) Entrar tarde nao revive duelo expirado: expira antes e
--    barra. Base: migration 10 (gate Premium dos dois lados).
CREATE OR REPLACE FUNCTION public.start_duel_attempt(p_duel_id UUID)
RETURNS TABLE(attempt_id UUID, started_at TIMESTAMPTZ)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE d public.duels%ROWTYPE; v_id UUID; v_started TIMESTAMPTZ;
BEGIN
  PERFORM public.expire_old_duel_calls();
  SELECT * INTO d FROM public.duels WHERE id = p_duel_id;
  IF NOT FOUND OR auth.uid() NOT IN (d.creator_id, d.opponent_id) THEN
    RAISE EXCEPTION 'sem acesso ao duelo';
  END IF;
  IF d.status = 'expired' THEN
    RAISE EXCEPTION 'duelo expirado: passou de 2 minutos sem os dois entrarem, entrada devolvida';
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

-- 5) Responder depois que expirou tambem nao vale: quem entrou
--    sozinho para de responder quando o outro nao aparece em
--    2 minutos. Base: migration 05 (correct_index apos travar).
DROP FUNCTION IF EXISTS public.answer_duel_question(UUID, UUID, INTEGER);
CREATE FUNCTION public.answer_duel_question(
  p_attempt_id UUID, p_question_id UUID, p_selected_option INTEGER)
RETURNS TABLE(is_correct BOOLEAN, answered_count INTEGER, correct_index INTEGER)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE a public.quiz_attempts%ROWTYPE; v_correct BOOLEAN; v_index INTEGER;
BEGIN
  SELECT * INTO a FROM public.quiz_attempts
   WHERE id = p_attempt_id AND user_id = auth.uid() AND mode = 'duel';
  IF NOT FOUND THEN RAISE EXCEPTION 'tentativa nao encontrada'; END IF;
  IF a.finished_at IS NOT NULL THEN RAISE EXCEPTION 'tentativa ja finalizada'; END IF;
  PERFORM public.expire_old_duel_calls();
  IF EXISTS (SELECT 1 FROM public.duels d
              WHERE d.id = a.duel_id AND d.status = 'expired') THEN
    RAISE EXCEPTION 'duelo expirado: passou de 2 minutos sem os dois entrarem, entrada devolvida';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.duels d
                  WHERE d.id = a.duel_id AND p_question_id = ANY(d.question_ids)) THEN
    RAISE EXCEPTION 'questao fora do duelo';
  END IF;
  INSERT INTO public.quiz_attempt_answers(attempt_id, question_id, selected_option, is_correct)
  SELECT p_attempt_id, q.id, p_selected_option, p_selected_option = q.correct_index
    FROM public.questions q WHERE q.id = p_question_id
  ON CONFLICT (attempt_id, question_id) DO NOTHING;
  SELECT aa.is_correct, q.correct_index INTO v_correct, v_index
    FROM public.quiz_attempt_answers aa
    JOIN public.questions q ON q.id = aa.question_id
   WHERE aa.attempt_id = p_attempt_id AND aa.question_id = p_question_id;
  RETURN QUERY SELECT v_correct,
    (SELECT count(*)::INTEGER FROM public.quiz_attempt_answers
      WHERE attempt_id = p_attempt_id),
    v_index;
END $$;
GRANT EXECUTE ON FUNCTION public.answer_duel_question(UUID, UUID, INTEGER) TO authenticated;

NOTIFY pgrst, 'reload schema';

SELECT proname FROM pg_proc
WHERE pronamespace = 'public'::regnamespace
  AND proname IN ('expire_old_duel_calls', 'get_duel',
                  'start_duel_attempt', 'answer_duel_question')
ORDER BY proname;

-- Conferencia: nenhum duelo aceito ha mais de 2 minutos com
-- um dos dois sem entrar continua aberto.
SELECT count(*) AS aceitos_sem_entrar_abertos
FROM public.duels dd
WHERE dd.status = 'open'
  AND dd.accepted_at IS NOT NULL
  AND dd.accepted_at <= now() - interval '2 minutes'
  AND dd.opponent_id IS NOT NULL
  AND NOT (
    EXISTS (SELECT 1 FROM public.quiz_attempts qa
             WHERE qa.duel_id = dd.id AND qa.user_id = dd.creator_id
               AND qa.mode = 'duel')
    AND EXISTS (SELECT 1 FROM public.quiz_attempts qa
             WHERE qa.duel_id = dd.id AND qa.user_id = dd.opponent_id
               AND qa.mode = 'duel')
  );
