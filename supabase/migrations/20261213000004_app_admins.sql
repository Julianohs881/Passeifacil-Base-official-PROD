-- Administradores do Passei Fácil, com acesso total sem assinatura.
-- Migration aditiva: tabela nova de admins, registro de concessões e
-- funções seguras. Nenhum dado de aluno ou assinante é alterado.
--
-- Regras pedidas pelo Juliano em 13/12/2026:
-- 1. Só julianohs881@gmail.com concede ou remove título de Especialista,
--    mesmo que existam outros administradores. O convite automático por
--    mérito continua como está.
-- 2. O Juliano é administrador permanente pelo e-mail, no banco e no
--    código, mesmo se a tabela estiver vazia. Ninguém remove o acesso dele.
-- 3. Só o Juliano concede ou remove acesso de administrador de outros.
--    Administrador tem acesso total a todas as funções sem pagar
--    assinatura (a interface trata admin como Premium sempre, sem limite
--    de IA e sem redirecionamento para a página de assinatura).
-- 4. Aluno comum chamando a API direto não vira admin nem especialista:
--    tudo passa por funções SECURITY DEFINER que validam o e-mail do dono.

CREATE TABLE IF NOT EXISTS app_admins (
  user_id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  email TEXT NOT NULL,
  granted_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS admin_access_log (
  id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  actor_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  action TEXT NOT NULL CHECK (action IN ('grant', 'revoke')),
  target_user_id UUID NOT NULL,
  target_email TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_admin_access_log_created
  ON admin_access_log(created_at DESC);

ALTER TABLE app_admins ENABLE ROW LEVEL SECURITY;
ALTER TABLE admin_access_log ENABLE ROW LEVEL SECURITY;
-- Sem policies de leitura ou escrita direta: só as funções abaixo,
-- que rodam como SECURITY DEFINER e validam quem está chamando.

-- O dono: administrador permanente pelo e-mail do token.
CREATE OR REPLACE FUNCTION is_app_owner() RETURNS BOOLEAN AS $$
  SELECT lower(coalesce(auth.jwt() ->> 'email', '')) = 'julianohs881@gmail.com';
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public;

-- Administrador: o dono, sempre, ou quem o dono colocou na tabela.
CREATE OR REPLACE FUNCTION is_app_admin() RETURNS BOOLEAN AS $$
  SELECT is_app_owner() OR EXISTS (
    SELECT 1 FROM app_admins WHERE user_id = auth.uid()
  );
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public;

-- A interface pergunta se o usuário logado é administrador.
CREATE OR REPLACE FUNCTION am_i_admin() RETURNS BOOLEAN AS $$
  SELECT is_app_admin();
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public;

-- Moderação da Comunidade: administrador modera qualquer matéria.
-- Antes is_community_admin olhava a tabela community_admins por e-mail;
-- agora vale o mesmo conceito de administrador do aplicativo, com o
-- dono permanente incluído mesmo se as tabelas estiverem vazias.
CREATE OR REPLACE FUNCTION is_community_admin() RETURNS BOOLEAN AS $$
  SELECT is_app_admin();
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public;

-- Especialista manual: SÓ o dono concede ou remove, trava no banco.
-- O convite automático passa por respond_specialist_invite, que é
-- SECURITY DEFINER e não depende destas policies, então continua igual.
DROP POLICY IF EXISTS "Admins can grant specialists" ON community_specialists;
CREATE POLICY "Admins can grant specialists" ON community_specialists
  FOR INSERT WITH CHECK (is_app_owner());
DROP POLICY IF EXISTS "Admins can update specialists" ON community_specialists;
CREATE POLICY "Admins can update specialists" ON community_specialists
  FOR UPDATE USING (is_app_owner()) WITH CHECK (is_app_owner());
DROP POLICY IF EXISTS "Admins can remove specialists" ON community_specialists;
CREATE POLICY "Admins can remove specialists" ON community_specialists
  FOR DELETE USING (is_app_owner());

-- Busca de alunos do painel: só o dono, porque devolve e-mail.
CREATE OR REPLACE FUNCTION admin_search_profiles(p_term TEXT)
RETURNS TABLE (id UUID, name TEXT, email TEXT, avatar_url TEXT) AS $$
BEGIN
  IF NOT is_app_owner() THEN
    RAISE EXCEPTION 'Acesso restrito ao dono do Passei Fácil';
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

-- Histórico de moderação: só o dono audita.
CREATE OR REPLACE FUNCTION admin_moderation_log(p_limit INTEGER DEFAULT 50)
RETURNS TABLE (
  id UUID,
  actor_id UUID,
  actor_name TEXT,
  action TEXT,
  target_type TEXT,
  target_id TEXT,
  subject TEXT,
  details JSONB,
  created_at TIMESTAMP WITH TIME ZONE
) AS $$
BEGIN
  IF NOT is_app_owner() THEN
    RAISE EXCEPTION 'Acesso restrito ao dono do Passei Fácil';
  END IF;
  RETURN QUERY
    SELECT l.id, l.actor_id, coalesce(p.name, 'Aluno'), l.action, l.target_type,
           l.target_id, l.subject, l.details, l.created_at
    FROM community_moderation_log l
    LEFT JOIN profiles p ON p.id = l.actor_id
    ORDER BY l.created_at DESC
    LIMIT greatest(1, least(coalesce(p_limit, 50), 200));
END;
$$ LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public;

-- Conceder administrador: só o dono, com registro.
CREATE OR REPLACE FUNCTION grant_app_admin(p_user_id UUID)
RETURNS BOOLEAN AS $$
DECLARE
  target_email TEXT;
BEGIN
  IF NOT is_app_owner() THEN
    RAISE EXCEPTION 'Só o dono do Passei Fácil concede acesso de administrador';
  END IF;
  SELECT email::text INTO target_email FROM auth.users WHERE id = p_user_id;
  IF target_email IS NULL THEN
    RAISE EXCEPTION 'Aluno não encontrado';
  END IF;
  INSERT INTO app_admins (user_id, email, granted_by)
    VALUES (p_user_id, target_email, auth.uid())
    ON CONFLICT (user_id) DO NOTHING;
  INSERT INTO admin_access_log (actor_id, action, target_user_id, target_email)
    VALUES (auth.uid(), 'grant', p_user_id, target_email);
  RETURN true;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public;

-- Remover administrador: só o dono, e o dono nunca pode ser removido.
CREATE OR REPLACE FUNCTION revoke_app_admin(p_user_id UUID)
RETURNS BOOLEAN AS $$
DECLARE
  target_email TEXT;
BEGIN
  IF NOT is_app_owner() THEN
    RAISE EXCEPTION 'Só o dono do Passei Fácil remove acesso de administrador';
  END IF;
  SELECT email::text INTO target_email FROM auth.users WHERE id = p_user_id;
  IF lower(coalesce(target_email, '')) = 'julianohs881@gmail.com' THEN
    RAISE EXCEPTION 'O acesso do dono é permanente e não pode ser removido';
  END IF;
  DELETE FROM app_admins WHERE user_id = p_user_id;
  INSERT INTO admin_access_log (actor_id, action, target_user_id, target_email)
    VALUES (auth.uid(), 'revoke', p_user_id, coalesce(target_email, ''));
  RETURN true;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public;

-- Lista de administradores para o painel do dono, com ele sempre no topo
-- mesmo se a linha dele não estiver na tabela.
CREATE OR REPLACE FUNCTION list_app_admins()
RETURNS TABLE (
  user_id UUID,
  name TEXT,
  email TEXT,
  avatar_url TEXT,
  is_owner BOOLEAN,
  granted_by_name TEXT,
  created_at TIMESTAMP WITH TIME ZONE
) AS $$
BEGIN
  IF NOT is_app_owner() THEN
    RAISE EXCEPTION 'Acesso restrito ao dono do Passei Fácil';
  END IF;
  RETURN QUERY
    SELECT u.id,
           coalesce(p.name, 'Juliano'),
           u.email::text,
           p.avatar_url,
           true,
           NULL::text,
           NULL::timestamp with time zone
    FROM auth.users u
    LEFT JOIN profiles p ON p.id = u.id
    WHERE lower(u.email::text) = 'julianohs881@gmail.com'
    UNION ALL
    SELECT a.user_id,
           coalesce(p.name, 'Aluno'),
           a.email,
           p.avatar_url,
           false,
           coalesce(gp.name, 'Juliano'),
           a.created_at
    FROM app_admins a
    LEFT JOIN profiles p ON p.id = a.user_id
    LEFT JOIN profiles gp ON gp.id = a.granted_by
    WHERE lower(a.email) <> 'julianohs881@gmail.com'
    ORDER BY is_owner DESC, created_at NULLS LAST;
END;
$$ LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public;

-- Registra o dono na tabela também, se a conta já existir neste ambiente.
-- Mesmo sem esta linha, o e-mail dele já conta como admin permanente.
INSERT INTO app_admins (user_id, email, granted_by)
  SELECT id, email::text, id FROM auth.users
  WHERE lower(email::text) = 'julianohs881@gmail.com'
  ON CONFLICT (user_id) DO NOTHING;

REVOKE ALL ON FUNCTION is_app_owner() FROM PUBLIC;
REVOKE ALL ON FUNCTION is_app_admin() FROM PUBLIC;
REVOKE ALL ON FUNCTION am_i_admin() FROM PUBLIC;
REVOKE ALL ON FUNCTION grant_app_admin(UUID) FROM PUBLIC;
REVOKE ALL ON FUNCTION revoke_app_admin(UUID) FROM PUBLIC;
REVOKE ALL ON FUNCTION list_app_admins() FROM PUBLIC;

GRANT EXECUTE ON FUNCTION is_app_owner() TO authenticated;
GRANT EXECUTE ON FUNCTION is_app_admin() TO authenticated;
GRANT EXECUTE ON FUNCTION am_i_admin() TO authenticated;
GRANT EXECUTE ON FUNCTION grant_app_admin(UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION revoke_app_admin(UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION list_app_admins() TO authenticated;
