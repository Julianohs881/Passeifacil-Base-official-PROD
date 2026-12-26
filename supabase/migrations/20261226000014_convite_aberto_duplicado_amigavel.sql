-- Convite aberto duplicado: mensagem amigável em vez do erro cru
-- do índice único duels_one_open_challenge_per_creator.
-- Base: migration 20261226000012 (create_duel entrada 20/pote 40).
-- Só homologação nesta publicação; produção não.
CREATE OR REPLACE FUNCTION public.create_duel(p_subject TEXT, p_question_count INTEGER DEFAULT 10, p_opponent_email TEXT DEFAULT NULL, p_open BOOLEAN DEFAULT FALSE, p_source_quiz_id UUID DEFAULT NULL)
RETURNS TABLE(duel_id UUID, invite_token TEXT)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
#variable_conflict use_column
DECLARE v_uid UUID := auth.uid(); v_opponent UUID; v_count INTEGER := coalesce(p_question_count,10); v_questions UUID[]; v_duel_id UUID; v_token TEXT; v_expires TIMESTAMPTZ; v_own BOOLEAN := FALSE; v_quiz public.quizzes%ROWTYPE; v_entry INTEGER := 20;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'login necessario'; END IF;
  IF v_count < 5 OR v_count > 50 THEN RAISE EXCEPTION 'quantidade de questoes invalida'; END IF;
  PERFORM public.expire_old_duel_calls();
  IF p_source_quiz_id IS NOT NULL THEN
    SELECT * INTO v_quiz FROM public.quizzes WHERE id = p_source_quiz_id;
    IF NOT FOUND THEN RAISE EXCEPTION 'quiz nao encontrado'; END IF;
    IF v_quiz.user_id IS NULL THEN RAISE EXCEPTION 'quiz_provas: duelo da comunidade Premium'; END IF;
    IF coalesce(v_quiz.visibility,'private') <> 'private' OR coalesce(v_quiz.from_student_submissions,FALSE) OR lower(coalesce(v_quiz.title,'')) LIKE 'banco enviado pelos alunos%' THEN RAISE EXCEPTION 'quiz_provas: duelo da comunidade Premium'; END IF;
    IF v_quiz.user_id <> v_uid THEN
      IF NOT EXISTS (SELECT 1 FROM public.duels prev WHERE prev.is_own_quiz AND prev.source_quiz_id = p_source_quiz_id AND prev.creator_id = v_quiz.user_id AND v_uid IN (prev.creator_id, prev.opponent_id)) THEN RAISE EXCEPTION 'duelo com quiz de outro usuario: convide pelo duelo original'; END IF;
    END IF;
    v_own := TRUE; v_entry := 0;
  END IF;
  IF NOT v_own AND NOT public.duel_user_is_premium(v_uid) THEN RAISE EXCEPTION 'duelo da comunidade e exclusivo Premium'; END IF;
  IF p_opponent_email IS NOT NULL AND length(trim(p_opponent_email)) > 0 THEN
    SELECT id INTO v_opponent FROM auth.users WHERE lower(email) = lower(trim(p_opponent_email));
    IF v_opponent IS NULL THEN RAISE EXCEPTION 'oponente nao encontrado'; END IF;
    IF v_opponent = v_uid THEN RAISE EXCEPTION 'voce nao pode duelar com voce mesmo'; END IF;
  END IF;
  IF NOT v_own AND v_opponent IS NOT NULL AND NOT public.duel_user_is_premium(v_opponent) THEN RAISE EXCEPTION 'oponente precisa ser Premium para duelo da comunidade'; END IF;
  IF coalesce(p_open, FALSE) AND v_opponent IS NULL AND NOT v_own THEN
    PERFORM pg_advisory_xact_lock(hashtext('open-duel:' || v_uid::text));
    IF EXISTS (
      SELECT 1 FROM public.duels dd
       WHERE dd.creator_id = v_uid
         AND dd.open_challenge
         AND dd.status = 'open'
         AND dd.accepted_at IS NULL
    ) THEN
      RAISE EXCEPTION 'convite aberto ja existe: cancele o atual para enviar outro';
    END IF;
  END IF;
  v_questions := public.pick_duel_questions(p_subject, v_uid, v_opponent, v_count, NULL);
  IF v_questions IS NULL OR coalesce(array_length(v_questions,1),0) < v_count THEN RAISE EXCEPTION 'questoes insuficientes para este assunto'; END IF;
  IF v_own THEN v_expires := now() + interval '30 days';
  ELSIF v_opponent IS NOT NULL OR p_open THEN v_expires := now() + interval '7 days';
  ELSE v_expires := now() + interval '48 hours'; END IF;
  v_token := CASE WHEN v_opponent IS NULL THEN encode(extensions.gen_random_bytes(18),'hex') END;
  BEGIN
    INSERT INTO public.duels AS d (creator_id, opponent_id, subject, question_count, question_ids, expires_at, invite_token, open_challenge, coin_entry_amount, source_quiz_id, is_own_quiz)
    VALUES (v_uid, v_opponent, nullif(trim(coalesce(p_subject,'')),''), v_count, v_questions, v_expires, v_token, CASE WHEN v_own THEN FALSE ELSE coalesce(p_open,FALSE) AND v_opponent IS NULL END, v_entry, p_source_quiz_id, v_own)
    RETURNING d.id INTO v_duel_id;
  EXCEPTION WHEN unique_violation THEN
    RAISE EXCEPTION 'convite aberto ja existe: cancele o atual para enviar outro';
  END;
  IF v_entry > 0 THEN
    PERFORM public.coin_debit(v_uid, v_entry, 'entry', v_duel_id, 'entry:' || v_duel_id::text || ':' || v_uid::text, 'Entrada do duelo');
    INSERT INTO public.duel_coin_entries AS e (duel_id, user_id, amount, status) VALUES (v_duel_id, v_uid, v_entry, 'held') ON CONFLICT (duel_id, user_id) DO NOTHING;
  END IF;
  RETURN QUERY SELECT v_duel_id, v_token;
