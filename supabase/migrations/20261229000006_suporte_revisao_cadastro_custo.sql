-- Suporte do aluno, fila de revisao das questoes discordadas na
-- Duda, cadastro leve (curso, turma/ano, materia da prova) e
-- registro de custo de IA (pedido do Juliano em 29/12/2026).
-- Aplicar SO no Supabase de HOMOLOGACAO (ref gshegbecgsalstsebqjq),
-- depois das migrations 20261229000001 a 000005. Aditiva, sem
-- apagar dado. Producao intocada.
--
-- A) Suporte: formulario dentro do site (conta/pagamento/outro),
--    pedido registrado aqui para o Admin ver e marcar resolvido.
--    Nenhum numero ou e-mail de suporte e inventado no codigo: se
--    o Juliano quiser um canal externo, ele entra por variavel
--    (VITE_SUPPORT_EMAIL / VITE_SUPPORT_WHATSAPP_URL) sem migration.
-- B) Discordancia da Duda: ao tocar "Nao concordo, mandar pra
--    Perguntas", alem do fluxo atual (aluno confirma em Perguntas),
--    fica registrada para admin/especialista conferir e resolver.
--    Nada e publicado sozinho por esta fila.
-- C) Cadastro leve: colunas opcionais no perfil; o CRM passa a ler
--    curso/turma/materia do perfil e so cai para o quiz mais
--    recente quando o perfil esta vazio.
-- D) Custo de IA: as Edge Functions question-doubt (Duda) e
--    generate-question (geracao) registram chamada, tokens e custo
--    estimado. O preco por milhao de tokens vem de variavel do
--    servidor (AI_COST_INPUT_USD_PER_1M_TOKENS e
--    AI_COST_OUTPUT_USD_PER_1M_TOKENS); sem preco configurado o
--    custo fica 0 e o painel mostra chamadas/tokens, sem inventar
--    preco. Leitura so do dono, limite diario no front por
--    variavel. Nada disso aparece para o aluno.

-- C) Cadastro leve no perfil (tudo opcional, nada trava cadastro).
ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS course TEXT,
  ADD COLUMN IF NOT EXISTS class_year TEXT,
  ADD COLUMN IF NOT EXISTS exam_subject TEXT;

