-- Aceite duelo: corrige duel_id ambíguo e status active.
ALTER TABLE public.duels DROP CONSTRAINT IF EXISTS duels_status_check;
ALTER TABLE public.duels ADD CONSTRAINT duels_status_check CHECK (status = ANY (ARRAY['open','active','finished','expired']));

CREATE OR REPLACE FUNCTION public.accept_duel(p_duel_id uuid, p_invite_token text DEFAULT NULL::text)
 RETURNS TABLE(duel_id uuid, starts_at timestamp with time zone)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
#variable_conflict use_column
DECLARE v_uid UUID := auth.uid(); d public.duels%ROWTYPE; v_starts TIMESTAMPTZ; v_entry INTEGER;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'login necessario'; END IF;
  PERFORM public.expire_old_duel_calls();
  SELECT * INTO d FROM public.duels WHERE id = p_duel_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'duelo nao encontrado'; END IF;
  IF d.status <> 'open' OR d.accepted_at IS NOT NULL THEN RAISE EXCEPTION 'duelo nao esta mais aberto'; END IF;
  IF d.expires_at IS NOT NULL AND d.expires_at <= now() THEN RAISE EXCEPTION 'duelo expirado'; END IF;
  IF d.creator_id = v_uid THEN RAISE EXCEPTION 'voce nao pode aceitar o proprio duelo'; END IF;
  IF d.opponent_id IS NOT NULL AND d.opponent_id <> v_uid THEN RAISE EXCEPTION 'convite para outro usuario'; END IF;
  IF d.opponent_id IS NULL AND NOT coalesce(d.open_challenge, FALSE) AND NOT coalesce(d.is_own_quiz, FALSE) THEN
    IF p_invite_token IS NULL OR d.invite_token IS NULL OR p_invite_token <> d.invite_token THEN RAISE EXCEPTION 'convite invalido'; END IF;
  END IF;
  IF NOT coalesce(d.is_own_quiz, FALSE) THEN
    IF NOT public.duel_user_is_premium(d.creator_id) OR NOT public.duel_user_is_premium(v_uid) THEN RAISE EXCEPTION 'duelo da comunidade e exclusivo Premium'; END IF;
  END IF;
  v_entry := CASE WHEN coalesce(d.is_own_quiz, FALSE) THEN 0 ELSE coalesce(d.coin_entry_amount, 0) END;
  IF v_entry > 0 THEN
    PERFORM public.coin_debit(v_uid, v_entry, 'entry', d.id, 'entry:' || d.id::text || ':' || v_uid::text, 'Entrada do duelo');
    INSERT INTO public.duel_coin_entries AS e (duel_id, user_id, amount, status) VALUES (d.id, v_uid, v_entry, 'held') ON CONFLICT (duel_id, user_id) DO NOTHING;
  END IF;
  v_starts := now() + interval '30 seconds';
  UPDATE public.duels SET opponent_id = v_uid, accepted_at = now(), starts_at = v_starts, status = 'active', open_challenge = FALSE WHERE id = d.id;
  RETURN QUERY SELECT d.id, v_starts;
END $function$;

GRANT EXECUTE ON FUNCTION public.accept_duel(UUID,TEXT) TO authenticated;
NOTIFY pgrst,'reload schema';
