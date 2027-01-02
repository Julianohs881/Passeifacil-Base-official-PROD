-- Duda, IA de dúvida só da questão (homologação, pedido do Juliano
-- em 29/12/2026). A Edge Function question-doubt usa a mesma
-- OPENAI_API_KEY e o mesmo modelo do Criar com IA. Aqui ficam só
-- o teto escondido por aluno e o cache da explicação padrão por
-- questão e alternativa marcada, para questão repetida não gastar
-- token de novo. Aplicar SÓ na homologação
-- (ref gshegbecgsalstsebqjq), depois das migrations de KPIs/CRM.
--
-- Teto mensal escondido, sem mostrar quantidade na tela: grátis
-- 30 dúvidas por mês, Premium 150, admin ilimitado. Dúvida vinda
-- do cache não conta no teto.

CREATE TABLE IF NOT EXISTS public.question_doubt_usage (
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  month_key TEXT NOT NULL,
  used INTEGER NOT NULL DEFAULT 0 CHECK (used >= 0),
  PRIMARY KEY (user_id, month_key)
);
ALTER TABLE public.question_doubt_usage ENABLE ROW LEVEL SECURITY;
-- Sem policy direta: só a RPC SECURITY DEFINER abaixo.

CREATE TABLE IF NOT EXISTS public.question_doubt_cache (
  question_id UUID NOT NULL,
  selected_index INTEGER NOT NULL CHECK (selected_index >= 0),
  explanation TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (question_id, selected_index)
);
ALTER TABLE public.question_doubt_cache ENABLE ROW LEVEL SECURITY;
-- Sem policy direta: a Edge Function lê e grava com service role.

CREATE OR REPLACE FUNCTION public.reserve_question_doubt()
RETURNS TABLE(allowed BOOLEAN, is_admin BOOLEAN)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_month TEXT := to_char(now() AT TIME ZONE 'America/Sao_Paulo', 'YYYY-MM');
  v_limit INTEGER;
  v_used INTEGER;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'login necessario'; END IF;
  IF public.is_app_admin() THEN
    RETURN QUERY SELECT true, true;
    RETURN;
  END IF;
  v_limit := CASE WHEN public.duel_user_is_premium(auth.uid())
                  THEN 150 ELSE 30 END;
  INSERT INTO public.question_doubt_usage(user_id, month_key, used)
  VALUES (auth.uid(), v_month, 0)
  ON CONFLICT (user_id, month_key) DO NOTHING;
  SELECT used INTO v_used
  FROM public.question_doubt_usage
  WHERE user_id = auth.uid() AND month_key = v_month
  FOR UPDATE;
  IF v_used >= v_limit THEN
    RETURN QUERY SELECT false, false;
    RETURN;
  END IF;
  UPDATE public.question_doubt_usage
     SET used = used + 1
   WHERE user_id = auth.uid() AND month_key = v_month;
  RETURN QUERY SELECT true, false;
END $$;
REVOKE ALL ON FUNCTION public.reserve_question_doubt() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.reserve_question_doubt() TO authenticated;