END $$;
GRANT EXECUTE ON FUNCTION public.create_duel(TEXT,INTEGER,TEXT,BOOLEAN,UUID) TO authenticated;
NOTIFY pgrst, 'reload schema';


-- Mesma proteção na rota do botão Desafiar dentro do quiz:
-- pré-checagem já existia; corrida entre abas agora também
-- devolve a mensagem amigável, nunca o unique constraint cru.
CREATE OR REPLACE FUNCTION public.create_open_duel_challenge(
  p_subject TEXT DEFAULT NULL, p_question_count INTEGER DEFAULT 10,
  p_source_quiz_id UUID DEFAULT NULL)
RETURNS UUID LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_id UUID;
  v_subject TEXT := nullif(btrim(coalesce(p_subject, '')), '');
  v_key TEXT;
  v_clean TEXT;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'login necessario'; END IF;
  PERFORM pg_advisory_xact_lock(hashtext('open-duel:' || v_uid::text));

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

  v_subject := nullif(btrim(regexp_replace(coalesce(v_subject, ''),
    '^banco enviado pelos alunos\s*[·-]\s*', '', 'i')), '');
  IF p_source_quiz_id IS NULL AND v_subject IS NOT NULL THEN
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

  BEGIN
    v_id := public.create_duel(
      v_subject, NULL, coalesce(p_question_count, 10), p_source_quiz_id);
    UPDATE public.duels SET open_challenge = TRUE,
           expires_at = now() + interval '2 hours' WHERE id = v_id;
  EXCEPTION WHEN unique_violation THEN
    RAISE EXCEPTION 'convite aberto ja existe: cancele o atual para enviar outro';
  END;
  RETURN v_id;
END $$;
GRANT EXECUTE ON FUNCTION public.create_open_duel_challenge(TEXT, INTEGER, UUID)
  TO authenticated;
NOTIFY pgrst, 'reload schema';
