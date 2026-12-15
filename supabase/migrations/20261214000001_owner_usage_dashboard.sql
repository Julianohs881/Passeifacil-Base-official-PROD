-- Painel de uso do Passei Fácil, somente para o dono.
--
-- Registra metadados leves de uso a partir da implantação: sessões com
-- presença enquanto a aba está visível, áreas abertas, uso de IA e questões
-- de prova respondidas. Perguntas, respostas da Comunidade e atividades
-- enviadas são lidas das tabelas que já existem, sem duplicar contagem.
-- Privacidade: nunca grava senha nem texto digitado, pergunta, resposta ou
-- conteúdo de atividade. Só usuário, área, tipo de ação, horário e, quando
-- for prova, o identificador da prova. Eventos e sessões brutos ficam por
-- 180 dias; a limpeza roda de forma oportunista no batimento de presença e
-- ao abrir o painel.
-- Segurança: as tabelas não têm leitura nem escrita direta. O aluno só chama
-- as funções de registro da própria sessão e o painel só responde para
-- is_app_owner(), ou seja, nem outro administrador vê estes dados.

CREATE TABLE IF NOT EXISTS public.app_usage_sessions (
  id UUID PRIMARY KEY,
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  started_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW(),
  last_seen_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW(),
  current_area TEXT NOT NULL DEFAULT 'inicio'
    CHECK (current_area IN (
      'inicio', 'meus_quizzes', 'provas', 'atividades', 'comunidade',
      'criar_quiz', 'perfil', 'assinatura', 'admin', 'outra'
    )),
  visible_seconds BIGINT NOT NULL DEFAULT 0 CHECK (visible_seconds >= 0),
  heartbeat_count BIGINT NOT NULL DEFAULT 1 CHECK (heartbeat_count > 0)
);

