-- Comunidade perguntas e respostas: missão, especialista, foguinho,
-- questão de prova anexada e correções de permissão/qualidade.
-- Só HOMOLOGAÇÃO nesta etapa. Sem IA.
-- Regras:
-- * luan é editor (app_admins) e mantém editar/excluir conteúdo alheio;
--   dono é Admin. Aluno comum só edita/exclui o próprio conteúdo.
-- * Autorresposta não rende pontos, não vira resolveu e não ganha selo.
-- * Missão: primeira resposta de colega em até 2h, com 20+ letras,
--   rende bônus de 5 pontos, no máximo 1 bônus por dia por aluno.
-- * Questão de prova anexada: enunciado/opções só para quem pode ver
--   a prova (pública, criador, equipe ou Premium). Gabarito nunca sai.

-- Papel público de equipe, sem e-mail.
CREATE OR REPLACE FUNCTION public.public_community_editor_roles(p_ids UUID[])
RETURNS TABLE(user_id UUID, role TEXT)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT a.user_id,
         CASE WHEN lower(a.email) = 'julianohs881@gmail.com' THEN 'admin' ELSE 'editor' END
  FROM public.app_admins a
  WHERE a.user_id = ANY(coalesce(p_ids, '{}'::uuid[]))
  UNION
  SELECT u.id, 'admin'
  FROM auth.users u
  WHERE u.id = ANY(coalesce(p_ids, '{}'::uuid[]))
    AND lower(coalesce(u.email, '')) = 'julianohs881@gmail.com'
$$;
REVOKE ALL ON FUNCTION public.public_community_editor_roles(UUID[]) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.public_community_editor_roles(UUID[]) TO anon, authenticated;

-- Anexo de questão de prova: só ids e título da prova na tabela.
-- Enunciado não fica copiado aqui para não vazar prova paga na leitura pública.
CREATE TABLE IF NOT EXISTS public.community_question_quiz_attachments (
  question_id UUID PRIMARY KEY REFERENCES public.community_questions(id) ON DELETE CASCADE,
  quiz_id UUID NOT NULL REFERENCES public.quizzes(id) ON DELETE CASCADE,
  quiz_question_id UUID NOT NULL REFERENCES public.questions(id) ON DELETE CASCADE,
  quiz_title TEXT NOT NULL DEFAULT '',
  attached_by UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_community_qa_attachment_quiz
  ON public.community_question_quiz_attachments(quiz_id, quiz_question_id);
ALTER TABLE public.community_question_quiz_attachments ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Anyone can view quiz attachment metadata" ON public.community_question_quiz_attachments;
CREATE POLICY "Anyone can view quiz attachment metadata"
  ON public.community_question_quiz_attachments FOR SELECT USING (true);
DROP POLICY IF EXISTS "Question author can attach quiz question" ON public.community_question_quiz_attachments;
CREATE POLICY "Question author can attach quiz question"
  ON public.community_question_quiz_attachments FOR INSERT
  WITH CHECK (
    auth.uid() = attached_by
    AND EXISTS (
      SELECT 1 FROM public.community_questions q
      WHERE q.id = question_id AND q.user_id = auth.uid()
    )
    AND EXISTS (
      SELECT 1 FROM public.questions qq
      WHERE qq.id = quiz_question_id AND qq.quiz_id = quiz_id
    )
  );
DROP POLICY IF EXISTS "Question author or team can remove quiz attachment" ON public.community_question_quiz_attachments;
CREATE POLICY "Question author or team can remove quiz attachment"
  ON public.community_question_quiz_attachments FOR DELETE
  USING (
    auth.uid() = attached_by
    OR public.is_app_admin()
    OR EXISTS (
      SELECT 1 FROM public.community_questions q
      WHERE q.id = question_id AND public.can_moderate_subject(q.subject)
    )
  );

CREATE OR REPLACE FUNCTION public.community_can_view_quiz(p_quiz_id UUID)
RETURNS BOOLEAN
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.quizzes z
    WHERE z.id = p_quiz_id
      AND (
        z.visibility = 'public'
        OR z.user_id = auth.uid()
        OR public.is_app_admin()
        OR EXISTS (
          SELECT 1 FROM public.profiles p
          WHERE p.id = auth.uid()
            AND (p.plan IN ('pro', 'assinante') OR p.manual_access = true OR p.has_access = true)
            AND (p.subscription_end_date IS NULL OR p.subscription_end_date > now())
        )
        OR EXISTS (
          SELECT 1 FROM public.community_points_redemptions r
          WHERE r.user_id = auth.uid() AND r.ends_at > now()
        )
      )
  )
