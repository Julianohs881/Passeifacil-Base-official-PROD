-- Limite de IA no servidor (homologação): 50 questões por mês civil
-- (America/Sao_Paulo) para assinante, admin ilimitado, Premium
-- obrigatório. A Edge Function generate-question (gpt-5-mini no
-- Criar com IA e no Mandar questão) reserva a cota antes de gastar
-- token e acerta pelo número realmente gerado. Chamar a função
-- direto não fura mais o limite nem o Premium.
-- Aplicar SÓ na homologação (ref gshegbecgsalstsebqjq), depois da 20.

ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS ai_questions_created INTEGER NOT NULL DEFAULT 0
    CHECK (ai_questions_created >= 0),
  ADD COLUMN IF NOT EXISTS ai_questions_month TEXT;

CREATE TABLE IF NOT EXISTS public.ai_quota_reservations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  month_key TEXT NOT NULL,
  reserved_count INTEGER NOT NULL CHECK (reserved_count BETWEEN 1 AND 30),
  settled_count INTEGER CHECK (settled_count BETWEEN 0 AND 30),
  status TEXT NOT NULL DEFAULT 'reserved' CHECK (status IN ('reserved','settled')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  settled_at TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS idx_ai_quota_reservations_user
  ON public.ai_quota_reservations(user_id, created_at DESC);
ALTER TABLE public.ai_quota_reservations ENABLE ROW LEVEL SECURITY;
-- Sem policy direta: só as RPCs SECURITY DEFINER abaixo.

-- Contador só anda pelas RPCs: aluno não zera nem abaixa o próprio
-- uso atualizando profiles direto pela API.
CREATE OR REPLACE FUNCTION public.guard_ai_quota_counter()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF (NEW.ai_questions_created IS DISTINCT FROM OLD.ai_questions_created
      OR NEW.ai_questions_month IS DISTINCT FROM OLD.ai_questions_month)
     AND auth.uid() IS NOT NULL
     AND coalesce(current_setting('app.ai_quota_update', true), '') <> '1' THEN
    RAISE EXCEPTION 'contador de IA so muda pelo servidor';
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS trg_guard_ai_quota_counter ON public.profiles;
CREATE TRIGGER trg_guard_ai_quota_counter
  BEFORE UPDATE OF ai_questions_created, ai_questions_month ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.guard_ai_quota_counter();

CREATE OR REPLACE FUNCTION public.reserve_ai_question_quota(p_count INTEGER)
RETURNS TABLE(reservation_id UUID, is_admin BOOLEAN, used INTEGER,
              remaining INTEGER, "limit" INTEGER)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_month TEXT := to_char(now() AT TIME ZONE 'America/Sao_Paulo', 'YYYY-MM');
  v_used INTEGER;
  v_id UUID;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'login necessario'; END IF;
  IF p_count IS NULL OR p_count < 1 OR p_count > 30 THEN
    RAISE EXCEPTION 'quantidade de IA invalida';
  END IF;
  IF public.is_app_admin() THEN
    RETURN QUERY SELECT NULL::UUID, true, 0, 50, 50;
    RETURN;
  END IF;
  IF NOT public.duel_user_is_premium(auth.uid()) THEN
    RAISE EXCEPTION 'premium necessario para usar IA';
  END IF;
  SELECT CASE WHEN p.ai_questions_month = v_month
              THEN coalesce(p.ai_questions_created, 0) ELSE 0 END
    INTO v_used
  FROM public.profiles p WHERE p.id = auth.uid() FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'perfil nao encontrado'; END IF;
  IF v_used + p_count > 50 THEN
    RAISE EXCEPTION 'limite_ia_50_mes: usadas % de 50 neste mes', v_used;
  END IF;
  PERFORM set_config('app.ai_quota_update', '1', true);
  UPDATE public.profiles
     SET ai_questions_created = v_used + p_count,
         ai_questions_month = v_month
   WHERE id = auth.uid();
  INSERT INTO public.ai_quota_reservations(user_id, month_key, reserved_count)
  VALUES (auth.uid(), v_month, p_count) RETURNING id INTO v_id;
  RETURN QUERY SELECT v_id, false, v_used + p_count,
                      50 - (v_used + p_count), 50;
END $$;
REVOKE ALL ON FUNCTION public.reserve_ai_question_quota(INTEGER) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.reserve_ai_question_quota(INTEGER) TO authenticated;

-- Acerto: devolve o que não foi gerado (erro da IA, PDF com menos
-- questões prontas). Idempotente e só do dono da reserva; nunca
-- devolve mais do que foi reservado.
CREATE OR REPLACE FUNCTION public.settle_ai_question_quota(
  p_reservation_id UUID, p_actual_count INTEGER)
RETURNS TABLE(used INTEGER, remaining INTEGER, "limit" INTEGER)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  r public.ai_quota_reservations%ROWTYPE;
  v_month TEXT := to_char(now() AT TIME ZONE 'America/Sao_Paulo', 'YYYY-MM');
  v_actual INTEGER;
  v_used INTEGER;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'login necessario'; END IF;
  SELECT * INTO r FROM public.ai_quota_reservations
   WHERE id = p_reservation_id AND user_id = auth.uid() FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'reserva de IA nao encontrada'; END IF;
  IF r.status = 'reserved' THEN
    v_actual := least(greatest(coalesce(p_actual_count, 0), 0), r.reserved_count);
    PERFORM set_config('app.ai_quota_update', '1', true);
    UPDATE public.profiles
       SET ai_questions_created = greatest(
             coalesce(ai_questions_created, 0) - (r.reserved_count - v_actual), 0)
     WHERE id = auth.uid() AND ai_questions_month = r.month_key;
    UPDATE public.ai_quota_reservations
       SET status = 'settled', settled_count = v_actual, settled_at = now()
     WHERE id = r.id;
  END IF;
  SELECT CASE WHEN p.ai_questions_month = v_month
              THEN coalesce(p.ai_questions_created, 0) ELSE 0 END
    INTO v_used
  FROM public.profiles p WHERE p.id = auth.uid();
  v_used := coalesce(v_used, 0);
  RETURN QUERY SELECT v_used, greatest(50 - v_used, 0), 50;
END $$;
REVOKE ALL ON FUNCTION public.settle_ai_question_quota(UUID, INTEGER) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.settle_ai_question_quota(UUID, INTEGER) TO authenticated;
