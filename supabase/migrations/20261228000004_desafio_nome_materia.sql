-- Caixinha de desafio (todos online) e pagina Desafios mostram
-- de qual quiz/flashcards e o convite: nome e materia (course),
-- para a pessoa saber se consegue participar antes de aceitar.
-- Aplicar SO no Supabase de HOMOLOGACAO (gshegbecgsalstsebqjq).
-- Producao nao.

DROP FUNCTION IF EXISTS public.open_duel_challenges(INTEGER);
CREATE FUNCTION public.open_duel_challenges(p_limit INTEGER DEFAULT 10)
RETURNS TABLE(id UUID, subject TEXT, question_count INTEGER,
              creator_name TEXT, created_at TIMESTAMPTZ, is_mine BOOLEAN,
              expires_at TIMESTAMPTZ, is_own_quiz BOOLEAN,
              source_quiz_id UUID, source_quiz_title TEXT,
              source_quiz_subject TEXT)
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
               dd.created_at + interval '2 hours'),
         coalesce(dd.is_own_quiz, FALSE),
         dd.source_quiz_id,
         qq.title::TEXT,
         qq.course::TEXT
    FROM public.duels dd
    LEFT JOIN public.profiles pp ON pp.id = dd.creator_id
    LEFT JOIN public.quizzes qq ON qq.id = dd.source_quiz_id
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
