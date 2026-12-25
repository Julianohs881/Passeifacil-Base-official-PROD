-- Recusar desafio/revanche (homologação): marca status='expired'
-- (valor já permitido), sem apagar duelo nem histórico.
CREATE OR REPLACE FUNCTION public.decline_duel(p_duel_id UUID)
RETURNS BOOLEAN LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE d public.duels%ROWTYPE;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'login necessario'; END IF;
  SELECT * INTO d FROM public.duels WHERE id = p_duel_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'duelo nao encontrado'; END IF;
  IF d.opponent_id IS NULL OR d.opponent_id <> auth.uid() THEN
    RAISE EXCEPTION 'so o desafiado pode recusar';
  END IF;
  IF d.accepted_at IS NOT NULL THEN RAISE EXCEPTION 'duelo ja aceito'; END IF;
  UPDATE public.duels SET status = 'expired' WHERE id = p_duel_id;
  RETURN TRUE;
END $$;
GRANT EXECUTE ON FUNCTION public.decline_duel(UUID) TO authenticated;
