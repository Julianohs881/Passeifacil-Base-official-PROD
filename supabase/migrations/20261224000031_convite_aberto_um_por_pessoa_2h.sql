-- Convite aberto sem acumular (homologacao): um por pessoa,
-- vale 2 horas, expira sozinho e devolve as 20 moedas da entrada
-- (gatilho de moedas da migration 16, ao status virar 'expired').
-- Quem ja tem convite aberto nao lanca outro: cancela o atual
-- (botao Desafiar do quiz vira Cancelar convite) e ai envia de novo.
-- Limpeza dos acumulados: por criador fica so o mais recente
-- dentro das 2h; os outros expiram e devolvem a entrada.
-- Aplicar manualmente SO no Supabase de HOMOLOGACAO
-- (ref gshegbecgsalstsebqjq), depois da migration 30.
-- Producao nao.

-- 1) Limpeza: duplicados antigos e vencidos expiram (devolve 20).
WITH ranked AS (
  SELECT dd.id,
         row_number() OVER (
           PARTITION BY dd.creator_id
           ORDER BY dd.created_at DESC, dd.id DESC) AS rn
    FROM public.duels dd
   WHERE dd.open_challenge
     AND dd.status = 'open'
     AND dd.accepted_at IS NULL
)
UPDATE public.duels dd
   SET status = 'expired'
  FROM ranked r
 WHERE r.id = dd.id
   AND (r.rn > 1 OR dd.created_at <= now() - interval '2 hours');

-- O que sobrou passa a vencer 2h depois de criado (antes era 24h).
UPDATE public.duels dd
   SET expires_at = dd.created_at + interval '2 hours'
 WHERE dd.open_challenge
   AND dd.status = 'open'
   AND dd.accepted_at IS NULL;

-- 2) Trava no banco: no maximo um convite aberto aguardando
-- aceite por criador, mesmo com clique duplo ou duas abas.
CREATE UNIQUE INDEX IF NOT EXISTS duels_one_open_challenge_per_creator
  ON public.duels (creator_id)
  WHERE open_challenge AND status = 'open' AND accepted_at IS NULL;

-- 3) Expiracao geral passa a respeitar as 2h do convite aberto,
-- mesmo se expires_at antigo apontar para depois.
CREATE OR REPLACE FUNCTION public.expire_old_duel_calls()
RETURNS INTEGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE n INTEGER;
BEGIN
  UPDATE public.duels SET status = 'expired'
   WHERE status = 'open' AND accepted_at IS NULL
     AND ((open_challenge AND created_at <= now() - interval '2 hours')
          OR (opponent_id IS NOT NULL AND NOT coalesce(open_challenge, FALSE)
              AND created_at < now() - interval '24 hours')
          OR expires_at < now());
  GET DIAGNOSTICS n = ROW_COUNT;
  RETURN n;
END $$;
REVOKE ALL ON FUNCTION public.expire_old_duel_calls() FROM PUBLIC, anon, authenticated;

-- 4) Criar convite aberto: um por pessoa. O meu vencido expira
-- na hora (devolve 20) e libera; o meu ainda valendo bloqueia
-- com aviso para cancelar primeiro, sem cobrar nada.
CREATE OR REPLACE FUNCTION public.create_open_duel_challenge(
  p_subject TEXT DEFAULT NULL, p_question_count INTEGER DEFAULT 10)