CREATE TABLE IF NOT EXISTS public.app_usage_events (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  session_id UUID REFERENCES public.app_usage_sessions(id) ON DELETE SET NULL,
  event_type TEXT NOT NULL CHECK (event_type IN (
    'opened_area', 'used_ai', 'answered_quiz_question'
  )),
  area TEXT NOT NULL CHECK (area IN (
    'inicio', 'meus_quizzes', 'provas', 'atividades', 'comunidade',
    'criar_quiz', 'perfil', 'assinatura', 'admin', 'outra'
  )),
  quiz_id UUID REFERENCES public.quizzes(id) ON DELETE SET NULL,
  quantity INTEGER NOT NULL DEFAULT 1 CHECK (quantity BETWEEN 1 AND 200),
  created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_app_usage_sessions_user_started
  ON public.app_usage_sessions(user_id, started_at DESC);
CREATE INDEX IF NOT EXISTS idx_app_usage_sessions_last_seen
  ON public.app_usage_sessions(last_seen_at DESC);
CREATE INDEX IF NOT EXISTS idx_app_usage_events_created
  ON public.app_usage_events(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_app_usage_events_user_created
  ON public.app_usage_events(user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_app_usage_events_quiz_created
  ON public.app_usage_events(quiz_id, created_at DESC)
  WHERE quiz_id IS NOT NULL;

ALTER TABLE public.app_usage_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.app_usage_events ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.app_usage_sessions FROM PUBLIC, anon, authenticated;
REVOKE ALL ON public.app_usage_events FROM PUBLIC, anon, authenticated;

-- Batimento de presença. O cliente chama a cada 30 segundos somente com a
-- aba visível. O tempo é calculado no banco a partir do batimento anterior,
-- com teto por intervalo, para aba esquecida ou relógio do aparelho não
-- inflarem o tempo de uso.
CREATE OR REPLACE FUNCTION public.record_app_usage_heartbeat(
  p_session_id UUID,
  p_area TEXT
) RETURNS VOID AS $$
DECLARE
  v_user_id UUID := auth.uid();
  v_area TEXT := CASE
    WHEN p_area IN (
      'inicio', 'meus_quizzes', 'provas', 'atividades', 'comunidade',
      'criar_quiz', 'perfil', 'assinatura', 'admin', 'outra'
    ) THEN p_area
    ELSE 'outra'
  END;
  v_existing_user UUID;
BEGIN
  IF v_user_id IS NULL OR p_session_id IS NULL THEN
    RETURN;
  END IF;

  SELECT user_id INTO v_existing_user
  FROM public.app_usage_sessions
  WHERE id = p_session_id;

  IF v_existing_user IS NOT NULL AND v_existing_user <> v_user_id THEN
    RAISE EXCEPTION 'Sessão de uso pertence a outro usuário';
  END IF;

  INSERT INTO public.app_usage_sessions (
    id, user_id, started_at, last_seen_at, current_area,
    visible_seconds, heartbeat_count
  ) VALUES (
    p_session_id, v_user_id, NOW(), NOW(), v_area, 0, 1
  )
  ON CONFLICT (id) DO UPDATE SET
    visible_seconds = public.app_usage_sessions.visible_seconds + CASE
      WHEN NOW() - public.app_usage_sessions.last_seen_at
        BETWEEN INTERVAL '1 second' AND INTERVAL '120 seconds'
      THEN LEAST(
        45,
        GREATEST(
          0,
          FLOOR(EXTRACT(EPOCH FROM (
            NOW() - public.app_usage_sessions.last_seen_at
          )))::BIGINT
        )
      )
      ELSE 0
    END,
    last_seen_at = NOW(),
    current_area = EXCLUDED.current_area,
    heartbeat_count = public.app_usage_sessions.heartbeat_count + 1
  WHERE public.app_usage_sessions.user_id = v_user_id;

  -- Retenção dos dados brutos: 180 dias. A limpeza é rara e oportunista
  -- para não pesar em cada batimento.
  IF random() < 0.002 THEN
    DELETE FROM public.app_usage_events
    WHERE created_at < NOW() - INTERVAL '180 days';
    DELETE FROM public.app_usage_sessions
    WHERE last_seen_at < NOW() - INTERVAL '180 days';
  END IF;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public;

-- Eventos leves. Abertura da mesma área é deduplicada por 10 segundos para
-- recarregar a página ou trocar de aba rápido não virar uso inflado.
CREATE OR REPLACE FUNCTION public.record_app_usage_event(
  p_session_id UUID,
  p_event_type TEXT,
  p_area TEXT,
  p_quiz_id UUID DEFAULT NULL,
  p_quantity INTEGER DEFAULT 1
) RETURNS VOID AS $$
DECLARE
  v_user_id UUID := auth.uid();
  v_area TEXT := CASE
    WHEN p_area IN (
      'inicio', 'meus_quizzes', 'provas', 'atividades', 'comunidade',
      'criar_quiz', 'perfil', 'assinatura', 'admin', 'outra'
    ) THEN p_area
    ELSE 'outra'
  END;
  v_quantity INTEGER := LEAST(200, GREATEST(1, COALESCE(p_quantity, 1)));
BEGIN
  IF v_user_id IS NULL THEN
    RETURN;
  END IF;

  IF p_event_type NOT IN ('opened_area', 'used_ai', 'answered_quiz_question') THEN
    RETURN;
  END IF;

  IF p_session_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.app_usage_sessions
    WHERE id = p_session_id AND user_id = v_user_id
  ) THEN
    p_session_id := NULL;
  END IF;

  IF p_quiz_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.quizzes WHERE id = p_quiz_id
  ) THEN
    p_quiz_id := NULL;
  END IF;

  IF p_event_type = 'opened_area' AND EXISTS (
    SELECT 1
    FROM public.app_usage_events
    WHERE user_id = v_user_id
      AND event_type = 'opened_area'
      AND area = v_area
      AND quiz_id IS NOT DISTINCT FROM p_quiz_id
      AND created_at > NOW() - INTERVAL '10 seconds'
  ) THEN
    RETURN;
  END IF;

  INSERT INTO public.app_usage_events (
    user_id, session_id, event_type, area, quiz_id, quantity
  ) VALUES (
    v_user_id, p_session_id, p_event_type, v_area, p_quiz_id, v_quantity
  );
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public;

-- Painel completo em uma chamada. Somente o dono, nem outro admin.
CREATE OR REPLACE FUNCTION public.get_owner_usage_dashboard(
  p_days INTEGER DEFAULT 30
) RETURNS JSONB AS $$
DECLARE
  v_days INTEGER := CASE WHEN p_days = 7 THEN 7 ELSE 30 END;
  v_today_start TIMESTAMP WITH TIME ZONE :=
    (date_trunc('day', NOW() AT TIME ZONE 'America/Sao_Paulo')
      AT TIME ZONE 'America/Sao_Paulo');
  v_period_start TIMESTAMP WITH TIME ZONE :=
    v_today_start - ((v_days - 1) || ' days')::INTERVAL;
  v_result JSONB;
BEGIN
  IF NOT is_app_owner() THEN
    RAISE EXCEPTION 'Acesso restrito ao dono do Passei Fácil';
  END IF;

  DELETE FROM public.app_usage_events
  WHERE created_at < NOW() - INTERVAL '180 days';
  DELETE FROM public.app_usage_sessions
  WHERE last_seen_at < NOW() - INTERVAL '180 days';

  WITH today_sessions AS (
    SELECT
      s.user_id,
      MIN(s.started_at) AS first_seen_at,
      MAX(s.last_seen_at) AS last_seen_at,
      SUM(
        CASE
          WHEN s.started_at >= v_today_start THEN s.visible_seconds
          ELSE LEAST(
            s.visible_seconds,
            GREATEST(0, FLOOR(EXTRACT(EPOCH FROM (
              s.last_seen_at - v_today_start
            )))::BIGINT)
          )
        END
      )::BIGINT AS seconds,
      COUNT(*)::INTEGER AS sessions,
      BOOL_OR(s.last_seen_at > NOW() - INTERVAL '90 seconds') AS online
    FROM public.app_usage_sessions s
    WHERE s.last_seen_at >= v_today_start
    GROUP BY s.user_id
  ),
  today_events AS (
    SELECT
      e.user_id,
      MIN(e.created_at) AS first_event_at,
      MAX(e.created_at) AS last_event_at,
      COUNT(*) FILTER (
        WHERE e.event_type = 'opened_area' AND e.area = 'provas'
      )::INTEGER AS opened_provas,
      COUNT(*) FILTER (
        WHERE e.event_type = 'opened_area' AND e.area = 'atividades'
      )::INTEGER AS opened_atividades,
      COUNT(*) FILTER (
        WHERE e.event_type = 'opened_area' AND e.area = 'comunidade'
      )::INTEGER AS opened_comunidade,
      COUNT(*) FILTER (
        WHERE e.event_type = 'opened_area' AND e.area = 'meus_quizzes'
      )::INTEGER AS opened_meus_quizzes,
      COALESCE(SUM(e.quantity) FILTER (
        WHERE e.event_type = 'used_ai'
      ), 0)::INTEGER AS ai_questions,
      COALESCE(SUM(e.quantity) FILTER (
        WHERE e.event_type = 'answered_quiz_question'
      ), 0)::INTEGER AS quiz_answers,
      ARRAY_AGG(DISTINCT e.area) FILTER (
        WHERE e.event_type = 'opened_area'
      ) AS areas
    FROM public.app_usage_events e
    WHERE e.created_at >= v_today_start
    GROUP BY e.user_id
  ),
  today_actions AS (
    SELECT
      a.user_id,
      MIN(a.created_at) AS first_action_at,
      MAX(a.created_at) AS last_action_at,
      COUNT(*) FILTER (WHERE a.kind = 'question')::INTEGER AS questions_asked,
      COUNT(*) FILTER (WHERE a.kind = 'answer')::INTEGER AS community_answers,
      COUNT(*) FILTER (WHERE a.kind = 'activity')::INTEGER AS activities_uploaded
    FROM (
      SELECT user_id, created_at, 'question' AS kind
      FROM public.community_questions
      WHERE created_at >= v_today_start
      UNION ALL
      SELECT user_id, created_at, 'answer' AS kind
      FROM public.community_answers
      WHERE created_at >= v_today_start
      UNION ALL
      SELECT user_id, created_at, 'activity' AS kind
      FROM public.activities
      WHERE created_at >= v_today_start
    ) a
    GROUP BY a.user_id
  ),
  today_people AS (
    SELECT user_id FROM today_sessions
    UNION
    SELECT user_id FROM today_events
    UNION
    SELECT user_id FROM today_actions
  ),
  today_users AS (
    SELECT COALESCE(jsonb_agg(row_data ORDER BY last_seen_sort DESC), '[]'::jsonb)
        AS data,
      COUNT(*)::INTEGER AS people,
      COALESCE(SUM(seconds), 0)::BIGINT AS total_seconds
    FROM (
      SELECT
        jsonb_build_object(
          'user_id', tp.user_id,
          'name', COALESCE(NULLIF(trim(p.name), ''), 'Aluno sem nome'),
          'email', COALESCE(u.email::text, ''),
          'avatar_url', p.avatar_url,
          'plan', COALESCE(p.plan, 'gratuito'),
          'first_seen_at', LEAST(
            COALESCE(ts.first_seen_at, 'infinity'::timestamptz),
            COALESCE(te.first_event_at, 'infinity'::timestamptz),
            COALESCE(ta.first_action_at, 'infinity'::timestamptz)
          ),
          'last_seen_at', GREATEST(
            COALESCE(ts.last_seen_at, '-infinity'::timestamptz),
            COALESCE(te.last_event_at, '-infinity'::timestamptz),
            COALESCE(ta.last_action_at, '-infinity'::timestamptz)
          ),
          'seconds', COALESCE(ts.seconds, 0),
          'sessions', COALESCE(ts.sessions, 0),
          'online', COALESCE(ts.online, FALSE),
          'areas', COALESCE(to_jsonb(te.areas), '[]'::jsonb),
          'opened_provas', COALESCE(te.opened_provas, 0),
          'opened_atividades', COALESCE(te.opened_atividades, 0),
          'opened_comunidade', COALESCE(te.opened_comunidade, 0),
          'opened_meus_quizzes', COALESCE(te.opened_meus_quizzes, 0),
          'questions_asked', COALESCE(ta.questions_asked, 0),
          'community_answers', COALESCE(ta.community_answers, 0),
          'quiz_answers', COALESCE(te.quiz_answers, 0),
          'activities_uploaded', COALESCE(ta.activities_uploaded, 0),
          'ai_questions', COALESCE(te.ai_questions, 0)
        ) AS row_data,
        GREATEST(
          COALESCE(ts.last_seen_at, '-infinity'::timestamptz),
          COALESCE(te.last_event_at, '-infinity'::timestamptz),
          COALESCE(ta.last_action_at, '-infinity'::timestamptz)
        ) AS last_seen_sort,
        COALESCE(ts.seconds, 0) AS seconds
      FROM today_people tp
      LEFT JOIN public.profiles p ON p.id = tp.user_id
      LEFT JOIN auth.users u ON u.id = tp.user_id
      LEFT JOIN today_sessions ts ON ts.user_id = tp.user_id
      LEFT JOIN today_events te ON te.user_id = tp.user_id
      LEFT JOIN today_actions ta ON ta.user_id = tp.user_id
    ) rows_today
  ),
  days AS (
    SELECT generate_series(
      (v_period_start AT TIME ZONE 'America/Sao_Paulo')::date,
      (NOW() AT TIME ZONE 'America/Sao_Paulo')::date,
      INTERVAL '1 day'
    )::date AS day
  ),
  series AS (
    SELECT COALESCE(jsonb_agg(
      jsonb_build_object(
        'date', d.day,
        'users', COALESCE(s.users, 0),
        'sessions', COALESCE(s.sessions, 0),
        'seconds', COALESCE(s.seconds, 0)
      ) ORDER BY d.day
    ), '[]'::jsonb) AS data
    FROM days d
    LEFT JOIN (
      SELECT
        (started_at AT TIME ZONE 'America/Sao_Paulo')::date AS day,
        COUNT(DISTINCT user_id)::INTEGER AS users,
        COUNT(*)::INTEGER AS sessions,
        SUM(visible_seconds)::BIGINT AS seconds
      FROM public.app_usage_sessions
      WHERE started_at >= v_period_start
      GROUP BY 1
    ) s ON s.day = d.day
  ),
  top_subjects AS (
    SELECT COALESCE(jsonb_agg(row_data ORDER BY total DESC, subject), '[]'::jsonb)
        AS data
    FROM (
      SELECT
        subject,
        SUM(total)::INTEGER AS total,
        jsonb_build_object('subject', subject, 'count', SUM(total)) AS row_data
      FROM (
        SELECT trim(subject) AS subject, COUNT(*)::INTEGER AS total
        FROM public.community_questions
        WHERE created_at >= v_period_start AND trim(subject) <> ''
        GROUP BY trim(subject)
        UNION ALL
        SELECT trim(subject) AS subject, COUNT(*)::INTEGER AS total
        FROM public.activities
        WHERE created_at >= v_period_start AND trim(subject) <> ''
        GROUP BY trim(subject)
        UNION ALL
        SELECT trim(q.course) AS subject, COUNT(*)::INTEGER AS total
        FROM public.app_usage_events e
        JOIN public.quizzes q ON q.id = e.quiz_id
        WHERE e.created_at >= v_period_start
          AND e.event_type = 'opened_area'
          AND q.course IS NOT NULL
          AND trim(q.course) <> ''
        GROUP BY trim(q.course)
      ) signals
      GROUP BY subject
      ORDER BY SUM(total) DESC, subject
      LIMIT 8
    ) ranked
  ),
  top_quizzes AS (
    SELECT COALESCE(jsonb_agg(row_data ORDER BY opens DESC, title), '[]'::jsonb)
        AS data
    FROM (
      SELECT
        q.title,
        COUNT(*)::INTEGER AS opens,
        jsonb_build_object(
          'quiz_id', q.id,
          'title', q.title,
          'course', q.course,
          'opens', COUNT(*),
          'users', COUNT(DISTINCT e.user_id)
        ) AS row_data
      FROM public.app_usage_events e
      JOIN public.quizzes q ON q.id = e.quiz_id
      WHERE e.created_at >= v_period_start
        AND e.event_type = 'opened_area'
        AND e.area = 'provas'
      GROUP BY q.id, q.title, q.course
      ORDER BY COUNT(*) DESC, q.title
      LIMIT 8
    ) ranked
  )
  SELECT jsonb_build_object(
    'generated_at', NOW(),
    'days', v_days,
    'tracking_started_at', (
      SELECT MIN(started_at) FROM public.app_usage_sessions
    ),
    'totals', jsonb_build_object(
      'students', (SELECT COUNT(*) FROM public.profiles),
      'active_subscribers', (
        SELECT COUNT(*)
        FROM public.profiles
        WHERE (plan IN ('pro', 'assinante') OR manual_access = TRUE)
          AND (
            subscription_end_date IS NULL
            OR subscription_end_date > NOW()
          )
      ),
      'new_today', (
        SELECT COUNT(*) FROM public.profiles
        WHERE created_at >= v_today_start
      ),
      'online_now', (
        SELECT COUNT(DISTINCT user_id)
        FROM public.app_usage_sessions
        WHERE last_seen_at > NOW() - INTERVAL '90 seconds'
      ),
      'entered_today', (SELECT people FROM today_users),
      'total_seconds_today', (SELECT total_seconds FROM today_users)
    ),
    'today_users', (SELECT data FROM today_users),
    'series', (SELECT data FROM series),
    'top_subjects', (SELECT data FROM top_subjects),
    'top_quizzes', (SELECT data FROM top_quizzes)
  ) INTO v_result;
  RETURN v_result;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public;

REVOKE ALL ON FUNCTION public.record_app_usage_heartbeat(UUID, TEXT)
  FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.record_app_usage_event(UUID, TEXT, TEXT, UUID, INTEGER)
  FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.get_owner_usage_dashboard(INTEGER)
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.record_app_usage_heartbeat(UUID, TEXT)
  TO authenticated;
GRANT EXECUTE ON FUNCTION public.record_app_usage_event(UUID, TEXT, TEXT, UUID, INTEGER)
  TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_owner_usage_dashboard(INTEGER)
  TO authenticated;

NOTIFY pgrst, 'reload schema';
