-- Pontos da Comunidade: responder ajuda o colega e junta pontos para
-- liberar 1 dia de acesso integral a Provas e Atividades, como Premium temporário.
-- Migration aditiva, só HOMOLOGAÇÃO nesta etapa.
--
-- Equilíbrio inicial, fácil de ajustar na tabela de configurações:
-- responder 5, resolveu a dúvida +15, cada Confio +2 até 10 por resposta,
-- teto de 25 pontos ganhos por dia, saldo máximo 150 e troca de
-- 150 pontos por 1 dia. Conta: 30 respostas comuns, ou umas 8 respostas
-- que resolveram a dúvida, liberam um dia integral. O teto diário faz a
-- troca levar pelo menos 6 dias, sem virar farm de um dia só.
--
-- Segurança: saldo e trocas ficam em tabelas sem escrita direta do
-- aluno. Pontos nascem só de gatilhos no banco quando a resposta, a
-- marcação de resolveu ou o voto Confio acontecem de verdade. Trocar
-- passa por função que confere saldo, assinatura e administrador.

CREATE TABLE IF NOT EXISTS community_points_settings (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  answer_points INTEGER NOT NULL DEFAULT 5 CHECK (answer_points >= 0),
  accepted_points INTEGER NOT NULL DEFAULT 15 CHECK (accepted_points >= 0),
  trust_points INTEGER NOT NULL DEFAULT 2 CHECK (trust_points >= 0),
  trust_cap_per_answer INTEGER NOT NULL DEFAULT 10 CHECK (trust_cap_per_answer >= 0),
  daily_cap INTEGER NOT NULL DEFAULT 25 CHECK (daily_cap > 0),
  balance_cap INTEGER NOT NULL DEFAULT 150 CHECK (balance_cap > 0),
  redeem_cost INTEGER NOT NULL DEFAULT 150 CHECK (redeem_cost > 0),
  redeem_days INTEGER NOT NULL DEFAULT 1 CHECK (redeem_days > 0),
  min_answer_chars INTEGER NOT NULL DEFAULT 20 CHECK (min_answer_chars >= 0)
);
INSERT INTO community_points_settings (id) VALUES (1)
  ON CONFLICT (id) DO NOTHING;

