-- CRM simples do Passei Facil dentro do Admin (pedido do Juliano,
-- 29/12/2026). Somente leitura, somente o dono, sem disparo de
-- mensagem nenhuma. Aplicar SO no Supabase de HOMOLOGACAO
-- (ref gshegbecgsalstsebqjq).
--
-- Etapas principais, uma por aluno: cadastro gratis, ativado (criou
-- quiz ou respondeu questao), trial, pagante, vencido e manual.
-- Marcadores que podem coexistir: risco de cancelar (pagante com
-- vencimento em ate 7 dias, cancelamento pedido ou sem entrar ha
-- 14 dias com presenca registrada), recuperado (pagou depois de uma
-- validade anterior ja terminada, pelo registro do Mercado Pago) e
-- embaixador (subiu prova/material ou teve convite de duelo aceito).
-- Curso, faculdade e ano vem do quiz mais recente do aluno; sem quiz,
-- sem registro. Origem do cadastro nao e registrada hoje e volta
-- nula: a tela mostra "sem registro", nunca inventa. Ultima atividade
-- vem do registro de presenca do painel, que comecou na implantacao;
-- sem presenca registrada volta nula.

CREATE OR REPLACE FUNCTION public.get_owner_crm_dashboard(
  p_limit INTEGER DEFAULT 50
) RETURNS JSONB AS $$
DECLARE
  v_limit INTEGER := LEAST(200, GREATEST(1, COALESCE(p_limit, 50)));
  v_result JSONB;