$$;
REVOKE ALL ON FUNCTION public.community_can_view_quiz(UUID) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.get_community_quiz_attachment(p_question_id UUID)
RETURNS TABLE(
  quiz_id UUID,
  quiz_question_id UUID,
  quiz_title TEXT,
  subject TEXT,
  can_view_statement BOOLEAN,
  statement TEXT,
  options JSONB,
  image_url TEXT
)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT a.quiz_id,
         a.quiz_question_id,
         coalesce(nullif(a.quiz_title, ''), z.title, ''),
         coalesce(z.course, ''),
         public.community_can_view_quiz(a.quiz_id),
         CASE WHEN public.community_can_view_quiz(a.quiz_id) THEN qq.statement ELSE NULL END,
         CASE WHEN public.community_can_view_quiz(a.quiz_id) THEN to_jsonb(qq.options) ELSE NULL END,
         CASE WHEN public.community_can_view_quiz(a.quiz_id) THEN qq.image_url ELSE NULL END
  FROM public.community_question_quiz_attachments a
  JOIN public.quizzes z ON z.id = a.quiz_id
  JOIN public.questions qq ON qq.id = a.quiz_question_id AND qq.quiz_id = a.quiz_id
  WHERE a.question_id = p_question_id
$$;
REVOKE ALL ON FUNCTION public.get_community_quiz_attachment(UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_community_quiz_attachment(UUID) TO anon, authenticated;

-- Normalização, matéria canônica e duplicada exata do mesmo aluno.
CREATE OR REPLACE FUNCTION public.community_normalize_text(p_text TEXT)
RETURNS TEXT
LANGUAGE sql IMMUTABLE AS $$
  SELECT trim(regexp_replace(
    regexp_replace(
      translate(lower(coalesce(p_text, '')),
        'áàâãäéèêëíìîïóòôõöúùûüçñ',
        'aaaaaeeeeiiiiooooouuuucn'),
      '[^a-z0-9 ]', ' ', 'g'),
    '\s+', ' ', 'g'))
$$;

CREATE OR REPLACE FUNCTION public.community_question_quality_guard()
RETURNS TRIGGER
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  canonical_subject TEXT;
  canonical_course TEXT;
BEGIN
  NEW.title := trim(regexp_replace(coalesce(NEW.title, ''), '\s+', ' ', 'g'));
  NEW.body := trim(coalesce(NEW.body, ''));
  NEW.subject := trim(regexp_replace(coalesce(NEW.subject, ''), '\s+', ' ', 'g'));
  NEW.course := trim(regexp_replace(coalesce(NEW.course, ''), '\s+', ' ', 'g'));
  IF char_length(NEW.body) < 15 THEN
    RAISE EXCEPTION 'Conte um pouco mais da dúvida para a comunidade conseguir responder';
  END IF;
  SELECT q.subject INTO canonical_subject
  FROM public.community_questions q
  WHERE public.community_normalize_text(q.subject) = public.community_normalize_text(NEW.subject)
    AND q.id <> NEW.id
  ORDER BY q.created_at ASC LIMIT 1;
  IF canonical_subject IS NOT NULL THEN NEW.subject := canonical_subject; END IF;
  SELECT q.course INTO canonical_course
  FROM public.community_questions q
  WHERE public.community_normalize_text(q.course) = public.community_normalize_text(NEW.course)
    AND q.id <> NEW.id
  ORDER BY q.created_at ASC LIMIT 1;
  IF canonical_course IS NOT NULL THEN NEW.course := canonical_course; END IF;
  IF TG_OP = 'INSERT' AND EXISTS (
    SELECT 1 FROM public.community_questions q
    WHERE q.user_id = NEW.user_id
      AND public.community_normalize_text(q.body) = public.community_normalize_text(NEW.body)
  ) THEN
    RAISE EXCEPTION 'Dúvida duplicada: você já publicou essa mesma pergunta';
  END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS community_question_quality_guard_trigger ON public.community_questions;
CREATE TRIGGER community_question_quality_guard_trigger
  BEFORE INSERT OR UPDATE OF title, body, subject, course ON public.community_questions
  FOR EACH ROW EXECUTE FUNCTION public.community_question_quality_guard();


-- Especialista da matéria sem diferenciar acento, caixa ou espaço duplicado.
CREATE OR REPLACE FUNCTION public.is_specialist_of(p_subject TEXT) RETURNS BOOLEAN AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.community_specialists
    WHERE user_id = auth.uid()
      AND public.community_normalize_text(subject) = public.community_normalize_text(p_subject)
      AND public.community_normalize_text(p_subject) <> ''
  );
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public;

