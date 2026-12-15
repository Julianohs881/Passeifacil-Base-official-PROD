-- Histórico de assinantes no painel do dono.
--
-- O que já existia antes desta migration:
--   * profiles.created_at: data de cadastro de cada aluno (histórico real).
--   * profiles.plan / subscription_end_date / subscription_status /
--     manual_access: só o estado ATUAL da assinatura. Não há data de início
--     nem histórico de mudanças no perfil.
--   * mercadopago_processed_payments (migration 20261214000002): cada
--     pagamento do Mercado Pago, incluindo Pix, a partir da implantação
--     daquela correção. Antes disso nenhum pagamento era registrado.
--   * Cartão via Stripe não registrava pagamento nenhum, só atualizava o
--     perfil. A tabela stripe_processed_invoices abaixo passa a registrar
--     cada fatura paga a partir da implantação (o webhook grava nela).
--
-- Portanto: cadastros por mês são confiáveis para todo o passado. Novos
-- assinantes, renovações e receita só existem a partir do registro de
-- pagamentos e a tela rotula isso. Assinantes ativos no fim de cada mês só
-- dá para calcular da implantação em diante: esta migration tira uma foto
-- inicial do estado de todos os perfis e um gatilho registra cada mudança
-- de plano, validade, status ou acesso manual daí para frente.
--
-- Segurança: tabelas sem leitura nem escrita direta. O painel só responde
-- para is_app_owner(), nem outro administrador vê.

-- Garante a tabela de pagamentos do Mercado Pago mesmo se esta migration
-- for aplicada antes da 20261214000002. Definição idêntica à de lá.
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

