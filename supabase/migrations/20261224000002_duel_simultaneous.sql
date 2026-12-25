-- Duelo simultâneo (teste): aguardar aceite, início sincronizado,
-- resposta travada no servidor (efeito acerto/erro sem vazar gabarito).
-- Migration ADITIVA: 2 colunas novas em duels + RPCs novas/ajustadas.
-- Aplicar manualmente SÓ no Supabase de HOMOLOGAÇÃO (ref gshegbecgsalstsebqjq).
-- Não altera dados existentes: duelos antigos ficam com accepted_at/
-- starts_at nulos e o frontend trata como legado já jogado.

ALTER TABLE public.duels ADD COLUMN IF NOT EXISTS accepted_at TIMESTAMPTZ;
ALTER TABLE public.duels ADD COLUMN IF NOT EXISTS starts_at TIMESTAMPTZ;

-- Aceite do oponente: grava aceite e o instante de início (servidor),
-- 5 segundos depois, para os dois começarem juntos após a contagem.
-- Quem abre o link sem oponente definido vira o oponente e aceita.
CREATE OR REPLACE FUNCTION public.accept_duel(p_duel_id UUID)
RETURNS TABLE(accepted_at TIMESTAMPTZ, starts_at TIMESTAMPTZ, server_now TIMESTAMPTZ)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE d public.duels%ROWTYPE;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'login necessario'; END IF;
  SELECT * INTO d FROM public.duels WHERE id = p_duel_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'duelo nao encontrado'; END IF;
  IF d.expires_at < now() THEN RAISE EXCEPTION 'duelo expirado'; END IF;
  IF auth.uid() = d.creator_id THEN
    RAISE EXCEPTION 'criador aguarda o aceite do amigo';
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

-- get_duel ganha accepted_at/starts_at/server_now (relógio do servidor
-- para sincronizar a contagem nos dois aparelhos). DROP porque o
-- tipo de retorno muda.
DROP FUNCTION IF EXISTS public.get_duel(UUID);
CREATE FUNCTION public.get_duel(p_duel_id UUID)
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
  -- Quem abre o link vira o oponente (se não for o criador e vaga livre).
  -- Virar oponente NÃO é aceitar: o aceite é o botão accept_duel.
  IF auth.uid() IS NOT NULL AND auth.uid() <> d.creator_id AND d.opponent_id IS NULL THEN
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

-- Início da tentativa: só depois do aceite e do instante sincronizado
-- (1s de tolerância de relógio). Idempotente: recarregar a página
-- devolve a mesma tentativa em vez de criar outra.
CREATE OR REPLACE FUNCTION public.start_duel_attempt(p_duel_id UUID)
RETURNS TABLE(attempt_id UUID, started_at TIMESTAMPTZ)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE d public.duels%ROWTYPE; v_id UUID; v_started TIMESTAMPTZ;
BEGIN
  SELECT * INTO d FROM public.duels WHERE id = p_duel_id;
  IF NOT FOUND OR auth.uid() NOT IN (d.creator_id, d.opponent_id) THEN
    RAISE EXCEPTION 'sem acesso ao duelo';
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

-- Resposta questão a questão, travada no servidor: grava a primeira
-- resposta (timeout = -1, conta erro) e devolve só acerto/erro daquela
-- questão, para o efeito visual/combo sem expor o gabarito. Tentar de
-- novo com outra alternativa devolve o resultado da resposta gravada.
CREATE OR REPLACE FUNCTION public.answer_duel_question(
  p_attempt_id UUID, p_question_id UUID, p_selected_option INTEGER)
RETURNS TABLE(is_correct BOOLEAN, answered_count INTEGER)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE a public.quiz_attempts%ROWTYPE; v_correct BOOLEAN;
BEGIN
  SELECT * INTO a FROM public.quiz_attempts
   WHERE id = p_attempt_id AND user_id = auth.uid() AND mode = 'duel';
  IF NOT FOUND THEN RAISE EXCEPTION 'tentativa nao encontrada'; END IF;
  IF a.finished_at IS NOT NULL THEN RAISE EXCEPTION 'tentativa ja finalizada'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.duels d
                  WHERE d.id = a.duel_id AND p_question_id = ANY(d.question_ids)) THEN
    RAISE EXCEPTION 'questao fora do duelo';
  END IF;
  INSERT INTO public.quiz_attempt_answers(attempt_id, question_id, selected_option, is_correct)
  SELECT p_attempt_id, q.id, p_selected_option, p_selected_option = q.correct_index
    FROM public.questions q WHERE q.id = p_question_id
  ON CONFLICT (attempt_id, question_id) DO NOTHING;
  SELECT aa.is_correct INTO v_correct FROM public.quiz_attempt_answers aa
   WHERE aa.attempt_id = p_attempt_id AND aa.question_id = p_question_id;
  RETURN QUERY SELECT v_correct,
    (SELECT count(*)::INTEGER FROM public.quiz_attempt_answers
      WHERE attempt_id = p_attempt_id);
END $$;

-- my_duels ganha accepted_at/starts_at para a lista mostrar
-- "aguardando aceite" / "começando".
DROP FUNCTION IF EXISTS public.my_duels();
CREATE FUNCTION public.my_duels()
RETURNS TABLE(id UUID, subject TEXT, status TEXT, created_at TIMESTAMPTZ,
              creator_name TEXT, opponent_name TEXT, i_am_creator BOOLEAN,
              accepted_at TIMESTAMPTZ, starts_at TIMESTAMPTZ)
LANGUAGE sql SECURITY DEFINER SET search_path = public AS $$
  SELECT d.id, d.subject, d.status, d.created_at,
    (SELECT coalesce(name,'Aluno') FROM public.profiles WHERE id=d.creator_id),
    (SELECT coalesce(name,'Aluno') FROM public.profiles WHERE id=d.opponent_id),
    d.creator_id = auth.uid(), d.accepted_at, d.starts_at
  FROM public.duels d
  WHERE auth.uid() IN (d.creator_id, d.opponent_id)
  ORDER BY d.created_at DESC LIMIT 20
$$;

GRANT EXECUTE ON FUNCTION public.accept_duel(UUID),
  public.get_duel(UUID), public.start_duel_attempt(UUID),
  public.answer_duel_question(UUID, UUID, INTEGER), public.my_duels()
  TO authenticated;