-- Autorresposta nunca vira solução, nem chamando a API direto.
CREATE OR REPLACE FUNCTION public.validate_accepted_answer() RETURNS TRIGGER AS $$
DECLARE
  answer_question UUID;
  answer_author UUID;
BEGIN
  IF NEW.accepted_answer_id IS NOT NULL THEN
    SELECT question_id, user_id INTO answer_question, answer_author
      FROM public.community_answers WHERE id = NEW.accepted_answer_id;
    IF answer_question IS NULL OR answer_question <> NEW.id THEN
      RAISE EXCEPTION 'A resposta aceita precisa pertencer a esta pergunta';
    END IF;
    IF answer_author = NEW.user_id THEN
      RAISE EXCEPTION 'Você não pode marcar a própria resposta como aceita';
    END IF;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public;
DROP TRIGGER IF EXISTS validate_accepted_answer_trigger ON public.community_questions;
CREATE TRIGGER validate_accepted_answer_trigger
  BEFORE INSERT OR UPDATE OF accepted_answer_id ON public.community_questions
  FOR EACH ROW EXECUTE FUNCTION public.validate_accepted_answer();

CREATE OR REPLACE FUNCTION public.create_community_question_with_attachment(
  p_title TEXT,
  p_body TEXT,
  p_subject TEXT,
  p_course TEXT,
  p_quiz_id UUID,
  p_quiz_question_id UUID
)
RETURNS UUID
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_question_id UUID;
  v_quiz_title TEXT;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'É preciso estar logado'; END IF;
  SELECT z.title INTO v_quiz_title
  FROM public.quizzes z
  JOIN public.questions qq ON qq.quiz_id = z.id
  WHERE z.id = p_quiz_id AND qq.id = p_quiz_question_id;
  IF v_quiz_title IS NULL THEN RAISE EXCEPTION 'Questão da prova não encontrada'; END IF;
  INSERT INTO public.community_questions(user_id, title, body, subject, course)
  VALUES (auth.uid(), p_title, p_body, p_subject, p_course)
  RETURNING id INTO v_question_id;
  INSERT INTO public.community_question_quiz_attachments(
    question_id, quiz_id, quiz_question_id, quiz_title, attached_by)
  VALUES (v_question_id, p_quiz_id, p_quiz_question_id, v_quiz_title, auth.uid());
  RETURN v_question_id;
END;
$$;
REVOKE ALL ON FUNCTION public.create_community_question_with_attachment(TEXT, TEXT, TEXT, TEXT, UUID, UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.create_community_question_with_attachment(TEXT, TEXT, TEXT, TEXT, UUID, UUID) TO authenticated;

-- Permissões diretas: aluno comum só mexe no próprio conteúdo.
-- Equipe/editor e especialista usam as RPCs moderate_* já existentes,
-- que validam e registram a ação em conteúdo alheio.
DROP POLICY IF EXISTS "Users can update their own questions" ON public.community_questions;
CREATE POLICY "Users can update their own questions" ON public.community_questions
  FOR UPDATE USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
DROP POLICY IF EXISTS "Users can delete their own questions" ON public.community_questions;
CREATE POLICY "Users can delete their own questions" ON public.community_questions
  FOR DELETE USING (auth.uid() = user_id);
DROP POLICY IF EXISTS "Users can update their own answers" ON public.community_answers;
CREATE POLICY "Users can update their own answers" ON public.community_answers
  FOR UPDATE USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
DROP POLICY IF EXISTS "Users can delete their own answers" ON public.community_answers;
CREATE POLICY "Users can delete their own answers" ON public.community_answers
  FOR DELETE USING (auth.uid() = user_id);

-- Voto na própria resposta não entra nem pela API.
CREATE OR REPLACE FUNCTION public.community_vote_self_guard()
RETURNS TRIGGER
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM public.community_answers a
    WHERE a.id = NEW.answer_id AND a.user_id = NEW.user_id
  ) THEN
    RAISE EXCEPTION 'Você não pode votar na própria resposta';
  END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS community_vote_self_guard_trigger ON public.community_answer_votes;
