-- Comunidade v2: bate-papo, reações, resposta aceita, emblemas e especialistas.
-- Migration aditiva: não altera nem apaga dados existentes.
-- Emblemas e níveis são calculados no cliente a partir das contagens
-- (perguntas, respostas, respostas aceitas e votos Confio), sem tabela própria.

-- Resposta que resolveu a dúvida, marcada por quem perguntou.
ALTER TABLE community_questions
  ADD COLUMN IF NOT EXISTS accepted_answer_id UUID
  REFERENCES community_answers(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_community_questions_accepted_answer
  ON community_questions(accepted_answer_id);

-- Impede marcar resposta de outra pergunta ou a própria resposta como aceita.
CREATE OR REPLACE FUNCTION validate_accepted_answer() RETURNS TRIGGER AS $$
DECLARE
  answer_question UUID;
  answer_author UUID;
BEGIN
  IF NEW.accepted_answer_id IS NOT NULL THEN
    SELECT question_id, user_id INTO answer_question, answer_author
      FROM community_answers WHERE id = NEW.accepted_answer_id;
    IF answer_question IS NULL OR answer_question <> NEW.id THEN
      RAISE EXCEPTION 'A resposta aceita precisa pertencer a esta pergunta';
    END IF;
    IF answer_author = NEW.user_id THEN
      RAISE EXCEPTION 'Você não pode marcar a própria resposta como aceita';
    END IF;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS validate_accepted_answer_trigger ON community_questions;
CREATE TRIGGER validate_accepted_answer_trigger
  BEFORE INSERT OR UPDATE OF accepted_answer_id ON community_questions
  FOR EACH ROW EXECUTE FUNCTION validate_accepted_answer();

-- Reações com emoji, uma por usuário por resposta.
CREATE TABLE IF NOT EXISTS community_answer_reactions (
  answer_id UUID NOT NULL REFERENCES community_answers(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  emoji TEXT NOT NULL CHECK (emoji IN ('❤️', '🔥', '👏', '😂')),
  created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
  PRIMARY KEY (answer_id, user_id)
);
CREATE INDEX IF NOT EXISTS idx_community_answer_reactions_answer
  ON community_answer_reactions(answer_id);

-- Especialistas por matéria, com origem automática (convite aceito) ou manual (Juliano).
CREATE TABLE IF NOT EXISTS community_specialists (
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  subject TEXT NOT NULL CHECK (char_length(trim(subject)) BETWEEN 2 AND 120),
  source TEXT NOT NULL DEFAULT 'manual' CHECK (source IN ('automatic', 'manual')),
  granted_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
  PRIMARY KEY (user_id, subject)
);
CREATE INDEX IF NOT EXISTS idx_community_specialists_subject
  ON community_specialists(lower(subject));

-- Convites automáticos para virar especialista. Recusa fica registrada
-- para o sistema não insistir toda hora.
CREATE TABLE IF NOT EXISTS community_specialist_invites (
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  subject TEXT NOT NULL CHECK (char_length(trim(subject)) BETWEEN 2 AND 120),
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'accepted', 'declined')),
  created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
  responded_at TIMESTAMP WITH TIME ZONE,
  PRIMARY KEY (user_id, subject)
);

-- Administradores da Comunidade. Sem policy de leitura: só as funções
-- SECURITY DEFINER abaixo enxergam esta tabela.
CREATE TABLE IF NOT EXISTS community_admins (
  email TEXT PRIMARY KEY,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);
INSERT INTO community_admins (email) VALUES ('julianohs881@gmail.com')
  ON CONFLICT (email) DO NOTHING;

ALTER TABLE community_answer_reactions ENABLE ROW LEVEL SECURITY;
ALTER TABLE community_specialists ENABLE ROW LEVEL SECURITY;
ALTER TABLE community_specialist_invites ENABLE ROW LEVEL SECURITY;
ALTER TABLE community_admins ENABLE ROW LEVEL SECURITY;

-- Verdadeiro somente se o e-mail do token JWT estiver na tabela de admins.
CREATE OR REPLACE FUNCTION is_community_admin() RETURNS BOOLEAN AS $$
  SELECT EXISTS (
    SELECT 1 FROM community_admins
    WHERE lower(email) = lower(coalesce(auth.jwt() ->> 'email', ''))
  );
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public;

-- Reações: todos leem, cada um gerencia a própria.
DROP POLICY IF EXISTS "Anyone can view answer reactions" ON community_answer_reactions;
CREATE POLICY "Anyone can view answer reactions" ON community_answer_reactions
  FOR SELECT USING (true);
DROP POLICY IF EXISTS "Users can insert their own reactions" ON community_answer_reactions;
CREATE POLICY "Users can insert their own reactions" ON community_answer_reactions
  FOR INSERT WITH CHECK (auth.uid() = user_id);
DROP POLICY IF EXISTS "Users can update their own reactions" ON community_answer_reactions;
CREATE POLICY "Users can update their own reactions" ON community_answer_reactions
  FOR UPDATE USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
DROP POLICY IF EXISTS "Users can delete their own reactions" ON community_answer_reactions;
CREATE POLICY "Users can delete their own reactions" ON community_answer_reactions
  FOR DELETE USING (auth.uid() = user_id);

-- Especialistas: todos leem o selo, mas só admin concede ou remove direto.
-- O caminho automático passa pelas funções de convite abaixo, que validam
-- o critério no banco. Aluno comum não consegue se dar o título pela API.
DROP POLICY IF EXISTS "Anyone can view specialists" ON community_specialists;
CREATE POLICY "Anyone can view specialists" ON community_specialists
  FOR SELECT USING (true);