BEGIN
  IF NOT is_app_owner() THEN
    RAISE EXCEPTION 'Acesso restrito ao dono do Passei Fácil';
  END IF;

  WITH payments AS (
    SELECT user_id, COALESCE(date_approved, processed_at) AS paid_at,
      CASE WHEN payment_method_id = 'pix' THEN 'pix' ELSE 'mercadopago' END
        AS method,
      previous_end_date
    FROM public.mercadopago_processed_payments
    UNION ALL
    SELECT user_id, COALESCE(paid_at, processed_at), 'cartao', NULL
    FROM public.stripe_processed_invoices
  ),
  last_payment AS (
    SELECT DISTINCT ON (user_id) user_id, paid_at, method
    FROM payments ORDER BY user_id, paid_at DESC
  ),
  students AS (
    SELECT
      p.id,
      COALESCE(NULLIF(trim(p.name), ''), 'Aluno sem nome') AS name,
      COALESCE(u.email::text, '') AS email,
      COALESCE(p.plan, 'gratuito') AS plan,
      p.subscription_end_date AS end_date,
      p.subscription_status AS status,
      COALESCE(p.manual_access, FALSE) AS manual_access,
      p.created_at AS signed_up_at,
      (SELECT MAX(s.last_seen_at) FROM public.app_usage_sessions s
        WHERE s.user_id = p.id) AS last_seen_at,
      (EXISTS (SELECT 1 FROM public.quizzes q WHERE q.user_id = p.id)
       OR EXISTS (SELECT 1 FROM public.app_usage_events e
                   WHERE e.user_id = p.id
                     AND e.event_type = 'answered_quiz_question')
       OR EXISTS (SELECT 1 FROM public.quiz_attempts qa
                   WHERE qa.user_id = p.id)) AS activated,
      (EXISTS (SELECT 1 FROM public.exam_submissions es
                WHERE es.user_id = p.id)
       OR EXISTS (SELECT 1 FROM public.activities ac
                   WHERE ac.user_id = p.id)) AS uploaded,
      (EXISTS (SELECT 1 FROM public.exam_submissions es
                WHERE es.user_id = p.id
                  AND es.created_at >= NOW() - INTERVAL '7 days')
       OR EXISTS (SELECT 1 FROM public.activities ac
                   WHERE ac.user_id = p.id
                     AND ac.created_at >= NOW() - INTERVAL '7 days'))
        AS uploaded_recently,
      EXISTS (SELECT 1 FROM public.duels d
               WHERE d.creator_id = p.id AND d.opponent_id IS NOT NULL)
        AS invited,
      EXISTS (SELECT 1 FROM payments pay
               WHERE pay.user_id = p.id
                 AND pay.previous_end_date IS NOT NULL
                 AND pay.previous_end_date < pay.paid_at) AS recovered,
      lp.method AS last_method,
      NULLIF(concat_ws(' / ', p.signup_utm_source, p.signup_utm_medium, p.signup_utm_campaign), '') AS origin,
      (SELECT q.course FROM public.quizzes q WHERE q.user_id = p.id
        ORDER BY q.created_at DESC LIMIT 1) AS course,
      (SELECT q.faculty FROM public.quizzes q WHERE q.user_id = p.id
        ORDER BY q.created_at DESC LIMIT 1) AS faculty,
      (SELECT q.course_year FROM public.quizzes q WHERE q.user_id = p.id
        ORDER BY q.created_at DESC LIMIT 1) AS course_year
    FROM public.profiles p
    LEFT JOIN auth.users u ON u.id = p.id
    LEFT JOIN last_payment lp ON lp.user_id = p.id
  ),
  classified AS (
    SELECT
      s.*,
      CASE
        WHEN s.manual_access
             AND (s.end_date IS NULL OR s.end_date > NOW()) THEN 'manual'
        WHEN s.status = 'trialing' AND s.end_date > NOW() THEN 'trial'
        WHEN s.plan IN ('pro', 'assinante') AND s.end_date > NOW()
          THEN 'pagante'
        WHEN s.end_date IS NOT NULL AND s.end_date <= NOW()
             AND (s.plan IN ('pro', 'assinante') OR s.status = 'canceled')
          THEN 'vencido'
        WHEN s.activated THEN 'ativado'
        ELSE 'cadastro'
      END AS stage,
      (s.plan IN ('pro', 'assinante') AND s.end_date > NOW()
       AND NOT s.manual_access AND COALESCE(s.status, '') <> 'trialing'
       AND (s.end_date <= NOW() + INTERVAL '7 days'
            OR s.status = 'canceled'
            OR (s.last_seen_at IS NOT NULL
                AND s.last_seen_at < NOW() - INTERVAL '14 days')))
        AS at_risk,
      (s.uploaded OR s.invited) AS ambassador
    FROM students s
  )
  SELECT jsonb_build_object(
    'generated_at', NOW(),
    'stages', jsonb_build_object(
      'cadastro', (SELECT COUNT(*) FROM classified WHERE stage = 'cadastro'),
      'ativado', (SELECT COUNT(*) FROM classified WHERE stage = 'ativado'),
      'trial', (SELECT COUNT(*) FROM classified WHERE stage = 'trial'),
      'pagante', (SELECT COUNT(*) FROM classified WHERE stage = 'pagante'),
      'vencido', (SELECT COUNT(*) FROM classified WHERE stage = 'vencido'),
      'manual', (SELECT COUNT(*) FROM classified WHERE stage = 'manual'),
      'risco', (SELECT COUNT(*) FROM classified WHERE at_risk),
      'recuperado', (SELECT COUNT(*) FROM classified
                      WHERE recovered AND stage = 'pagante'),
      'embaixador', (SELECT COUNT(*) FROM classified WHERE ambassador)
    ),
    'queue', jsonb_build_object(
      'trial_ending_2d', COALESCE((SELECT jsonb_agg(row_data) FROM (
        SELECT jsonb_build_object('name', name, 'email', email,
          'end_date', end_date, 'last_seen_at', last_seen_at) AS row_data
        FROM classified
        WHERE stage = 'trial' AND end_date <= NOW() + INTERVAL '2 days'
        ORDER BY end_date LIMIT 20) q), '[]'::jsonb),
      'pix_expiring_3d', COALESCE((SELECT jsonb_agg(row_data) FROM (
        SELECT jsonb_build_object('name', name, 'email', email,
          'end_date', end_date, 'last_seen_at', last_seen_at) AS row_data
        FROM classified
        WHERE stage = 'pagante' AND last_method = 'pix'
          AND end_date <= NOW() + INTERVAL '3 days'
        ORDER BY end_date LIMIT 20) q), '[]'::jsonb),
      'inactive_paying_14d', COALESCE((SELECT jsonb_agg(row_data) FROM (
        SELECT jsonb_build_object('name', name, 'email', email,
          'end_date', end_date, 'last_seen_at', last_seen_at) AS row_data
        FROM classified
        WHERE stage = 'pagante' AND last_seen_at IS NOT NULL
          AND last_seen_at < NOW() - INTERVAL '14 days'
        ORDER BY last_seen_at LIMIT 20) q), '[]'::jsonb),
      'not_activated', COALESCE((SELECT jsonb_agg(row_data) FROM (
        SELECT jsonb_build_object('name', name, 'email', email,
          'signed_up_at', signed_up_at,
          'last_seen_at', last_seen_at) AS row_data
        FROM classified
        WHERE stage = 'cadastro'
          AND signed_up_at < NOW() - INTERVAL '1 day'
        ORDER BY signed_up_at DESC LIMIT 20) q), '[]'::jsonb),
      'expired_not_renewed', COALESCE((SELECT jsonb_agg(row_data) FROM (
        SELECT jsonb_build_object('name', name, 'email', email,
          'end_date', end_date, 'last_seen_at', last_seen_at) AS row_data
        FROM classified
        WHERE stage = 'vencido'
          AND end_date >= NOW() - INTERVAL '30 days'
        ORDER BY end_date DESC LIMIT 20) q), '[]'::jsonb),
      'recent_uploaders', COALESCE((SELECT jsonb_agg(row_data) FROM (
        SELECT jsonb_build_object('name', name, 'email', email,
          'course', course, 'faculty', faculty,
          'last_seen_at', last_seen_at) AS row_data
        FROM classified
        WHERE uploaded_recently
        ORDER BY last_seen_at DESC NULLS LAST LIMIT 20) q), '[]'::jsonb)
    ),
    'students', COALESCE((SELECT jsonb_agg(row_data) FROM (
      SELECT jsonb_build_object(
        'name', name, 'email', email, 'stage', stage, 'plan', plan,
        'end_date', end_date, 'status', status,
        'signed_up_at', signed_up_at, 'last_seen_at', last_seen_at,
        'course', course, 'faculty', faculty, 'course_year', course_year,
        'origin', origin, 'uploaded', uploaded, 'invited', invited,
        'at_risk', at_risk, 'ambassador', ambassador,
        'recovered', recovered
      ) AS row_data
      FROM classified
      ORDER BY COALESCE(last_seen_at, signed_up_at) DESC
      LIMIT v_limit) q), '[]'::jsonb)
  ) INTO v_result;

  RETURN v_result;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public;

REVOKE ALL ON FUNCTION public.get_owner_crm_dashboard(INTEGER)
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_owner_crm_dashboard(INTEGER)
  TO authenticated;

NOTIFY pgrst, 'reload schema';