CREATE TRIGGER community_vote_self_guard_trigger
  BEFORE INSERT OR UPDATE ON public.community_answer_votes
  FOR EACH ROW EXECUTE FUNCTION public.community_vote_self_guard();

-- Missão responder rápido: novo tipo de ponto no ledger.
ALTER TABLE public.community_points_settings
  ADD COLUMN IF NOT EXISTS mission_points INTEGER NOT NULL DEFAULT 5 CHECK (mission_points >= 0),
  ADD COLUMN IF NOT EXISTS mission_window_minutes INTEGER NOT NULL DEFAULT 120 CHECK (mission_window_minutes > 0);
ALTER TABLE public.community_points_ledger
  DROP CONSTRAINT IF EXISTS community_points_ledger_kind_check;
ALTER TABLE public.community_points_ledger
  ADD CONSTRAINT community_points_ledger_kind_check
  CHECK (kind IN ('answer', 'accepted', 'trust', 'mission'));
CREATE UNIQUE INDEX IF NOT EXISTS uq_community_points_mission_answer
  ON public.community_points_ledger(answer_id, kind)
  WHERE kind = 'mission';

-- Saldo inclui missão válida, mantendo trava de palpite do duelo.
CREATE OR REPLACE FUNCTION public.community_points_balance(p_user UUID)
RETURNS INTEGER AS $$
  SELECT
    coalesce((
      SELECT sum(l.points)
      FROM public.community_points_ledger l
      JOIN public.community_answers a ON a.id = l.answer_id
      JOIN public.community_questions q ON q.id = a.question_id
      WHERE l.user_id = p_user
        AND a.user_id <> q.user_id
        AND NOT EXISTS (
          SELECT 1 FROM public.community_reports r WHERE r.answer_id = l.answer_id
        )
        AND (
          (l.kind IN ('answer', 'mission')
            AND char_length(trim(a.body)) >= (
              SELECT min_answer_chars FROM public.community_points_settings WHERE id = 1
            ))
          OR (l.kind = 'accepted' AND q.accepted_answer_id = l.answer_id)
          OR (l.kind = 'trust' AND l.source_user_id <> a.user_id AND EXISTS (
            SELECT 1 FROM public.community_answer_votes v
            WHERE v.answer_id = l.answer_id
              AND v.user_id = l.source_user_id
              AND v.trust
          ))
        )
    ), 0)
    - coalesce((
      SELECT sum(points_spent)
      FROM public.community_points_redemptions
      WHERE user_id = p_user
    ), 0)
    + coalesce((
      SELECT sum(CASE
        WHEN b.status IN ('open','lost') THEN -b.stake
        WHEN b.status = 'won' THEN b.payout_points - b.stake
        ELSE 0 END)
      FROM public.duel_point_bets b
      WHERE b.user_id = p_user
    ), 0);
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public;

CREATE OR REPLACE FUNCTION public.community_points_on_answer() RETURNS TRIGGER AS $$
DECLARE
  cfg public.community_points_settings%ROWTYPE;
  q RECORD;
  prior_answers INTEGER;