DROP POLICY IF EXISTS "Admins can grant specialists" ON community_specialists;
CREATE POLICY "Admins can grant specialists" ON community_specialists
  FOR INSERT WITH CHECK (is_community_admin());
DROP POLICY IF EXISTS "Admins can update specialists" ON community_specialists;
CREATE POLICY "Admins can update specialists" ON community_specialists
  FOR UPDATE USING (is_community_admin()) WITH CHECK (is_community_admin());
DROP POLICY IF EXISTS "Admins can remove specialists" ON community_specialists;
CREATE POLICY "Admins can remove specialists" ON community_specialists
  FOR DELETE USING (is_community_admin());

-- Convites: cada aluno vê só os próprios. Criar, aceitar e recusar é só
-- pelas funções abaixo, para ninguém forjar convite ou título.
DROP POLICY IF EXISTS "Users can view their own invites" ON community_specialist_invites;
CREATE POLICY "Users can view their own invites" ON community_specialist_invites
  FOR SELECT USING (auth.uid() = user_id);

-- Gera o convite se o aluno bateu o critério na matéria:
-- 30 respostas aceitas e pelo menos 80% de votos Confio nas respostas dele.
CREATE OR REPLACE FUNCTION request_specialist_invite(p_subject TEXT)
RETURNS TEXT AS $$
DECLARE
  accepted_count INTEGER;
  trust_count INTEGER;
  distrust_count INTEGER;
  existing_status TEXT;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'É preciso estar logado';
  END IF;
  IF EXISTS (
    SELECT 1 FROM community_specialists
    WHERE user_id = auth.uid() AND lower(subject) = lower(trim(p_subject))
  ) THEN
    RETURN 'already_specialist';
  END IF;
  SELECT status INTO existing_status FROM community_specialist_invites
    WHERE user_id = auth.uid() AND lower(subject) = lower(trim(p_subject));
  IF existing_status IS NOT NULL THEN
    RETURN existing_status;
  END IF;

  SELECT count(*) INTO accepted_count
    FROM community_questions q
    JOIN community_answers a ON a.id = q.accepted_answer_id
    WHERE a.user_id = auth.uid()
      AND lower(trim(q.subject)) = lower(trim(p_subject));

  SELECT
    count(*) FILTER (WHERE v.trust),
    count(*) FILTER (WHERE NOT v.trust)
  INTO trust_count, distrust_count
    FROM community_answer_votes v
    JOIN community_answers a ON a.id = v.answer_id
    JOIN community_questions q ON q.id = a.question_id
    WHERE a.user_id = auth.uid()
      AND lower(trim(q.subject)) = lower(trim(p_subject));

  IF accepted_count >= 30
     AND (trust_count + distrust_count) > 0
     AND trust_count::numeric / (trust_count + distrust_count) >= 0.8 THEN
    INSERT INTO community_specialist_invites (user_id, subject, status)
      VALUES (auth.uid(), trim(p_subject), 'pending')
      ON CONFLICT (user_id, subject) DO NOTHING;
    RETURN 'pending';
  END IF;
  RETURN 'not_eligible';
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public;

CREATE OR REPLACE FUNCTION respond_specialist_invite(p_subject TEXT, p_accept BOOLEAN)
RETURNS TEXT AS $$
DECLARE
  invite_subject TEXT;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'É preciso estar logado';
  END IF;
  SELECT subject INTO invite_subject FROM community_specialist_invites
    WHERE user_id = auth.uid()
      AND lower(subject) = lower(trim(p_subject))
      AND status = 'pending';
  IF invite_subject IS NULL THEN
    RETURN 'no_pending_invite';
  END IF;
  UPDATE community_specialist_invites
    SET status = CASE WHEN p_accept THEN 'accepted' ELSE 'declined' END,
        responded_at = NOW()
    WHERE user_id = auth.uid() AND subject = invite_subject;
  IF p_accept THEN
    INSERT INTO community_specialists (user_id, subject, source, granted_by)
      VALUES (auth.uid(), invite_subject, 'automatic', NULL)
      ON CONFLICT (user_id, subject) DO NOTHING;
    RETURN 'accepted';
  END IF;
  RETURN 'declined';
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public;

-- Busca de alunos para o painel do Juliano, por nome ou e-mail.
-- Só admin executa; o e-mail vem de auth.users e nunca é exposto a aluno comum.
CREATE OR REPLACE FUNCTION admin_search_profiles(p_term TEXT)
RETURNS TABLE (id UUID, name TEXT, email TEXT, avatar_url TEXT) AS $$
BEGIN
  IF NOT is_community_admin() THEN
    RAISE EXCEPTION 'Acesso restrito ao administrador';
  END IF;
  RETURN QUERY
    SELECT p.id, p.name, u.email::text, p.avatar_url
    FROM profiles p
    JOIN auth.users u ON u.id = p.id
    WHERE p.name ILIKE '%' || trim(p_term) || '%'
       OR u.email ILIKE '%' || trim(p_term) || '%'
    ORDER BY p.name
    LIMIT 20;
END;
$$ LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public;

REVOKE ALL ON FUNCTION is_community_admin() FROM PUBLIC;
REVOKE ALL ON FUNCTION request_specialist_invite(TEXT) FROM PUBLIC;
REVOKE ALL ON FUNCTION respond_specialist_invite(TEXT, BOOLEAN) FROM PUBLIC;
REVOKE ALL ON FUNCTION admin_search_profiles(TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION is_community_admin() TO authenticated;
GRANT EXECUTE ON FUNCTION request_specialist_invite(TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION respond_specialist_invite(TEXT, BOOLEAN) TO authenticated;
GRANT EXECUTE ON FUNCTION admin_search_profiles(TEXT) TO authenticated;
