-- Comunidade: leitura pública das perguntas e respostas.
-- Quem recebe o link de uma pergunta (grupo de WhatsApp, Google) lê a
-- pergunta e as respostas sem estar logado. Participar (responder, reagir,
-- votar, denunciar, perguntar, editar, excluir) continua exigindo conta:
-- nenhuma policy de escrita é criada ou alterada aqui.
--
-- As policies de SELECT abaixo já existem desde as migrations anteriores
-- (USING (true) vale também para visitante). Elas são recriadas de forma
-- idempotente para deixar a leitura pública explícita e garantida.
-- Provas (quizzes), atividades pagas e profiles NÃO ganham leitura pública:
-- a tabela profiles continua fechada para visitante, e nome/foto de quem
-- perguntou ou respondeu saem só pela função public_author_profiles, que
-- devolve apenas id, nome e foto. Email nunca é exposto.

DROP POLICY IF EXISTS "Anyone can view community questions" ON community_questions;
CREATE POLICY "Anyone can view community questions" ON community_questions
  FOR SELECT USING (true);

DROP POLICY IF EXISTS "Anyone can view community answers" ON community_answers;
CREATE POLICY "Anyone can view community answers" ON community_answers
  FOR SELECT USING (true);

DROP POLICY IF EXISTS "Anyone can view answer votes" ON community_answer_votes;
CREATE POLICY "Anyone can view answer votes" ON community_answer_votes
  FOR SELECT USING (true);

DROP POLICY IF EXISTS "Anyone can view answer reactions" ON community_answer_reactions;
CREATE POLICY "Anyone can view answer reactions" ON community_answer_reactions
  FOR SELECT USING (true);

DROP POLICY IF EXISTS "Anyone can view specialists" ON community_specialists;
CREATE POLICY "Anyone can view specialists" ON community_specialists
  FOR SELECT USING (true);

-- Nome e foto dos autores para a leitura pública, sem abrir a tabela
-- profiles (que guarda email, plano e dados de assinatura).
CREATE OR REPLACE FUNCTION public_author_profiles(p_ids UUID[])
RETURNS TABLE (id UUID, name TEXT, avatar_url TEXT) AS $$
  SELECT p.id, p.name, p.avatar_url
  FROM profiles p
  WHERE p.id = ANY (p_ids)
  LIMIT 500;
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public;

REVOKE ALL ON FUNCTION public_author_profiles(UUID[]) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public_author_profiles(UUID[]) TO anon, authenticated;