BEGIN
  SELECT * INTO cfg FROM public.community_points_settings WHERE id = 1;
  SELECT user_id, created_at INTO q FROM public.community_questions WHERE id = NEW.question_id;
  IF q.user_id IS NULL OR q.user_id = NEW.user_id THEN
    RETURN NEW;
  END IF;
  IF char_length(trim(NEW.body)) < cfg.min_answer_chars THEN
    RETURN NEW;
  END IF;
  IF EXISTS (
    SELECT 1
    FROM public.community_points_ledger l
    JOIN public.community_answers a ON a.id = l.answer_id
    WHERE l.user_id = NEW.user_id
      AND l.kind = 'answer'
      AND a.question_id = NEW.question_id
  ) THEN
    RETURN NEW;
  END IF;
  PERFORM public.award_community_points(NEW.user_id, NEW.id, 'answer', cfg.answer_points);

  -- Missão: primeira resposta de colega dentro da janela rápida.
  SELECT count(*) INTO prior_answers
  FROM public.community_answers a
  WHERE a.question_id = NEW.question_id AND a.id <> NEW.id;
  IF prior_answers = 0
     AND NEW.created_at <= q.created_at + make_interval(mins => cfg.mission_window_minutes)
     AND NOT EXISTS (
       SELECT 1 FROM public.community_points_ledger l
       WHERE l.user_id = NEW.user_id
         AND l.kind = 'mission'
         AND (l.created_at AT TIME ZONE 'America/Sao_Paulo')::date
           = (now() AT TIME ZONE 'America/Sao_Paulo')::date
     ) THEN
    PERFORM public.award_community_points(NEW.user_id, NEW.id, 'mission', cfg.mission_points);
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public;

-- Saldo com ganho da semana rotulado para a tela.
DROP FUNCTION IF EXISTS public.my_community_points();
CREATE FUNCTION public.my_community_points()
RETURNS TABLE (
  balance INTEGER,
  balance_cap INTEGER,
  redeem_cost INTEGER,
  redeem_days INTEGER,
  daily_earned INTEGER,
  daily_cap INTEGER,
  weekly_earned INTEGER,
  answer_points INTEGER,
  accepted_points INTEGER,
  trust_points INTEGER,
  access_until TIMESTAMP WITH TIME ZONE,
  is_paid_premium BOOLEAN,
  is_admin BOOLEAN
) AS $$
DECLARE
  cfg public.community_points_settings%ROWTYPE;
BEGIN
  IF auth.uid() IS NULL THEN
    RETURN;
  END IF;
  SELECT * INTO cfg FROM public.community_points_settings WHERE id = 1;
  RETURN QUERY SELECT
    greatest(public.community_points_balance(auth.uid()), 0),
    cfg.balance_cap,
    cfg.redeem_cost,
    cfg.redeem_days,
    public.community_points_daily_earned(auth.uid()),
    cfg.daily_cap,
    coalesce((
      SELECT sum(l.points)::INTEGER
      FROM public.community_points_ledger l
      JOIN public.community_answers a ON a.id = l.answer_id
      JOIN public.community_questions q ON q.id = a.question_id
      WHERE l.user_id = auth.uid()
        AND a.user_id <> q.user_id
        AND l.kind IN ('answer', 'accepted', 'trust', 'mission')
        AND l.created_at >= now() - interval '7 days'
    ), 0),
    cfg.answer_points,
    cfg.accepted_points,
    cfg.trust_points,
    (SELECT max(ends_at) FROM public.community_points_redemptions
      WHERE user_id = auth.uid() AND ends_at > now()),
    EXISTS (
      SELECT 1 FROM public.profiles p
      WHERE p.id = auth.uid()
        AND (p.plan IN ('pro', 'assinante') OR p.manual_access = true)
        AND (p.subscription_end_date IS NULL OR p.subscription_end_date > now())
    ),
    public.is_app_admin();
END;
$$ LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public;
REVOKE ALL ON FUNCTION public.my_community_points() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.my_community_points() TO authenticated;

