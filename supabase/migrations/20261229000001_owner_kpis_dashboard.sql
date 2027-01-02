-- KPIs comerciais no painel do dono (pedido do Juliano, 29/12/2026).
-- Complementa get_owner_usage_dashboard e get_owner_subscribers_dashboard,
-- sem duplicar o que eles ja mostram (ativos, cadastros do mes, receita
-- Pix/cartao, renovações, vencimentos em 7 dias).
-- Aplicar SO no Supabase de HOMOLOGACAO (ref gshegbecgsalstsebqjq).
--
-- Definicoes (lista de KPIs de 29/12/2026):
--   assinante pagante ativo: plano pro/assinante, validade futura, sem
--     acesso manual e fora de trial. Trial e manual contam separados.
--   MRR normalizado: mensal R$ 19,90; anual R$ 118,80/12 = R$ 9,90/mes.
--     O periodo (mensal/anual) nao fica no perfil; e inferido do ultimo
--     pagamento registrado da pessoa. Sem pagamento registrado ou com
--     valor fora do padrao, o periodo e "sem registro" e a pessoa fica
--     fora do MRR, que por isso e um minimo, nunca um chute.
--   conversao turma 30 dias: cadastros de 60 a 30 dias atras que tem
--     pagamento registrado ate 30 dias depois do cadastro.
--   churn 30 dias (estimativa minima): validade terminou entre 37 e 7
--     dias atras (7 dias de tolerancia do Pix), sem pagamento registrado
--     depois do fim e sem acesso manual. Quem renovou ja tem validade
--     nova no perfil e nao aparece, entao e piso, nao total de saidas.
--   base alimentada: ultimos 30 dias de provas enviadas/aprovadas,
--     perguntas e respostas da Comunidade e duelos criados/aceitos.
-- Visitas, CAC por canal e ativacao nao tem registro confiavel hoje e
-- nao entram aqui: a tela mostra "sem registro".
-- Seguranca: somente is_app_owner(), nem outro administrador ve.

CREATE OR REPLACE FUNCTION public.get_owner_kpis_dashboard()
RETURNS JSONB AS $$
DECLARE
  v_result JSONB;