CREATE TABLE IF NOT EXISTS community_points_ledger (
  id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  answer_id UUID NOT NULL REFERENCES community_answers(id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN ('answer', 'accepted', 'trust')),
  points INTEGER NOT NULL CHECK (points > 0),
  source_user_id UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_community_points_answer_kind
  ON community_points_ledger(answer_id, kind)
  WHERE kind IN ('answer', 'accepted');
CREATE UNIQUE INDEX IF NOT EXISTS uq_community_points_trust_source
  ON community_points_ledger(answer_id, kind, source_user_id)
  WHERE kind = 'trust';
CREATE INDEX IF NOT EXISTS idx_community_points_ledger_user
  ON community_points_ledger(user_id, created_at DESC);

CREATE TABLE IF NOT EXISTS community_points_redemptions (
  id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  points_spent INTEGER NOT NULL CHECK (points_spent > 0),
  starts_at TIMESTAMP WITH TIME ZONE NOT NULL,
  ends_at TIMESTAMP WITH TIME ZONE NOT NULL,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
  CHECK (ends_at > starts_at)
);
CREATE INDEX IF NOT EXISTS idx_community_points_redemptions_user
  ON community_points_redemptions(user_id, ends_at DESC);

ALTER TABLE community_points_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE community_points_ledger ENABLE ROW LEVEL SECURITY;
ALTER TABLE community_points_redemptions ENABLE ROW LEVEL SECURITY;
-- Sem policies: aluno não lê nem escreve direto nestas tabelas.
-- Saldo, troca e liberação passam só pelas funções abaixo.

-- Saldo real. Ponto de resposta apagada some com a resposta. Ponto de
-- resposta denunciada não conta. Ponto de resolveu só conta enquanto
-- a marcação estiver de pé, e Confio só enquanto o voto for Confio,
-- então desmarcar e marcar de novo não gera ponto novo.
CREATE OR REPLACE FUNCTION community_points_balance(p_user UUID)
RETURNS INTEGER AS $$
  SELECT
    coalesce((
      SELECT sum(l.points)
      FROM community_points_ledger l
      JOIN community_answers a ON a.id = l.answer_id
      JOIN community_questions q ON q.id = a.question_id
      WHERE l.user_id = p_user
        AND NOT EXISTS (
          SELECT 1 FROM community_reports r WHERE r.answer_id = l.answer_id
        )
        AND (
          (l.kind = 'answer'
            AND char_length(trim(a.body)) >= (
              SELECT min_answer_chars FROM community_points_settings WHERE id = 1
            ))
          OR (l.kind = 'accepted' AND q.accepted_answer_id = l.answer_id)
          OR (l.kind = 'trust' AND EXISTS (
            SELECT 1 FROM community_answer_votes v
            WHERE v.answer_id = l.answer_id
              AND v.user_id = l.source_user_id
              AND v.trust
          ))
        )
    ), 0)
    - coalesce((
      SELECT sum(points_spent)
      FROM community_points_redemptions
      WHERE user_id = p_user
    ), 0);
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public;

CREATE OR REPLACE FUNCTION community_points_daily_earned(p_user UUID)
RETURNS INTEGER AS $$
  SELECT coalesce(sum(points), 0)::INTEGER
  FROM community_points_ledger
  WHERE user_id = p_user
    AND (created_at AT TIME ZONE 'America/Sao_Paulo')::date
      = (now() AT TIME ZONE 'America/Sao_Paulo')::date;
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public;

-- Credita respeitando teto de saldo e teto diário. No teto, para de
-- acumular até a pessoa trocar os pontos. Crédito parcial até o teto
-- é permitido, para ninguém perder o último pedaço.
CREATE OR REPLACE FUNCTION award_community_points(
  p_user UUID,
  p_answer UUID,
  p_kind TEXT,
  p_points INTEGER,
  p_source UUID DEFAULT NULL
) RETURNS INTEGER AS $$
DECLARE
  cfg community_points_settings%ROWTYPE;
  amount INTEGER;
BEGIN
  SELECT * INTO cfg FROM community_points_settings WHERE id = 1;
  amount := least(
    p_points,
    cfg.balance_cap - community_points_balance(p_user),
    cfg.daily_cap - community_points_daily_earned(p_user)
  );
  IF amount <= 0 THEN
    RETURN 0;
  END IF;
  INSERT INTO community_points_ledger (user_id, answer_id, kind, points, source_user_id)
  VALUES (p_user, p_answer, p_kind, amount, p_source)
  ON CONFLICT DO NOTHING;
  IF NOT FOUND THEN
    RETURN 0;
  END IF;
  RETURN amount;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public;

-- Responder pergunta de outra pessoa: 5 pontos, uma vez por pergunta,
-- resposta com conteúdo mínimo. Responder a própria pergunta não rende.
CREATE OR REPLACE FUNCTION community_points_on_answer() RETURNS TRIGGER AS $$
DECLARE
  cfg community_points_settings%ROWTYPE;
  question_author UUID;
BEGIN
  SELECT * INTO cfg FROM community_points_settings WHERE id = 1;
  SELECT user_id INTO question_author FROM community_questions WHERE id = NEW.question_id;
  IF question_author IS NULL OR question_author = NEW.user_id THEN
    RETURN NEW;
  END IF;
  IF char_length(trim(NEW.body)) < cfg.min_answer_chars THEN
    RETURN NEW;
  END IF;
  IF EXISTS (
    SELECT 1
    FROM community_points_ledger l
    JOIN community_answers a ON a.id = l.answer_id
    WHERE l.user_id = NEW.user_id
      AND l.kind = 'answer'
      AND a.question_id = NEW.question_id
  ) THEN
    RETURN NEW;
  END IF;
  PERFORM award_community_points(NEW.user_id, NEW.id, 'answer', cfg.answer_points);
  RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public;

DROP TRIGGER IF EXISTS community_points_answer_trigger ON community_answers;
CREATE TRIGGER community_points_answer_trigger
  AFTER INSERT ON community_answers
  FOR EACH ROW EXECUTE FUNCTION community_points_on_answer();

-- Resolveu a dúvida: +15 para quem respondeu. Desmarcar tira do saldo
-- pela regra de leitura, sem apagar o registro, então remarcar não
-- rende de novo.
CREATE OR REPLACE FUNCTION community_points_on_accepted() RETURNS TRIGGER AS $$
DECLARE
  cfg community_points_settings%ROWTYPE;
  answer_author UUID;
BEGIN
  IF NEW.accepted_answer_id IS NULL
     OR NEW.accepted_answer_id IS NOT DISTINCT FROM OLD.accepted_answer_id THEN
    RETURN NEW;
  END IF;
  SELECT * INTO cfg FROM community_points_settings WHERE id = 1;
  SELECT user_id INTO answer_author FROM community_answers WHERE id = NEW.accepted_answer_id;
  IF answer_author IS NOT NULL AND answer_author <> NEW.user_id THEN
    PERFORM award_community_points(
      answer_author, NEW.accepted_answer_id, 'accepted', cfg.accepted_points
    );
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public;

DROP TRIGGER IF EXISTS community_points_accepted_trigger ON community_questions;
CREATE TRIGGER community_points_accepted_trigger
  AFTER UPDATE OF accepted_answer_id ON community_questions
  FOR EACH ROW EXECUTE FUNCTION community_points_on_accepted();

-- Confio: +2 por pessoa, até 10 por resposta. Voto na própria
-- resposta não rende, e tirar o voto tira o ponto do saldo.
CREATE OR REPLACE FUNCTION community_points_on_vote() RETURNS TRIGGER AS $$
DECLARE
  cfg community_points_settings%ROWTYPE;
  answer_author UUID;
  trust_earned INTEGER;
BEGIN
  IF NOT NEW.trust THEN
    RETURN NEW;
  END IF;
  SELECT * INTO cfg FROM community_points_settings WHERE id = 1;
  SELECT user_id INTO answer_author FROM community_answers WHERE id = NEW.answer_id;
  IF answer_author IS NULL OR answer_author = NEW.user_id THEN
    RETURN NEW;
  END IF;
  SELECT coalesce(sum(points), 0) INTO trust_earned
  FROM community_points_ledger
  WHERE answer_id = NEW.answer_id AND kind = 'trust';
  IF trust_earned >= cfg.trust_cap_per_answer THEN
    RETURN NEW;
  END IF;
  PERFORM award_community_points(
    answer_author,
    NEW.answer_id,
    'trust',
    least(cfg.trust_points, cfg.trust_cap_per_answer - trust_earned),
    NEW.user_id
  );
  RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public;

DROP TRIGGER IF EXISTS community_points_vote_trigger ON community_answer_votes;
CREATE TRIGGER community_points_vote_trigger
  AFTER INSERT OR UPDATE OF trust ON community_answer_votes
  FOR EACH ROW EXECUTE FUNCTION community_points_on_vote();

-- O que a tela mostra para o aluno logado: saldo, progresso, teto,
-- ganho do dia, regras atuais e até quando vale a liberação trocada.
CREATE OR REPLACE FUNCTION my_community_points()
RETURNS TABLE (
  balance INTEGER,
  balance_cap INTEGER,
  redeem_cost INTEGER,
  redeem_days INTEGER,
  daily_earned INTEGER,
  daily_cap INTEGER,
  answer_points INTEGER,
  accepted_points INTEGER,
  trust_points INTEGER,
  access_until TIMESTAMP WITH TIME ZONE,
  is_paid_premium BOOLEAN,
  is_admin BOOLEAN
) AS $$
DECLARE
  cfg community_points_settings%ROWTYPE;
BEGIN
  IF auth.uid() IS NULL THEN
    RETURN;
  END IF;
  SELECT * INTO cfg FROM community_points_settings WHERE id = 1;
  RETURN QUERY SELECT
    greatest(community_points_balance(auth.uid()), 0),
    cfg.balance_cap,
    cfg.redeem_cost,
    cfg.redeem_days,
    community_points_daily_earned(auth.uid()),
    cfg.daily_cap,
    cfg.answer_points,
    cfg.accepted_points,
    cfg.trust_points,
    (SELECT max(ends_at) FROM community_points_redemptions
      WHERE user_id = auth.uid() AND ends_at > now()),
    EXISTS (
      SELECT 1 FROM profiles p
      WHERE p.id = auth.uid()
        AND (p.plan IN ('pro', 'assinante') OR p.manual_access = true)
        AND (p.subscription_end_date IS NULL OR p.subscription_end_date > now())
    ),
    is_app_admin();
END;
$$ LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public;

-- Troca: 150 pontos liberam 1 dia. Assinante e administrador não
-- precisam trocar. Se a liberação anterior ainda estiver valendo, a
-- nova soma no fim dela, sem perder dias já liberados.
CREATE OR REPLACE FUNCTION redeem_community_points()
RETURNS TABLE (
  status TEXT,
  balance INTEGER,
  access_until TIMESTAMP WITH TIME ZONE
) AS $$
DECLARE
  cfg community_points_settings%ROWTYPE;
  current_balance INTEGER;
  current_until TIMESTAMP WITH TIME ZONE;
  new_until TIMESTAMP WITH TIME ZONE;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'É preciso estar logado';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtext('community_points:' || auth.uid()::text));
  SELECT * INTO cfg FROM community_points_settings WHERE id = 1;

  IF is_app_admin() THEN
    RETURN QUERY SELECT 'admin'::TEXT,
      greatest(community_points_balance(auth.uid()), 0), NULL::TIMESTAMP WITH TIME ZONE;
    RETURN;
  END IF;

  IF EXISTS (
    SELECT 1 FROM profiles p
    WHERE p.id = auth.uid()
      AND (p.plan IN ('pro', 'assinante') OR p.manual_access = true)
      AND (p.subscription_end_date IS NULL OR p.subscription_end_date > now())
  ) THEN
    RETURN QUERY SELECT 'already_premium'::TEXT,
      greatest(community_points_balance(auth.uid()), 0), NULL::TIMESTAMP WITH TIME ZONE;
    RETURN;
  END IF;

  current_balance := community_points_balance(auth.uid());
  IF current_balance < cfg.redeem_cost THEN
    RETURN QUERY SELECT 'insufficient'::TEXT,
      greatest(current_balance, 0),
      (SELECT max(ends_at) FROM community_points_redemptions
        WHERE user_id = auth.uid() AND ends_at > now());
    RETURN;
  END IF;

  SELECT max(ends_at) INTO current_until
  FROM community_points_redemptions
  WHERE user_id = auth.uid() AND ends_at > now();
  new_until := greatest(now(), coalesce(current_until, now()))
    + make_interval(days => cfg.redeem_days);

  INSERT INTO community_points_redemptions (user_id, points_spent, starts_at, ends_at)
  VALUES (
    auth.uid(),
    cfg.redeem_cost,
    greatest(now(), coalesce(current_until, now())),
    new_until
  );

  RETURN QUERY SELECT 'redeemed'::TEXT,
    greatest(community_points_balance(auth.uid()), 0), new_until;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public;

REVOKE ALL ON FUNCTION community_points_balance(UUID) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION community_points_daily_earned(UUID) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION award_community_points(UUID, UUID, TEXT, INTEGER, UUID)
  FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION my_community_points() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION redeem_community_points() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION my_community_points() TO authenticated;
GRANT EXECUTE ON FUNCTION redeem_community_points() TO authenticated;

NOTIFY pgrst, 'reload schema';