-- Foguinho: dias seguidos ajudando colegas, autorresposta fora.
CREATE OR REPLACE FUNCTION public.community_help_streak(p_user UUID DEFAULT NULL)
RETURNS TABLE(current_streak INTEGER, helped_today BOOLEAN, helped_last_7_days INTEGER)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  WITH target AS (SELECT coalesce(p_user, auth.uid()) AS user_id),
  days AS (
    SELECT DISTINCT (a.created_at AT TIME ZONE 'America/Sao_Paulo')::date AS day
    FROM public.community_answers a
    JOIN public.community_questions q ON q.id = a.question_id, target t
    WHERE a.user_id = t.user_id AND a.user_id <> q.user_id
  ),
  numbered AS (
    SELECT day,
           row_number() OVER (ORDER BY day DESC) AS rn,
           ((now() AT TIME ZONE 'America/Sao_Paulo')::date - day) AS age
    FROM days
  )
  SELECT
    coalesce((
      SELECT count(*)::INTEGER FROM numbered n
      WHERE n.age = n.rn - 1
         OR (n.age = n.rn AND NOT EXISTS (
           SELECT 1 FROM days d
           WHERE d.day = (now() AT TIME ZONE 'America/Sao_Paulo')::date
         ))
    ), 0),
    EXISTS (
      SELECT 1 FROM days
      WHERE day = (now() AT TIME ZONE 'America/Sao_Paulo')::date
    ),
    (SELECT count(*)::INTEGER FROM days
      WHERE day > (now() AT TIME ZONE 'America/Sao_Paulo')::date - 7)
  FROM target
  WHERE target.user_id IS NOT NULL
$$;
REVOKE ALL ON FUNCTION public.community_help_streak(UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.community_help_streak(UUID) TO anon, authenticated;

-- Ranking da semana sem autorresposta, sem voto próprio e só pontos de ajuda.
CREATE OR REPLACE FUNCTION public.community_top_helpers(p_days INTEGER DEFAULT 7, p_limit INTEGER DEFAULT 10)
RETURNS TABLE(user_id UUID, name TEXT, avatar_url TEXT, answers BIGINT,
              accepted BIGINT, trust_received BIGINT, points_earned BIGINT)
LANGUAGE sql SECURITY DEFINER SET search_path = public AS $$
  WITH since AS (SELECT now() - make_interval(days => greatest(1, least(coalesce(p_days, 7), 30))) AS ts),
  ans AS (
    SELECT a.user_id, count(*) AS answers,
      count(*) FILTER (WHERE q.accepted_answer_id = a.id) AS accepted
    FROM public.community_answers a
    JOIN public.community_questions q ON q.id = a.question_id, since
    WHERE a.created_at >= since.ts AND a.user_id <> q.user_id
    GROUP BY a.user_id),
  tr AS (
    SELECT a.user_id, count(*) AS trust_received
    FROM public.community_answer_votes v
    JOIN public.community_answers a ON a.id = v.answer_id
    JOIN public.community_questions q ON q.id = a.question_id, since
    WHERE v.trust AND v.created_at >= since.ts
      AND v.user_id <> a.user_id AND a.user_id <> q.user_id
    GROUP BY a.user_id),
  pts AS (
    SELECT l.user_id, sum(l.points) AS points_earned
    FROM public.community_points_ledger l
    JOIN public.community_answers a ON a.id = l.answer_id
    JOIN public.community_questions q ON q.id = a.question_id, since
    WHERE l.created_at >= since.ts
      AND l.kind IN ('answer', 'accepted', 'trust', 'mission')
      AND a.user_id <> q.user_id
    GROUP BY l.user_id),
  ids AS (SELECT user_id FROM ans UNION SELECT user_id FROM tr UNION SELECT user_id FROM pts)
  SELECT i.user_id, coalesce(p.name,'Aluno'), p.avatar_url,
         coalesce(ans.answers,0), coalesce(ans.accepted,0),
         coalesce(tr.trust_received,0), coalesce(pts.points_earned,0)
  FROM ids i
  LEFT JOIN public.profiles p ON p.id = i.user_id
  LEFT JOIN ans ON ans.user_id = i.user_id
  LEFT JOIN tr ON tr.user_id = i.user_id
  LEFT JOIN pts ON pts.user_id = i.user_id
  ORDER BY coalesce(pts.points_earned,0) DESC, coalesce(ans.accepted,0) DESC,
           coalesce(tr.trust_received,0) DESC, coalesce(ans.answers,0) DESC
  LIMIT greatest(1, least(coalesce(p_limit, 10), 20))
$$;
REVOKE ALL ON FUNCTION public.community_top_helpers(INTEGER, INTEGER) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.community_top_helpers(INTEGER, INTEGER) TO authenticated;

NOTIFY pgrst, 'reload schema';