-- A) Pedidos de suporte.
CREATE TABLE IF NOT EXISTS public.support_requests (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  email TEXT NOT NULL CHECK (char_length(trim(email)) BETWEEN 5 AND 200),
  category TEXT NOT NULL DEFAULT 'outro'
    CHECK (category IN ('conta', 'pagamento', 'outro')),
  message TEXT NOT NULL CHECK (char_length(trim(message)) BETWEEN 5 AND 2000),
  status TEXT NOT NULL DEFAULT 'aberta'
    CHECK (status IN ('aberta', 'resolvida')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  resolved_at TIMESTAMPTZ,
  resolved_by UUID REFERENCES auth.users(id) ON DELETE SET NULL
);
CREATE INDEX IF NOT EXISTS idx_support_requests_open
  ON public.support_requests (status, created_at DESC);
ALTER TABLE public.support_requests ENABLE ROW LEVEL SECURITY;
-- Sem policy direta: so as RPCs SECURITY DEFINER abaixo.

CREATE OR REPLACE FUNCTION public.create_support_request(
  p_category TEXT,
  p_message TEXT,
  p_email TEXT DEFAULT NULL
) RETURNS UUID
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_email TEXT := lower(trim(COALESCE(
    NULLIF(auth.jwt() ->> 'email', ''), p_email, '')));
  v_category TEXT := CASE WHEN p_category IN ('conta', 'pagamento')
                          THEN p_category ELSE 'outro' END;
  v_message TEXT := trim(COALESCE(p_message, ''));
  v_recent INTEGER;
  v_id UUID;
BEGIN
  IF v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' THEN
    RAISE EXCEPTION 'Informe um e-mail valido para a gente responder.';
  END IF;
  IF char_length(v_message) < 5 THEN
    RAISE EXCEPTION 'Conta um pouquinho mais o que aconteceu.';
  END IF;
  -- Freio simples contra spam: no maximo 5 pedidos por hora
  -- pelo mesmo e-mail.
  SELECT COUNT(*) INTO v_recent FROM public.support_requests
   WHERE email = v_email AND created_at > now() - INTERVAL '1 hour';
  IF v_recent >= 5 THEN
    RAISE EXCEPTION 'Ja recebemos seus pedidos. Aguarda um pouco que a gente responde.';
  END IF;
  INSERT INTO public.support_requests (user_id, email, category, message)
  VALUES (auth.uid(), v_email, v_category, left(v_message, 2000))
  RETURNING id INTO v_id;
  RETURN v_id;
END $$;
REVOKE ALL ON FUNCTION public.create_support_request(TEXT, TEXT, TEXT)
  FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.create_support_request(TEXT, TEXT, TEXT)
  TO anon, authenticated;

CREATE OR REPLACE FUNCTION public.get_admin_support_queue()
RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_result JSONB;
BEGIN
  IF NOT public.is_app_admin() THEN
    RAISE EXCEPTION 'Acesso restrito ao Admin do Passei Facil';
  END IF;
  SELECT jsonb_build_object(
    'open_count', (SELECT COUNT(*) FROM public.support_requests
                    WHERE status = 'aberta'),
    'requests', COALESCE((SELECT jsonb_agg(row_data) FROM (
      SELECT jsonb_build_object(
        'id', s.id, 'email', s.email, 'category', s.category,
        'message', s.message, 'status', s.status,
        'created_at', s.created_at,
        'name', COALESCE(NULLIF(trim(p.name), ''), '')
      ) AS row_data
      FROM public.support_requests s
      LEFT JOIN public.profiles p ON p.id = s.user_id
      WHERE s.status = 'aberta'
      ORDER BY s.created_at DESC LIMIT 50) q), '[]'::jsonb)
  ) INTO v_result;
  RETURN v_result;
END $$;
REVOKE ALL ON FUNCTION public.get_admin_support_queue() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_admin_support_queue() TO authenticated;

CREATE OR REPLACE FUNCTION public.resolve_support_request(p_id UUID)
RETURNS BOOLEAN
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT public.is_app_admin() THEN
    RAISE EXCEPTION 'Acesso restrito ao Admin do Passei Facil';
  END IF;
  UPDATE public.support_requests
     SET status = 'resolvida', resolved_at = now(),
         resolved_by = auth.uid()
   WHERE id = p_id AND status = 'aberta';
  RETURN FOUND;
END $$;
REVOKE ALL ON FUNCTION public.resolve_support_request(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.resolve_support_request(UUID)
  TO authenticated;

-- B) Fila de revisao das questoes discordadas na Duda.
CREATE TABLE IF NOT EXISTS public.question_disputes (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  question_id UUID NOT NULL,
  quiz_id UUID,
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  selected_index INTEGER NOT NULL CHECK (selected_index >= 0),
  doubt TEXT NOT NULL DEFAULT '' CHECK (char_length(doubt) <= 500),
  subject TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'pendente'
    CHECK (status IN ('pendente', 'resolvida')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  resolved_at TIMESTAMPTZ,
  resolved_by UUID REFERENCES auth.users(id) ON DELETE SET NULL
);
-- Mesmo aluno discordando da mesma questao de novo so atualiza a
-- pendente, sem duplicar a fila.
CREATE UNIQUE INDEX IF NOT EXISTS idx_question_disputes_pending_unique
  ON public.question_disputes (user_id, question_id)
  WHERE status = 'pendente';
CREATE INDEX IF NOT EXISTS idx_question_disputes_pending
  ON public.question_disputes (status, created_at DESC);
ALTER TABLE public.question_disputes ENABLE ROW LEVEL SECURITY;
-- Sem policy direta: so as RPCs SECURITY DEFINER abaixo.

CREATE OR REPLACE FUNCTION public.report_question_dispute(
  p_question_id UUID,
  p_quiz_id UUID,
  p_selected_index INTEGER,
  p_doubt TEXT DEFAULT '',
  p_subject TEXT DEFAULT ''
) RETURNS UUID
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_id UUID;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'login necessario'; END IF;
  IF p_question_id IS NULL OR COALESCE(p_selected_index, -1) < 0 THEN
    RAISE EXCEPTION 'Questao invalida.';
  END IF;
  INSERT INTO public.question_disputes
    (question_id, quiz_id, user_id, selected_index, doubt, subject)
  VALUES (p_question_id, p_quiz_id, auth.uid(), p_selected_index,
          left(trim(COALESCE(p_doubt, '')), 500),
          left(trim(COALESCE(p_subject, '')), 200))
  ON CONFLICT (user_id, question_id) WHERE status = 'pendente'
  DO UPDATE SET selected_index = EXCLUDED.selected_index,
                doubt = EXCLUDED.doubt,
                subject = EXCLUDED.subject,
                quiz_id = EXCLUDED.quiz_id,
                created_at = now()
  RETURNING id INTO v_id;
  RETURN v_id;
END $$;
REVOKE ALL ON FUNCTION public.report_question_dispute(UUID, UUID, INTEGER, TEXT, TEXT)
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.report_question_dispute(UUID, UUID, INTEGER, TEXT, TEXT)
  TO authenticated;

-- Admin ve tudo; especialista ve so a materia dele
-- (community_specialists.subject, sem diferenciar caixa/espacos).
CREATE OR REPLACE FUNCTION public.can_review_dispute(p_subject TEXT)
RETURNS BOOLEAN
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT public.is_app_admin() OR EXISTS (
    SELECT 1 FROM public.community_specialists cs
     WHERE cs.user_id = auth.uid()
       AND lower(trim(cs.subject)) = lower(trim(COALESCE(p_subject, '')))
       AND trim(COALESCE(p_subject, '')) <> ''
  );
$$;
REVOKE ALL ON FUNCTION public.can_review_dispute(TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.can_review_dispute(TEXT) TO authenticated;

CREATE OR REPLACE FUNCTION public.get_admin_dispute_queue()
RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_result JSONB;
BEGIN
  IF NOT (public.is_app_admin() OR EXISTS (
    SELECT 1 FROM public.community_specialists
     WHERE user_id = auth.uid())) THEN
    RAISE EXCEPTION 'Acesso restrito ao Admin e aos especialistas';
  END IF;
  SELECT jsonb_build_object(
    'pending_count', (SELECT COUNT(*) FROM public.question_disputes d
                       WHERE d.status = 'pendente'
                         AND public.can_review_dispute(d.subject)),
    'disputes', COALESCE((SELECT jsonb_agg(row_data) FROM (
      SELECT jsonb_build_object(
        'id', d.id, 'question_id', d.question_id,
        'quiz_id', d.quiz_id, 'quiz_title', COALESCE(qz.title, ''),
        'subject', d.subject, 'selected_index', d.selected_index,
        'doubt', d.doubt, 'created_at', d.created_at,
        'student_name', COALESCE(NULLIF(trim(p.name), ''), 'Aluno'),
        'student_email', COALESCE(u.email::text, ''),
        'statement', COALESCE(q.statement, ''),
        'options', to_jsonb(COALESCE(q.options, ARRAY[]::TEXT[])),
        'correct_index', q.correct_index
      ) AS row_data
      FROM public.question_disputes d
      LEFT JOIN public.questions q ON q.id = d.question_id
      LEFT JOIN public.quizzes qz ON qz.id = d.quiz_id
      LEFT JOIN public.profiles p ON p.id = d.user_id
      LEFT JOIN auth.users u ON u.id = d.user_id
      WHERE d.status = 'pendente'
        AND public.can_review_dispute(d.subject)
      ORDER BY d.created_at DESC LIMIT 50) q2), '[]'::jsonb)
  ) INTO v_result;
  RETURN v_result;
END $$;
REVOKE ALL ON FUNCTION public.get_admin_dispute_queue() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_admin_dispute_queue() TO authenticated;

CREATE OR REPLACE FUNCTION public.resolve_question_dispute(p_id UUID)
RETURNS BOOLEAN
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_subject TEXT;
BEGIN
  SELECT subject INTO v_subject FROM public.question_disputes
   WHERE id = p_id AND status = 'pendente';
  IF v_subject IS NULL THEN RETURN false; END IF;
  IF NOT public.can_review_dispute(v_subject) THEN
    RAISE EXCEPTION 'Acesso restrito ao Admin e aos especialistas';
  END IF;
  UPDATE public.question_disputes
     SET status = 'resolvida', resolved_at = now(),
         resolved_by = auth.uid()
   WHERE id = p_id AND status = 'pendente';
  RETURN FOUND;
END $$;
REVOKE ALL ON FUNCTION public.resolve_question_dispute(UUID)
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.resolve_question_dispute(UUID)
  TO authenticated;

-- D) Registro de uso/custo de IA. Escrita so pelas Edge Functions
-- com service role; leitura so do dono pela RPC abaixo.
CREATE TABLE IF NOT EXISTS public.ai_usage_log (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  source TEXT NOT NULL CHECK (source IN ('duda', 'geracao')),
  model TEXT NOT NULL DEFAULT '',
  prompt_tokens INTEGER NOT NULL DEFAULT 0 CHECK (prompt_tokens >= 0),
  completion_tokens INTEGER NOT NULL DEFAULT 0
    CHECK (completion_tokens >= 0),
  estimated_cost_usd NUMERIC(12, 6) NOT NULL DEFAULT 0
    CHECK (estimated_cost_usd >= 0),
  cached BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_ai_usage_log_created
  ON public.ai_usage_log (created_at DESC, source);
ALTER TABLE public.ai_usage_log ENABLE ROW LEVEL SECURITY;
-- Sem policy direta: service role grava, dono le pela RPC.

CREATE OR REPLACE FUNCTION public.get_owner_ai_cost(
  p_days INTEGER DEFAULT 14
) RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_days INTEGER := LEAST(60, GREATEST(1, COALESCE(p_days, 14)));
  v_result JSONB;
BEGIN
  IF NOT public.is_app_owner() THEN
    RAISE EXCEPTION 'Acesso restrito ao dono do Passei Facil';
  END IF;
  WITH daily AS (
    SELECT (created_at AT TIME ZONE 'America/Sao_Paulo')::date AS day,
           source,
           COUNT(*) FILTER (WHERE NOT cached) AS calls,
           COUNT(*) FILTER (WHERE cached) AS cached_calls,
           COALESCE(SUM(prompt_tokens + completion_tokens), 0) AS tokens,
           COALESCE(SUM(estimated_cost_usd), 0) AS cost_usd
      FROM public.ai_usage_log
     WHERE created_at >= (now() AT TIME ZONE 'America/Sao_Paulo')::date
                         - (v_days - 1)
     GROUP BY 1, 2
  )
  SELECT jsonb_build_object(
    'generated_at', now(),
    'today', COALESCE((SELECT jsonb_build_object(
        'calls', COALESCE(SUM(calls), 0),
        'cached_calls', COALESCE(SUM(cached_calls), 0),
        'tokens', COALESCE(SUM(tokens), 0),
        'cost_usd', COALESCE(SUM(cost_usd), 0))
      FROM daily
      WHERE day = (now() AT TIME ZONE 'America/Sao_Paulo')::date),
      jsonb_build_object('calls', 0, 'cached_calls', 0,
                         'tokens', 0, 'cost_usd', 0)),
    'days', COALESCE((SELECT jsonb_agg(row_data ORDER BY day DESC, source)
      FROM (
        SELECT day, source, jsonb_build_object(
          'day', day, 'source', source, 'calls', calls,
          'cached_calls', cached_calls, 'tokens', tokens,
          'cost_usd', cost_usd) AS row_data
        FROM daily) q), '[]'::jsonb)
  ) INTO v_result;
  RETURN v_result;
END $$;
REVOKE ALL ON FUNCTION public.get_owner_ai_cost(INTEGER) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_owner_ai_cost(INTEGER)
  TO authenticated;

NOTIFY pgrst, 'reload schema';

-- C) CRM le o cadastro leve do perfil (curso, turma/ano e materia
-- da prova); sem perfil preenchido, continua valendo o quiz mais
-- recente, como antes. Mesma funcao da migration 000005, so com
-- essa leitura a mais.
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
      COALESCE(NULLIF(trim(p.course), ''),
        (SELECT q.course FROM public.quizzes q WHERE q.user_id = p.id
          ORDER BY q.created_at DESC LIMIT 1)) AS course,
      (SELECT q.faculty FROM public.quizzes q WHERE q.user_id = p.id
        ORDER BY q.created_at DESC LIMIT 1) AS faculty,
      COALESCE(NULLIF(trim(p.class_year), ''),
        (SELECT q.course_year FROM public.quizzes q WHERE q.user_id = p.id
          ORDER BY q.created_at DESC LIMIT 1)) AS course_year,
      NULLIF(trim(p.exam_subject), '') AS exam_subject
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
        'exam_subject', exam_subject,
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