RETURNS UUID LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_id UUID;
  v_subject TEXT := nullif(btrim(coalesce(p_subject, '')), '');
  v_key TEXT;
  v_clean TEXT;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'login necessario'; END IF;
  -- Serializa lancamentos do mesmo aluno (clique duplo, duas abas).
  PERFORM pg_advisory_xact_lock(hashtext('open-duel:' || v_uid::text));

  -- Meu convite vencido (2h) expira e devolve a entrada.
  UPDATE public.duels dd
     SET status = 'expired'
   WHERE dd.creator_id = v_uid
     AND dd.open_challenge
     AND dd.status = 'open'
     AND dd.accepted_at IS NULL
     AND dd.created_at <= now() - interval '2 hours';

  IF EXISTS (
    SELECT 1 FROM public.duels dd
     WHERE dd.creator_id = v_uid
       AND dd.open_challenge
       AND dd.status = 'open'
       AND dd.accepted_at IS NULL
  ) THEN
    RAISE EXCEPTION 'convite aberto ja existe: cancele o atual para enviar outro';
  END IF;

  -- Titulo de quiz-colecao nao e materia.
  v_subject := nullif(btrim(regexp_replace(coalesce(v_subject, ''),
    '^banco enviado pelos alunos\s*[·-]\s*', '', 'i')), '');
  IF v_subject IS NOT NULL THEN
    v_key := public.question_bank_normalize(v_subject);
    SELECT pool.subject INTO v_clean
    FROM (SELECT DISTINCT pool2.subject, pool2.subject_key
          FROM public.training_question_pool(v_uid) pool2) pool
    WHERE pool.subject_key = v_key
       OR (length(pool.subject_key) >= 4
           AND position(pool.subject_key in v_key) > 0)
    ORDER BY (pool.subject_key = v_key) DESC,
             length(pool.subject_key) DESC
    LIMIT 1;
    IF v_clean IS NOT NULL THEN v_subject := v_clean; END IF;
  END IF;
  v_id := public.create_duel(v_subject, NULL, coalesce(p_question_count, 10));
  UPDATE public.duels SET open_challenge = TRUE,
         expires_at = now() + interval '2 hours' WHERE id = v_id;
  RETURN v_id;
END $$;
GRANT EXECUTE ON FUNCTION public.create_open_duel_challenge(TEXT, INTEGER) TO authenticated;

-- 5) Lista de convites abertos: expira vencidos de 2h antes de
-- listar (devolve 20) e devolve expires_at para a tela.
DROP FUNCTION IF EXISTS public.open_duel_challenges(INTEGER);
CREATE FUNCTION public.open_duel_challenges(p_limit INTEGER DEFAULT 10)
RETURNS TABLE(id UUID, subject TEXT, question_count INTEGER,
              creator_name TEXT, created_at TIMESTAMPTZ, is_mine BOOLEAN,
              expires_at TIMESTAMPTZ)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
#variable_conflict use_column
DECLARE
  v_uid UUID := auth.uid();
  v_limit INTEGER := least(greatest(coalesce(p_limit, 10), 1), 30);
BEGIN
  IF v_uid IS NULL THEN RETURN; END IF;

  UPDATE public.duels dd
     SET status = 'expired'
   WHERE dd.open_challenge
     AND dd.accepted_at IS NULL
     AND dd.status = 'open'
     AND dd.created_at <= now() - interval '2 hours';

  RETURN QUERY
  SELECT dd.id,
         dd.subject::TEXT,
         coalesce(dd.question_count, 10)::INTEGER,
         coalesce(pp.name, 'Aluno')::TEXT,
         dd.created_at,
         (dd.creator_id = v_uid),
         least(coalesce(dd.expires_at, dd.created_at + interval '2 hours'),
               dd.created_at + interval '2 hours')
    FROM public.duels dd
    LEFT JOIN public.profiles pp ON pp.id = dd.creator_id
   WHERE dd.open_challenge
     AND dd.accepted_at IS NULL
     AND dd.status = 'open'
     AND (dd.opponent_id IS NULL OR dd.opponent_id = v_uid)
     AND dd.created_at > now() - interval '2 hours'
   ORDER BY (dd.creator_id = v_uid) DESC, dd.created_at DESC
   LIMIT v_limit;
END $$;
GRANT EXECUTE ON FUNCTION public.open_duel_challenges(INTEGER)
  TO authenticated, anon;

-- 6) Aceitar pelo link tambem respeita as 2h do convite aberto:
-- vencido expira (devolve 20 ao criador) e nao aceita.
-- Base: migration 29, so a condicao de expiracao muda.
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
     AND ((coalesce(d.open_challenge, FALSE)
           AND d.created_at <= now() - interval '2 hours')
          OR (d.opponent_id IS NOT NULL AND NOT coalesce(d.open_challenge, FALSE)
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

NOTIFY pgrst, 'reload schema';

SELECT proname FROM pg_proc
WHERE pronamespace = 'public'::regnamespace
  AND proname IN ('create_open_duel_challenge', 'open_duel_challenges',
                  'expire_old_duel_calls', 'accept_duel')
ORDER BY proname;

-- Conferencia: nenhum criador com mais de um convite aberto.
SELECT creator_id, count(*) AS convites_abertos
FROM public.duels
WHERE open_challenge AND status = 'open' AND accepted_at IS NULL
GROUP BY creator_id
HAVING count(*) > 1;