BEGIN
  IF NOT is_app_owner() THEN
    RAISE EXCEPTION 'Acesso restrito ao dono do Passei Fácil';
  END IF;

  WITH payments AS (
    SELECT user_id, COALESCE(date_approved, processed_at) AS paid_at, amount
    FROM public.mercadopago_processed_payments
    UNION ALL
    SELECT user_id, COALESCE(paid_at, processed_at),
      CASE WHEN lower(COALESCE(currency, 'brl')) = 'brl'
           THEN amount ELSE NULL END
    FROM public.stripe_processed_invoices
  ),
  last_payment AS (
    SELECT DISTINCT ON (user_id) user_id, paid_at, amount
    FROM payments
    ORDER BY user_id, paid_at DESC
  ),
  paying AS (
    SELECT
      p.id,
      CASE
        WHEN lp.amount >= 100 THEN 'anual'
        WHEN lp.amount BETWEEN 10 AND 40 THEN 'mensal'
        ELSE NULL
      END AS period
    FROM public.profiles p
    LEFT JOIN last_payment lp ON lp.user_id = p.id
    WHERE p.plan IN ('pro', 'assinante')
      AND p.subscription_end_date > NOW()
      AND COALESCE(p.manual_access, FALSE) = FALSE
      AND COALESCE(p.subscription_status, '') <> 'trialing'
  ),
  cohort AS (
    SELECT
      COUNT(*)::INTEGER AS signups,
      COUNT(*) FILTER (WHERE EXISTS (
        SELECT 1 FROM payments pay
        WHERE pay.user_id = p.id
          AND pay.paid_at >= p.created_at
          AND pay.paid_at < p.created_at + INTERVAL '30 days'
      ))::INTEGER AS paid
    FROM public.profiles p
    WHERE p.created_at >= NOW() - INTERVAL '60 days'
      AND p.created_at < NOW() - INTERVAL '30 days'
  ),
  churned AS (
    SELECT COUNT(*)::INTEGER AS total
    FROM public.profiles p
    WHERE p.subscription_end_date >= NOW() - INTERVAL '37 days'
      AND p.subscription_end_date < NOW() - INTERVAL '7 days'
      AND (p.plan IN ('pro', 'assinante')
           OR p.subscription_status = 'canceled')
      AND COALESCE(p.manual_access, FALSE) = FALSE
      AND NOT EXISTS (
        SELECT 1 FROM payments pay
        WHERE pay.user_id = p.id
          AND pay.paid_at > p.subscription_end_date
      )
  ),
  totals AS (
    SELECT
      (SELECT COUNT(*) FROM paying)::INTEGER AS active_paying,
      (SELECT COUNT(*) FROM paying WHERE period = 'mensal')::INTEGER
        AS monthly_count,
      (SELECT COUNT(*) FROM paying WHERE period = 'anual')::INTEGER
        AS annual_count,
      (SELECT COUNT(*) FROM paying WHERE period IS NULL)::INTEGER
        AS unknown_period_count,
      (SELECT COUNT(*) FROM public.profiles p
        WHERE p.subscription_status = 'trialing'
          AND p.subscription_end_date > NOW())::INTEGER AS active_trial,
      (SELECT COUNT(*) FROM public.profiles p
        WHERE p.manual_access = TRUE
          AND (p.subscription_end_date IS NULL
               OR p.subscription_end_date > NOW()))::INTEGER AS active_manual,
      (SELECT COUNT(*) FROM public.profiles p
        WHERE p.created_at >= NOW() - INTERVAL '30 days')::INTEGER
        AS signups_30d,
      (SELECT COUNT(*) FROM public.profiles p
        WHERE p.created_at >= NOW() - INTERVAL '7 days')::INTEGER
        AS signups_7d
  )
  SELECT jsonb_build_object(
    'generated_at', NOW(),
    'active_paying', t.active_paying,
    'active_trial', t.active_trial,
    'active_manual', t.active_manual,
    'monthly_count', t.monthly_count,
    'annual_count', t.annual_count,
    'unknown_period_count', t.unknown_period_count,
    'mrr', ROUND(t.monthly_count * 19.90 + t.annual_count * 9.90, 2),
    'ticket_medio', CASE
      WHEN (t.monthly_count + t.annual_count) > 0
      THEN ROUND((t.monthly_count * 19.90 + t.annual_count * 9.90)
                 / (t.monthly_count + t.annual_count), 2)
      ELSE NULL END,
    'signups_30d', t.signups_30d,
    'signups_7d', t.signups_7d,
    'conversion_cohort_signups', (SELECT signups FROM cohort),
    'conversion_cohort_paid', (SELECT paid FROM cohort),
    'conversion_cohort_pct', CASE
      WHEN (SELECT signups FROM cohort) > 0
      THEN ROUND(100.0 * (SELECT paid FROM cohort)
                 / (SELECT signups FROM cohort), 1)
      ELSE NULL END,
    'churned_30d', (SELECT total FROM churned),
    'churn_base_30d', t.active_paying + (SELECT total FROM churned),
    'churn_pct_30d', CASE
      WHEN t.active_paying + (SELECT total FROM churned) > 0
      THEN ROUND(100.0 * (SELECT total FROM churned)
                 / (t.active_paying + (SELECT total FROM churned)), 1)
      ELSE NULL END,
    'exam_submissions_30d', (SELECT COUNT(*) FROM public.exam_submissions
      WHERE created_at >= NOW() - INTERVAL '30 days')::INTEGER,
    'exam_files_approved_30d',
      (SELECT COUNT(*) FROM public.exam_submission_files
        WHERE status = 'aprovada'
          AND created_at >= NOW() - INTERVAL '30 days')::INTEGER,
    'questions_asked_30d', (SELECT COUNT(*) FROM public.community_questions
      WHERE created_at >= NOW() - INTERVAL '30 days')::INTEGER,
    'questions_answered_30d',
      (SELECT COUNT(DISTINCT q.id) FROM public.community_questions q
        JOIN public.community_answers a ON a.question_id = q.id
        WHERE q.created_at >= NOW() - INTERVAL '30 days')::INTEGER,
    'community_answers_30d', (SELECT COUNT(*) FROM public.community_answers
      WHERE created_at >= NOW() - INTERVAL '30 days')::INTEGER,
    'duels_created_30d', (SELECT COUNT(*) FROM public.duels
      WHERE created_at >= NOW() - INTERVAL '30 days')::INTEGER,
    'duels_accepted_30d', (SELECT COUNT(*) FROM public.duels
      WHERE created_at >= NOW() - INTERVAL '30 days'
        AND opponent_id IS NOT NULL)::INTEGER
  ) INTO v_result
  FROM totals t;

  RETURN v_result;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public;

REVOKE ALL ON FUNCTION public.get_owner_kpis_dashboard() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_owner_kpis_dashboard() TO authenticated;

NOTIFY pgrst, 'reload schema';