-- Faturas pagas no Stripe (cartão), registradas pelo webhook a partir da
-- implantação. invoice_id único: aviso repetido não duplica receita.
CREATE TABLE IF NOT EXISTS public.stripe_processed_invoices (
  invoice_id TEXT PRIMARY KEY,
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  amount NUMERIC(12, 2),
  currency TEXT,
  billing_reason TEXT,
  paid_at TIMESTAMP WITH TIME ZONE,
  processed_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_stripe_processed_invoices_user
  ON public.stripe_processed_invoices(user_id, processed_at DESC);

-- Foto inicial do estado de assinatura de todos os perfis, tirada na
-- primeira aplicação desta migration. É a base para calcular assinantes
-- ativos no fim de cada mês da implantação em diante.
CREATE TABLE IF NOT EXISTS public.subscription_state_baseline (
  user_id UUID PRIMARY KEY REFERENCES public.profiles(id) ON DELETE CASCADE,
  plan TEXT,
  subscription_end_date TIMESTAMP WITH TIME ZONE,
  subscription_status TEXT,
  manual_access BOOLEAN,
  captured_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW()
);

-- Cada mudança de estado de assinatura da implantação em diante.
CREATE TABLE IF NOT EXISTS public.subscription_state_events (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  changed_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW(),
  old_plan TEXT,
  new_plan TEXT,
  old_end_date TIMESTAMP WITH TIME ZONE,
  new_end_date TIMESTAMP WITH TIME ZONE,
  old_status TEXT,
  new_status TEXT,
  old_manual_access BOOLEAN,
  new_manual_access BOOLEAN
);

CREATE INDEX IF NOT EXISTS idx_subscription_state_events_user_changed
  ON public.subscription_state_events(user_id, changed_at DESC);
CREATE INDEX IF NOT EXISTS idx_subscription_state_events_changed
  ON public.subscription_state_events(changed_at DESC);

ALTER TABLE public.mercadopago_processed_payments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.stripe_processed_invoices ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.subscription_state_baseline ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.subscription_state_events ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.mercadopago_processed_payments FROM PUBLIC, anon, authenticated;
REVOKE ALL ON public.stripe_processed_invoices FROM PUBLIC, anon, authenticated;
REVOKE ALL ON public.subscription_state_baseline FROM PUBLIC, anon, authenticated;
REVOKE ALL ON public.subscription_state_events FROM PUBLIC, anon, authenticated;

INSERT INTO public.subscription_state_baseline (
  user_id, plan, subscription_end_date, subscription_status, manual_access
)
SELECT id, plan, subscription_end_date, subscription_status, manual_access
FROM public.profiles
ON CONFLICT (user_id) DO NOTHING;

-- Gatilho: registra mudança de plano, validade, status ou acesso manual.
-- Cadastro novo também entra, para quem se cadastra depois da foto inicial
-- aparecer na reconstrução dos meses seguintes.
CREATE OR REPLACE FUNCTION public.record_subscription_state_change()
RETURNS TRIGGER AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    INSERT INTO public.subscription_state_events (
      user_id, old_plan, new_plan, old_end_date, new_end_date,
      old_status, new_status, old_manual_access, new_manual_access
    ) VALUES (
      NEW.id, NULL, NEW.plan, NULL, NEW.subscription_end_date,
      NULL, NEW.subscription_status, NULL, NEW.manual_access
    );
    RETURN NEW;
  END IF;

  IF OLD.plan IS DISTINCT FROM NEW.plan
     OR OLD.subscription_end_date IS DISTINCT FROM NEW.subscription_end_date
     OR OLD.subscription_status IS DISTINCT FROM NEW.subscription_status
     OR OLD.manual_access IS DISTINCT FROM NEW.manual_access THEN
    INSERT INTO public.subscription_state_events (
      user_id, old_plan, new_plan, old_end_date, new_end_date,
      old_status, new_status, old_manual_access, new_manual_access
    ) VALUES (
      NEW.id, OLD.plan, NEW.plan,
      OLD.subscription_end_date, NEW.subscription_end_date,
      OLD.subscription_status, NEW.subscription_status,
      OLD.manual_access, NEW.manual_access
    );
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public;

DROP TRIGGER IF EXISTS trg_record_subscription_state_change ON public.profiles;
CREATE TRIGGER trg_record_subscription_state_change
  AFTER INSERT OR UPDATE ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.record_subscription_state_change();

-- Painel de assinantes em uma chamada. Somente o dono, nem outro admin.
--
-- Classificação de cada pagamento registrado:
--   novo      primeira assinatura registrada e sem validade anterior
--             (Mercado Pago) ou fatura de criação da assinatura (Stripe)
--             sendo o primeiro pagamento registrado da pessoa;
--   retorno   pagou depois de a validade anterior já ter terminado, ou
--             criou assinatura de novo no Stripe já tendo pagamento
--             registrado antes;
--   renovacao pagou com a validade ainda vigente, ou fatura de ciclo
--             do Stripe.
-- Pagamento de quem tem acesso manual fica registrado, mas não entra como
-- novo nem renovação, porque não muda plano nem validade.
CREATE OR REPLACE FUNCTION public.get_owner_subscribers_dashboard(
  p_months INTEGER DEFAULT 12
) RETURNS JSONB AS $$
DECLARE
  v_months INTEGER := LEAST(24, GREATEST(1, COALESCE(p_months, 12)));
  v_today_start TIMESTAMP WITH TIME ZONE :=
    (date_trunc('day', NOW() AT TIME ZONE 'America/Sao_Paulo')
      AT TIME ZONE 'America/Sao_Paulo');
  v_month_start TIMESTAMP WITH TIME ZONE :=
    (date_trunc('month', NOW() AT TIME ZONE 'America/Sao_Paulo')
      AT TIME ZONE 'America/Sao_Paulo');
  v_first_month TIMESTAMP WITH TIME ZONE :=
    v_month_start - ((v_months - 1) || ' months')::INTERVAL;
  v_result JSONB;
BEGIN
  IF NOT is_app_owner() THEN
    RAISE EXCEPTION 'Acesso restrito ao dono do Passei Fácil';
  END IF;

  WITH payments_raw AS (
    SELECT
      mp.user_id,
      COALESCE(mp.date_approved, mp.processed_at) AS paid_at,
      mp.amount,
      CASE WHEN mp.payment_method_id = 'pix' THEN 'pix' ELSE 'mercadopago' END
        AS method,
      mp.previous_end_date,
      mp.new_end_date,
      NULL::TEXT AS billing_reason,
      'mercadopago' AS source
    FROM public.mercadopago_processed_payments mp
    UNION ALL
    SELECT
      si.user_id,
      COALESCE(si.paid_at, si.processed_at) AS paid_at,
      CASE WHEN lower(COALESCE(si.currency, 'brl')) = 'brl'
           THEN si.amount ELSE NULL END AS amount,
      'cartao' AS method,
      NULL::TIMESTAMP WITH TIME ZONE AS previous_end_date,
      NULL::TIMESTAMP WITH TIME ZONE AS new_end_date,
      si.billing_reason,
      'stripe' AS source
    FROM public.stripe_processed_invoices si
  ),
  payments AS (
    SELECT
      pr.*,
      ROW_NUMBER() OVER (
        PARTITION BY pr.user_id ORDER BY pr.paid_at
      ) AS payment_number,
      -- Pagamento de quem já tinha acesso manual: registrado, mas a
      -- validade não muda (new_end_date igual ao anterior).
      (pr.source = 'mercadopago'
        AND pr.new_end_date IS NOT DISTINCT FROM pr.previous_end_date
      ) AS manual_payment
    FROM payments_raw pr
  ),
  classified AS (
    SELECT
      pay.*,
      CASE
        WHEN pay.manual_payment THEN 'manual'
        WHEN pay.source = 'stripe' AND pay.billing_reason = 'subscription_create'
             AND pay.payment_number = 1 THEN 'novo'
        WHEN pay.source = 'stripe' AND pay.billing_reason = 'subscription_create'
          THEN 'retorno'
        WHEN pay.source = 'stripe' THEN 'renovacao'
        WHEN pay.previous_end_date IS NULL AND pay.payment_number = 1
          THEN 'novo'
        WHEN pay.previous_end_date IS NOT NULL
             AND pay.previous_end_date > pay.paid_at THEN 'renovacao'
        ELSE 'retorno'
      END AS kind
    FROM payments pay
  ),
  months AS (
    SELECT generate_series(
      (v_first_month AT TIME ZONE 'America/Sao_Paulo')::date,
      (v_month_start AT TIME ZONE 'America/Sao_Paulo')::date,
      INTERVAL '1 month'
    )::date AS month_day
  ),
  month_bounds AS (
    SELECT
      m.month_day,
      (m.month_day::timestamp AT TIME ZONE 'America/Sao_Paulo') AS starts_at,
      ((m.month_day + INTERVAL '1 month')::timestamp
        AT TIME ZONE 'America/Sao_Paulo') AS ends_at
    FROM months m
  ),
  recording AS (
    SELECT
      (SELECT MIN(paid_at) FROM classified) AS payments_started_at,
      (SELECT MIN(captured_at) FROM public.subscription_state_baseline)
        AS state_started_at
  ),
  monthly AS (
    SELECT
      mb.month_day,
      mb.starts_at,
      mb.ends_at,
      (SELECT COUNT(*) FROM public.profiles p
        WHERE p.created_at >= mb.starts_at AND p.created_at < mb.ends_at
      )::INTEGER AS signups,
      CASE
        WHEN r.payments_started_at IS NULL
             OR mb.ends_at <= r.payments_started_at THEN NULL
        ELSE (SELECT COUNT(*) FROM classified c
          WHERE c.kind = 'novo'
            AND c.paid_at >= mb.starts_at AND c.paid_at < mb.ends_at
        )::INTEGER
      END AS new_subscribers,
      CASE
        WHEN r.payments_started_at IS NULL
             OR mb.ends_at <= r.payments_started_at THEN NULL
        ELSE (SELECT COUNT(*) FROM classified c
          WHERE c.kind = 'retorno'
            AND c.paid_at >= mb.starts_at AND c.paid_at < mb.ends_at
        )::INTEGER
      END AS returning_subscribers,
      CASE
        WHEN r.payments_started_at IS NULL
             OR mb.ends_at <= r.payments_started_at THEN NULL
        ELSE (SELECT COUNT(*) FROM classified c
          WHERE c.kind = 'renovacao'
            AND c.paid_at >= mb.starts_at AND c.paid_at < mb.ends_at
        )::INTEGER
      END AS renewals,
      CASE
        WHEN r.payments_started_at IS NULL
             OR mb.ends_at <= r.payments_started_at THEN NULL
        ELSE (SELECT COALESCE(SUM(c.amount), 0) FROM classified c
          WHERE c.method = 'pix'
            AND c.paid_at >= mb.starts_at AND c.paid_at < mb.ends_at
        )
      END AS revenue_pix,
      CASE
        WHEN r.payments_started_at IS NULL
             OR mb.ends_at <= r.payments_started_at THEN NULL
        ELSE (SELECT COALESCE(SUM(c.amount), 0) FROM classified c
          WHERE c.method = 'cartao'
            AND c.paid_at >= mb.starts_at AND c.paid_at < mb.ends_at
        )
      END AS revenue_card,
      CASE
        WHEN r.payments_started_at IS NULL
             OR mb.ends_at <= r.payments_started_at THEN NULL
        ELSE (SELECT COALESCE(SUM(c.amount), 0) FROM classified c
          WHERE c.method NOT IN ('pix', 'cartao')
            AND c.paid_at >= mb.starts_at AND c.paid_at < mb.ends_at
        )
      END AS revenue_other,
      -- Validades que terminaram no mês, pela validade ATUAL registrada no
      -- perfil. Quem terminou e renovou depois já tem validade nova, então
      -- isto é um mínimo, não o total de saídas do mês.
      (SELECT COUNT(*) FROM public.profiles p
        WHERE p.subscription_end_date >= mb.starts_at
          AND p.subscription_end_date < LEAST(mb.ends_at, NOW())
          AND (p.plan IN ('pro', 'assinante') OR p.manual_access = TRUE
               OR p.subscription_status = 'canceled')
      )::INTEGER AS ended_validities,
      -- Ativos no fim do mês, reconstruídos da foto inicial + mudanças.
      -- Só para meses que terminam depois da foto inicial. No mês atual,
      -- é a contagem de agora.
      CASE
        WHEN r.state_started_at IS NULL OR mb.ends_at <= r.state_started_at
          THEN NULL
        WHEN mb.starts_at >= v_month_start THEN (
          SELECT COUNT(*) FROM public.profiles p
          WHERE (p.plan IN ('pro', 'assinante') OR p.manual_access = TRUE)
            AND (p.subscription_end_date IS NULL
                 OR p.subscription_end_date > NOW())
        )::INTEGER
        ELSE (
          SELECT COUNT(*) FROM (
            SELECT
              u.user_id,
              COALESCE(ev.new_plan, base.plan) AS plan,
              COALESCE(ev.new_end_date, base.subscription_end_date) AS end_date,
              COALESCE(ev.new_manual_access, base.manual_access) AS manual_access
            FROM (
              SELECT user_id FROM public.subscription_state_baseline
              UNION
              SELECT user_id FROM public.subscription_state_events
              WHERE changed_at < mb.ends_at
            ) u
            LEFT JOIN public.subscription_state_baseline base
              ON base.user_id = u.user_id
            LEFT JOIN LATERAL (
              SELECT e.new_plan, e.new_end_date, e.new_manual_access
              FROM public.subscription_state_events e
              WHERE e.user_id = u.user_id AND e.changed_at < mb.ends_at
              ORDER BY e.changed_at DESC, e.id DESC
              LIMIT 1
            ) ev ON TRUE
            WHERE base.user_id IS NOT NULL OR ev.new_plan IS NOT NULL
               OR ev.new_manual_access IS NOT NULL
          ) state_at_month_end
          WHERE (plan IN ('pro', 'assinante') OR manual_access = TRUE)
            AND (end_date IS NULL OR end_date >= mb.ends_at)
        )::INTEGER
      END AS active_at_month_end,
      (mb.starts_at >= v_month_start) AS is_current_month,
      (r.payments_started_at IS NOT NULL
        AND mb.starts_at < r.payments_started_at
        AND mb.ends_at > r.payments_started_at) AS payments_partial
    FROM month_bounds mb
    CROSS JOIN recording r
  ),
  current_month AS (
    SELECT * FROM monthly WHERE is_current_month
  ),
  new_this_month AS (
    SELECT COALESCE(jsonb_agg(row_data ORDER BY paid_at DESC), '[]'::jsonb)
      AS data
    FROM (
      SELECT
        c.paid_at,
        jsonb_build_object(
          'user_id', c.user_id,
          'name', COALESCE(NULLIF(trim(p.name), ''), 'Aluno sem nome'),
          'email', COALESCE(u.email::text, ''),
          'avatar_url', p.avatar_url,
          'plan', COALESCE(p.plan, 'gratuito'),
          'kind', c.kind,
          'method', c.method,
          'amount', c.amount,
          'paid_at', c.paid_at,
          'end_date', p.subscription_end_date
        ) AS row_data
      FROM classified c
      LEFT JOIN public.profiles p ON p.id = c.user_id
      LEFT JOIN auth.users u ON u.id = c.user_id
      WHERE c.kind IN ('novo', 'retorno')
        AND c.paid_at >= v_month_start
      UNION ALL
      -- Liberação manual feita pelo dono neste mês, sem pagamento junto.
      SELECT
        e.changed_at AS paid_at,
        jsonb_build_object(
          'user_id', e.user_id,
          'name', COALESCE(NULLIF(trim(p.name), ''), 'Aluno sem nome'),
          'email', COALESCE(u.email::text, ''),
          'avatar_url', p.avatar_url,
          'plan', COALESCE(p.plan, 'gratuito'),
          'kind', 'manual',
          'method', 'manual',
          'amount', NULL,
          'paid_at', e.changed_at,
          'end_date', p.subscription_end_date
        ) AS row_data
      FROM public.subscription_state_events e
      LEFT JOIN public.profiles p ON p.id = e.user_id
      LEFT JOIN auth.users u ON u.id = e.user_id
      WHERE e.changed_at >= v_month_start
        AND COALESCE(e.old_manual_access, FALSE) = FALSE
        AND e.new_manual_access = TRUE
        AND NOT EXISTS (
          SELECT 1 FROM classified c
          WHERE c.user_id = e.user_id
            AND c.paid_at >= v_month_start
        )
    ) rows_new
  ),
  expiring AS (
    SELECT
      (SELECT COUNT(*) FROM public.profiles p2
        WHERE (p2.plan IN ('pro', 'assinante') OR p2.manual_access = TRUE)
          AND p2.subscription_end_date > NOW()
          AND p2.subscription_end_date <= NOW() + INTERVAL '7 days'
      )::INTEGER AS total,
      COALESCE(jsonb_agg(row_data ORDER BY end_date), '[]'::jsonb) AS data
    FROM (
      SELECT
        p.subscription_end_date AS end_date,
        jsonb_build_object(
          'user_id', p.id,
          'name', COALESCE(NULLIF(trim(p.name), ''), 'Aluno sem nome'),
          'email', COALESCE(u.email::text, ''),
          'avatar_url', p.avatar_url,
          'plan', COALESCE(p.plan, 'gratuito'),
          'status', p.subscription_status,
          'end_date', p.subscription_end_date
        ) AS row_data
      FROM public.profiles p
      LEFT JOIN auth.users u ON u.id = p.id
      WHERE (p.plan IN ('pro', 'assinante') OR p.manual_access = TRUE)
        AND p.subscription_end_date > NOW()
        AND p.subscription_end_date <= NOW() + INTERVAL '7 days'
      ORDER BY p.subscription_end_date
      LIMIT 50
    ) rows_expiring
  ),
  conversion AS (
    SELECT
      COUNT(*)::INTEGER AS signups,
      COUNT(*) FILTER (
        WHERE (plan IN ('pro', 'assinante') OR manual_access = TRUE)
          AND (subscription_end_date IS NULL OR subscription_end_date > NOW())
      )::INTEGER AS signups_now_subscribers
    FROM public.profiles
    WHERE created_at >= v_month_start
  )
  SELECT jsonb_build_object(
    'generated_at', NOW(),
    'months_count', v_months,
    'payments_started_at', (SELECT payments_started_at FROM recording),
    'state_started_at', (SELECT state_started_at FROM recording),
    'current_month', jsonb_build_object(
      'new_subscribers', (SELECT new_subscribers FROM current_month),
      'returning_subscribers',
        (SELECT returning_subscribers FROM current_month),
      'renewals', (SELECT renewals FROM current_month),
      'signups', (SELECT signups FROM current_month),
      'revenue_pix', (SELECT revenue_pix FROM current_month),
      'revenue_card', (SELECT revenue_card FROM current_month),
      'revenue_other', (SELECT revenue_other FROM current_month),
      'revenue_total',
        COALESCE((SELECT revenue_pix FROM current_month), 0)
        + COALESCE((SELECT revenue_card FROM current_month), 0)
        + COALESCE((SELECT revenue_other FROM current_month), 0),
      'expiring_7_days', (SELECT total FROM expiring),
      'conversion_signups', (SELECT signups FROM conversion),
      'conversion_subscribers',
        (SELECT signups_now_subscribers FROM conversion),
      'conversion_pct', CASE
        WHEN (SELECT signups FROM conversion) > 0
        THEN ROUND(
          100.0 * (SELECT signups_now_subscribers FROM conversion)
          / (SELECT signups FROM conversion), 1)
        ELSE NULL
      END
    ),
    'new_this_month', (SELECT data FROM new_this_month),
    'expiring_7_days', (SELECT data FROM expiring),
    'months', (
      SELECT COALESCE(jsonb_agg(
        jsonb_build_object(
          'month', month_day,
          'signups', signups,
          'new_subscribers', new_subscribers,
          'returning_subscribers', returning_subscribers,
          'renewals', renewals,
          'revenue_pix', revenue_pix,
          'revenue_card', revenue_card,
          'revenue_other', revenue_other,
          'revenue_total', CASE
            WHEN revenue_pix IS NULL THEN NULL
            ELSE COALESCE(revenue_pix, 0) + COALESCE(revenue_card, 0)
                 + COALESCE(revenue_other, 0)
          END,
          'ended_validities', ended_validities,
          'active_at_month_end', active_at_month_end,
          'is_current_month', is_current_month,
          'payments_partial', payments_partial
        ) ORDER BY month_day
      ), '[]'::jsonb)
      FROM monthly
    )
  ) INTO v_result;

  RETURN v_result;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public;

REVOKE ALL ON FUNCTION public.get_owner_subscribers_dashboard(INTEGER)
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_owner_subscribers_dashboard(INTEGER)
  TO authenticated;
REVOKE ALL ON FUNCTION public.record_subscription_state_change()
  FROM PUBLIC, anon, authenticated;

NOTIFY pgrst, 'reload schema';
