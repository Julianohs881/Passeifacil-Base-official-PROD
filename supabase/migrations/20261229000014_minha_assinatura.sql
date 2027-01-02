-- Detalhes da propria assinatura para a tela Seu plano atual.
-- So a pessoa logada ve os dados dela. Sem inventar: periodo e forma
-- vem do ultimo pagamento registrado; cartao mascarado nao existe no
-- banco hoje e volta nulo, a tela mostra sem registro.
-- Aplicar SO no Supabase de HOMOLOGACAO (ref gshegbecgsalstsebqjq).
CREATE OR REPLACE FUNCTION public.get_my_subscription_details()
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_result JSONB;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Entre na sua conta para ver sua assinatura';
  END IF;
  WITH payments AS (
    SELECT 'pix' AS method, amount, COALESCE(date_approved, processed_at) AS paid_at
    FROM public.mercadopago_processed_payments WHERE user_id = v_uid
    UNION ALL
    SELECT 'cartao', CASE WHEN lower(COALESCE(currency,'brl'))='brl' THEN amount ELSE NULL END,
      COALESCE(paid_at, processed_at)
    FROM public.stripe_processed_invoices WHERE user_id = v_uid
  ), last_payment AS (
    SELECT * FROM payments ORDER BY paid_at DESC NULLS LAST LIMIT 1
  )
  SELECT jsonb_build_object(
    'plan', p.plan,
    'subscription_status', p.subscription_status,
    'subscription_end_date', p.subscription_end_date,
    'manual_access', COALESCE(p.manual_access, FALSE),
    'has_stripe_customer', p.stripe_customer_id IS NOT NULL,
    'last_payment_method', lp.method,
    'last_payment_amount', lp.amount,
    'last_payment_at', lp.paid_at,
    'period', CASE WHEN lp.amount >= 100 THEN 'anual'
                   WHEN lp.amount BETWEEN 10 AND 40 THEN 'mensal'
                   ELSE NULL END,
    'card_masked', NULL
  ) INTO v_result
  FROM public.profiles p
  LEFT JOIN last_payment lp ON TRUE
  WHERE p.id = v_uid;
  RETURN COALESCE(v_result, '{}'::jsonb);
END;
$$;
REVOKE ALL ON FUNCTION public.get_my_subscription_details() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_my_subscription_details() TO authenticated;
