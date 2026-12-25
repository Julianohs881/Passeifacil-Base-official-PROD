-- Convites abertos: erro ao carregar no painel de Desafios e
-- mascotinho do recebedor nao aparecia no quiz (homologacao).
-- Correcao defensiva das RPCs que alimentam painel + mascotinho:
-- 1) open_duel_challenges nao levanta 'login necessario' quando a
--    tela chama antes da sessao restaurar: devolve vazio e o
--    polling seguinte (ja logado) traz os convites. Era esse erro
--    que o painel mostrava como "nao deu para carregar".
-- 2) Todas as colunas qualificadas com alias e
--    #variable_conflict use_column: nome de coluna de saida
--    (id, subject, question_count, created_at...) nunca briga
--    com coluna de tabela dentro da consulta.
-- 3) my_duels (chamada direta no mascotinho) e get_duel (link do
--    duelo) ganham o mesmo tratamento, sem mudar formato.
-- 4) Convite aberto reservado so por abrir o link volta a ficar
--    com vaga livre (reparo idempotente da migration 29).
-- Aplicar manualmente SO no Supabase de HOMOLOGACAO
-- (ref gshegbecgsalstsebqjq), depois da migration 29.
-- Producao nao.

UPDATE public.duels dd
   SET opponent_id = NULL
 WHERE dd.open_challenge
   AND dd.status = 'open'
   AND dd.accepted_at IS NULL
   AND dd.opponent_id IS NOT NULL
   AND dd.opponent_id <> dd.creator_id
   AND NOT EXISTS (
     SELECT 1 FROM public.quiz_attempts qa
      WHERE qa.duel_id = dd.id AND qa.user_id = dd.opponent_id)
   AND NOT EXISTS (
     SELECT 1 FROM public.duel_coin_entries ce
      WHERE ce.duel_id = dd.id AND ce.user_id = dd.opponent_id);

-- Convites abertos da comunidade: criador ve o proprio (is_mine),
-- recebedor ve para aceitar no painel e no mascotinho do quiz.
DROP FUNCTION IF EXISTS public.open_duel_challenges(INTEGER);
CREATE FUNCTION public.open_duel_challenges(p_limit INTEGER DEFAULT 10)
RETURNS TABLE(id UUID, subject TEXT, question_count INTEGER,
              creator_name TEXT, created_at TIMESTAMPTZ, is_mine BOOLEAN)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
#variable_conflict use_column
DECLARE
  v_uid UUID := auth.uid();
  v_limit INTEGER := least(greatest(coalesce(p_limit, 10), 1), 30);
BEGIN
  -- Sem sessao ainda (tela abriu antes de restaurar o login):
  -- lista vazia, sem erro no painel. O polling repete logado.
  IF v_uid IS NULL THEN RETURN; END IF;

  UPDATE public.duels dd
     SET status = 'expired'
   WHERE dd.open_challenge
     AND dd.accepted_at IS NULL
     AND dd.status = 'open'
     AND coalesce(dd.expires_at, dd.created_at + interval '24 hours') <= now();

  RETURN QUERY
  SELECT dd.id,
         dd.subject::TEXT,
         coalesce(dd.question_count, 10)::INTEGER,
         coalesce(pp.name, 'Aluno')::TEXT,
         dd.created_at,
         (dd.creator_id = v_uid)
    FROM public.duels dd
    LEFT JOIN public.profiles pp ON pp.id = dd.creator_id
   WHERE dd.open_challenge
     AND dd.accepted_at IS NULL
     AND dd.status = 'open'
     AND (dd.opponent_id IS NULL OR dd.opponent_id = v_uid)
     AND dd.created_at > now() - interval '24 hours'
     AND coalesce(dd.expires_at, dd.created_at + interval '24 hours') > now()
   ORDER BY (dd.creator_id = v_uid) DESC, dd.created_at DESC
   LIMIT v_limit;
END $$;
GRANT EXECUTE ON FUNCTION public.open_duel_challenges(INTEGER)
  TO authenticated, anon;

-- Chamadas diretas do mascotinho: mesmo formato da migration 12,
-- colunas qualificadas e sem erro quando ainda nao ha sessao.
DROP FUNCTION IF EXISTS public.my_duels();
CREATE FUNCTION public.my_duels()
RETURNS TABLE(id UUID, subject TEXT, status TEXT, created_at TIMESTAMPTZ,
              creator_name TEXT, opponent_name TEXT, i_am_creator BOOLEAN,
              accepted_at TIMESTAMPTZ, starts_at TIMESTAMPTZ,
              expires_at TIMESTAMPTZ, question_count INTEGER)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
#variable_conflict use_column
DECLARE
  v_uid UUID := auth.uid();
BEGIN
  IF v_uid IS NULL THEN RETURN; END IF;
  PERFORM public.expire_old_duel_calls();
  RETURN QUERY
  SELECT dd.id,
         dd.subject::TEXT,
         dd.status::TEXT,
         dd.created_at,
         coalesce(pc.name, 'Aluno')::TEXT,
         coalesce(po.name, 'Aluno')::TEXT,
         (dd.creator_id = v_uid),
         dd.accepted_at,
         dd.starts_at,
         dd.expires_at,
         coalesce(dd.question_count, 10)::INTEGER
    FROM public.duels dd
    LEFT JOIN public.profiles pc ON pc.id = dd.creator_id
    LEFT JOIN public.profiles po ON po.id = dd.opponent_id
   WHERE v_uid IN (dd.creator_id, dd.opponent_id)
   ORDER BY dd.created_at DESC
   LIMIT 20;
END $$;
GRANT EXECUTE ON FUNCTION public.my_duels() TO authenticated, anon;

-- Link do duelo: ler nunca reserva oponente (migration 29),
-- colunas qualificadas para o painel do link nao travar.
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

NOTIFY pgrst, 'reload schema';

SELECT proname FROM pg_proc
WHERE pronamespace = 'public'::regnamespace
  AND proname IN ('open_duel_challenges', 'my_duels', 'get_duel')
ORDER BY proname;
