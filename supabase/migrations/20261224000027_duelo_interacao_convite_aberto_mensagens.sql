-- Interação do duelo (homologação): convite aberto criado de dentro
-- do quiz (botão Desafiar) aparece na aba Desafios para alguém
-- aceitar, na mesma matéria; e, no fim do duelo, vencedor e
-- perdedor trocam mensagens no balão dos bonequinhos até um dos
-- dois encerrar a conversa. Sem IA.
-- Aplicar manualmente SÓ no Supabase de HOMOLOGAÇÃO
-- (ref gshegbecgsalstsebqjq), depois da migration 26.
-- Produção não.

-- Convite aberto é diferente do duelo por link: ele fica exposto
-- na aba Desafios (e no mascotinho) para qualquer aluno aceitar.
ALTER TABLE public.duels
  ADD COLUMN IF NOT EXISTS open_challenge BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS messages_closed_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS messages_closed_by UUID REFERENCES auth.users(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS idx_duels_open_challenge
  ON public.duels(created_at DESC)
  WHERE open_challenge AND opponent_id IS NULL AND accepted_at IS NULL;

-- Criar convite aberto: mesma regra do create_duel (Premium,
-- entrada de 20 moedas, sorteio só no aceite para considerar quem
-- entrar), só marca como aberto para aparecer em Desafios.
CREATE OR REPLACE FUNCTION public.create_open_duel_challenge(
  p_subject TEXT DEFAULT NULL, p_question_count INTEGER DEFAULT 10)
RETURNS UUID LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_id UUID;
BEGIN
  v_id := public.create_duel(p_subject, NULL, coalesce(p_question_count, 10));
  UPDATE public.duels SET open_challenge = TRUE,
         expires_at = now() + interval '24 hours' WHERE id = v_id;
  RETURN v_id;
END $$;
GRANT EXECUTE ON FUNCTION public.create_open_duel_challenge(TEXT, INTEGER) TO authenticated;

-- Convites abertos esperando alguém aceitar: só primeiro nome,
-- matéria, tamanho e quando foi criado. Sem e-mail, sem questão.
-- Convite aberto vale 24h; depois some da lista (entrada devolvida
-- pela regra de expiração existente quando o status virar expired).
CREATE OR REPLACE FUNCTION public.open_duel_challenges(p_limit INTEGER DEFAULT 10)
RETURNS TABLE(id UUID, subject TEXT, question_count INTEGER,
              creator_name TEXT, created_at TIMESTAMPTZ)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  -- Expira convite aberto velho: o gatilho de moedas devolve a entrada.
  UPDATE public.duels SET status = 'expired'
   WHERE open_challenge AND opponent_id IS NULL AND accepted_at IS NULL
     AND status = 'open' AND expires_at <= now();
  RETURN QUERY
  SELECT d.id, d.subject, coalesce(d.question_count, 10),
    (SELECT coalesce(name, 'Aluno') FROM public.profiles WHERE id = d.creator_id),
    d.created_at
  FROM public.duels d
  WHERE auth.uid() IS NOT NULL
    AND d.open_challenge
    AND d.opponent_id IS NULL
    AND d.accepted_at IS NULL
    AND d.status = 'open'
    AND d.creator_id <> auth.uid()
    AND d.created_at > now() - interval '24 hours'
    AND d.expires_at > now()
  ORDER BY d.created_at DESC
  LIMIT least(greatest(coalesce(p_limit, 10), 1), 30);
END $$;
GRANT EXECUTE ON FUNCTION public.open_duel_challenges(INTEGER) TO authenticated;

-- Mensagens dos bonequinhos no fim do duelo.
CREATE TABLE IF NOT EXISTS public.duel_messages (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  duel_id UUID NOT NULL REFERENCES public.duels(id) ON DELETE CASCADE,
  sender_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  body TEXT NOT NULL CHECK (char_length(btrim(body)) BETWEEN 1 AND 280),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_duel_messages_duel
  ON public.duel_messages(duel_id, created_at);
ALTER TABLE public.duel_messages ENABLE ROW LEVEL SECURITY;
-- Sem policy direta: acesso só pelas RPCs SECURITY DEFINER abaixo,
-- e só para os dois jogadores do duelo.

-- Os dois terminaram? (tentativa finalizada dos dois lados)
CREATE OR REPLACE FUNCTION public.duel_both_finished(p_duel_id UUID)
RETURNS BOOLEAN LANGUAGE sql SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.duels d
    WHERE d.id = p_duel_id
      AND d.opponent_id IS NOT NULL
      AND EXISTS (SELECT 1 FROM public.quiz_attempts a
                  WHERE a.duel_id = d.id AND a.user_id = d.creator_id
                    AND a.finished_at IS NOT NULL)
      AND EXISTS (SELECT 1 FROM public.quiz_attempts a
                  WHERE a.duel_id = d.id AND a.user_id = d.opponent_id
                    AND a.finished_at IS NOT NULL)
  )
$$;
REVOKE ALL ON FUNCTION public.duel_both_finished(UUID) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.duel_messages_list(p_duel_id UUID)
RETURNS TABLE(id UUID, sender_name TEXT, body TEXT, created_at TIMESTAMPTZ,
              is_mine BOOLEAN, closed_at TIMESTAMPTZ, closed_by_me BOOLEAN)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE d public.duels%ROWTYPE;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'login necessario'; END IF;
  SELECT * INTO d FROM public.duels WHERE duels.id = p_duel_id;
  IF NOT FOUND OR auth.uid() NOT IN (d.creator_id, d.opponent_id) THEN
    RAISE EXCEPTION 'duelo nao encontrado';
  END IF;
  RETURN QUERY
  SELECT m.id,
    (SELECT coalesce(name, 'Aluno') FROM public.profiles WHERE profiles.id = m.sender_id),
    m.body, m.created_at, m.sender_id = auth.uid(),
    d.messages_closed_at, d.messages_closed_by = auth.uid()
  FROM public.duel_messages m
  WHERE m.duel_id = p_duel_id
  ORDER BY m.created_at ASC
  LIMIT 200;
END $$;
GRANT EXECUTE ON FUNCTION public.duel_messages_list(UUID) TO authenticated;

-- Estado da conversa mesmo sem mensagem nenhuma (aberta/encerrada).
CREATE OR REPLACE FUNCTION public.duel_messages_state(p_duel_id UUID)
RETURNS TABLE(closed_at TIMESTAMPTZ, closed_by_me BOOLEAN, both_finished BOOLEAN)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE d public.duels%ROWTYPE;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'login necessario'; END IF;
  SELECT * INTO d FROM public.duels WHERE duels.id = p_duel_id;
  IF NOT FOUND OR auth.uid() NOT IN (d.creator_id, d.opponent_id) THEN
    RAISE EXCEPTION 'duelo nao encontrado';
  END IF;
  RETURN QUERY SELECT d.messages_closed_at,
    d.messages_closed_by = auth.uid(),
    public.duel_both_finished(p_duel_id);
END $$;
GRANT EXECUTE ON FUNCTION public.duel_messages_state(UUID) TO authenticated;

CREATE OR REPLACE FUNCTION public.send_duel_message(p_duel_id UUID, p_body TEXT)
RETURNS UUID LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE d public.duels%ROWTYPE; v_id UUID; v_body TEXT;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'login necessario'; END IF;
  v_body := btrim(coalesce(p_body, ''));
  IF char_length(v_body) < 1 OR char_length(v_body) > 280 THEN
    RAISE EXCEPTION 'mensagem precisa ter de 1 a 280 caracteres';
  END IF;
  SELECT * INTO d FROM public.duels WHERE duels.id = p_duel_id FOR UPDATE;
  IF NOT FOUND OR auth.uid() NOT IN (d.creator_id, d.opponent_id) THEN
    RAISE EXCEPTION 'duelo nao encontrado';
  END IF;
  IF NOT public.duel_both_finished(p_duel_id) THEN
    RAISE EXCEPTION 'conversa abre quando os dois terminarem o duelo';
  END IF;
  IF d.messages_closed_at IS NOT NULL THEN
    RAISE EXCEPTION 'conversa encerrada';
  END IF;
  -- Freio simples contra flood: no máximo 30 mensagens por jogador.
  IF (SELECT count(*) FROM public.duel_messages
      WHERE duel_id = p_duel_id AND sender_id = auth.uid()) >= 30 THEN
    RAISE EXCEPTION 'limite de mensagens desta conversa atingido';
  END IF;
  INSERT INTO public.duel_messages(duel_id, sender_id, body)
  VALUES (p_duel_id, auth.uid(), v_body)
  RETURNING duel_messages.id INTO v_id;
  RETURN v_id;
END $$;
GRANT EXECUTE ON FUNCTION public.send_duel_message(UUID, TEXT) TO authenticated;

-- Um dos dois encerra: ninguém manda mais, histórico continua visível.
CREATE OR REPLACE FUNCTION public.close_duel_messages(p_duel_id UUID)
RETURNS BOOLEAN LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE d public.duels%ROWTYPE;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'login necessario'; END IF;
  SELECT * INTO d FROM public.duels WHERE duels.id = p_duel_id FOR UPDATE;
  IF NOT FOUND OR auth.uid() NOT IN (d.creator_id, d.opponent_id) THEN
    RAISE EXCEPTION 'duelo nao encontrado';
  END IF;
  IF d.messages_closed_at IS NULL THEN
    UPDATE public.duels
       SET messages_closed_at = now(), messages_closed_by = auth.uid()
     WHERE duels.id = p_duel_id;
  END IF;
  RETURN TRUE;
END $$;
GRANT EXECUTE ON FUNCTION public.close_duel_messages(UUID) TO authenticated;

SELECT proname FROM pg_proc
WHERE pronamespace = 'public'::regnamespace
  AND proname IN ('create_open_duel_challenge', 'open_duel_challenges',
                  'duel_messages_list', 'duel_messages_state',
                  'send_duel_message', 'close_duel_messages')
ORDER BY proname;
