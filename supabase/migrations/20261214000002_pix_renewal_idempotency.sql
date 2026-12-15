-- Renovação antecipada por Pix (e demais pagamentos do Mercado Pago).
--
-- Problema corrigido: quando o aluno pagava de novo com a assinatura ainda
-- ativa, o webhook via o acesso ativo e ignorava o pagamento, sem estender
-- a validade. Agora cada pagamento aprovado estende 30 dias a partir do
-- maior entre agora e a data de fim atual: quem renova faltando 10 dias
-- ganha 30 sobre o fim atual e não perde os 10.
--
-- Idempotência: cada pagamento processado fica registrado pelo identificador
-- único do Mercado Pago. Aviso repetido do mesmo pagamento não estende de
-- novo. O registro e a extensão acontecem juntos, na mesma função e na
-- mesma transação, com a linha do perfil travada, para dois avisos ao mesmo
-- tempo não duplicarem.
--
-- Segurança: a tabela não tem leitura nem escrita direta do aluno. Só a
-- função abaixo escreve nela, e só a service_role (o webhook) pode chamá-la.

CREATE TABLE IF NOT EXISTS public.mercadopago_processed_payments (
  payment_id TEXT PRIMARY KEY,
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  amount NUMERIC(12, 2),
  payment_method_id TEXT,
  date_approved TIMESTAMP WITH TIME ZONE,
  previous_end_date TIMESTAMP WITH TIME ZONE,
  new_end_date TIMESTAMP WITH TIME ZONE,
  processed_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_mercadopago_processed_payments_user
  ON public.mercadopago_processed_payments(user_id, processed_at DESC);

ALTER TABLE public.mercadopago_processed_payments ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.mercadopago_processed_payments FROM PUBLIC, anon, authenticated;

-- Aplica um pagamento aprovado do Mercado Pago: registra o pagamento e
-- estende a assinatura de forma atômica. Retorna duplicate = true quando o
-- mesmo payment_id já tinha sido processado, sem mexer na validade.
CREATE OR REPLACE FUNCTION public.apply_mercadopago_payment(
  p_payment_id TEXT,
  p_user_id UUID,
  p_amount NUMERIC DEFAULT NULL,
  p_payment_method_id TEXT DEFAULT NULL,
  p_date_approved TIMESTAMP WITH TIME ZONE DEFAULT NULL,
  p_days INTEGER DEFAULT 30
) RETURNS TABLE (
  processed BOOLEAN,
  duplicate BOOLEAN,
  previous_end_date TIMESTAMP WITH TIME ZONE,
  new_end_date TIMESTAMP WITH TIME ZONE
) AS $$
DECLARE
  v_plan TEXT;
  v_manual_access BOOLEAN;
  v_current_end TIMESTAMP WITH TIME ZONE;
  v_new_end TIMESTAMP WITH TIME ZONE;
  v_inserted TEXT;
BEGIN
  IF p_payment_id IS NULL OR btrim(p_payment_id) = '' THEN
    RAISE EXCEPTION 'payment_id obrigatorio';
  END IF;
  IF p_days IS NULL OR p_days < 1 OR p_days > 366 THEN
    RAISE EXCEPTION 'dias invalidos: %', p_days;
  END IF;

  -- Trava a linha do perfil: dois avisos simultâneos do mesmo aluno são
  -- processados um depois do outro, nunca ao mesmo tempo.
  SELECT plan, manual_access, subscription_end_date
    INTO v_plan, v_manual_access, v_current_end
    FROM public.profiles
   WHERE id = p_user_id
     FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'perfil nao encontrado: %', p_user_id;
  END IF;

  -- Acesso manual liberado pelo dono não é tocado: o pagamento fica
  -- registrado, mas plano e validade continuam como estão.
  IF COALESCE(v_manual_access, FALSE) THEN
    v_new_end := v_current_end;
  ELSE
    -- 30 dias a partir do maior entre agora e o fim atual. Primeira compra
    -- e renovação depois de vencido contam de agora; renovação antecipada
    -- soma sobre o fim atual, sem perder os dias que faltavam.
    v_new_end := GREATEST(NOW(), COALESCE(v_current_end, NOW()))
                 + make_interval(days => p_days);
  END IF;

  -- Registro idempotente: se o payment_id já existe, nada é inserido e a
  -- validade não muda.
  INSERT INTO public.mercadopago_processed_payments (
    payment_id, user_id, amount, payment_method_id, date_approved,
    previous_end_date, new_end_date
  ) VALUES (
    p_payment_id, p_user_id, p_amount, p_payment_method_id, p_date_approved,
    v_current_end, v_new_end
  )
  ON CONFLICT (payment_id) DO NOTHING
  RETURNING payment_id INTO v_inserted;

  IF v_inserted IS NULL THEN
    RETURN QUERY SELECT FALSE, TRUE, v_current_end, v_current_end;
    RETURN;
  END IF;

  IF NOT COALESCE(v_manual_access, FALSE) THEN
    UPDATE public.profiles
       SET plan = CASE WHEN v_plan = 'pro' THEN 'pro' ELSE 'assinante' END,
           has_access = TRUE,
           subscription_status = 'active',
           subscription_end_date = v_new_end
     WHERE id = p_user_id;
  END IF;

  RETURN QUERY SELECT TRUE, FALSE, v_current_end, v_new_end;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public;

REVOKE ALL ON FUNCTION public.apply_mercadopago_payment(TEXT, UUID, NUMERIC, TEXT, TIMESTAMP WITH TIME ZONE, INTEGER)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.apply_mercadopago_payment(TEXT, UUID, NUMERIC, TEXT, TIMESTAMP WITH TIME ZONE, INTEGER)
  TO service_role;

NOTIFY pgrst, 'reload schema';
