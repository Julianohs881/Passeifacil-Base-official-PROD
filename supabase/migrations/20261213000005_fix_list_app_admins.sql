-- Correção da lista de administradores.
--
-- A versão anterior de list_app_admins terminava o UNION ALL com
-- "ORDER BY is_owner DESC, created_at NULLS LAST". Num UNION, o ORDER BY
-- só aceita nome ou posição das colunas de saída, e as colunas de saída
-- vinham da primeira parte do UNION sem os apelidos is_owner e
-- created_at. A função era criada sem erro, mas toda chamada falhava em
-- tempo de execução com "invalid UNION/INTERSECT/EXCEPT ORDER BY clause",
-- e o painel mostrava a lista como indisponível mesmo com a migration
-- de administradores aplicada.
--
-- Aqui o UNION vira subconsulta com apelidos em todas as colunas e a
-- ordenação acontece fora dele, sobre a subconsulta. Nada muda nas
-- regras: continua só o dono, com ele sempre no topo.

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
  SELECT admins.user_id,
         admins.name,
         admins.email,
         admins.avatar_url,
         admins.is_owner,
         admins.granted_by_name,
         admins.created_at
  FROM (
    SELECT u.id AS user_id,
           coalesce(p.name, 'Juliano') AS name,
           u.email::text AS email,
           p.avatar_url AS avatar_url,
           true AS is_owner,
           NULL::text AS granted_by_name,
           NULL::timestamp with time zone AS created_at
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
  ) AS admins
  ORDER BY admins.is_owner DESC, admins.created_at NULLS LAST;
END;
$$ LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public;

REVOKE ALL ON FUNCTION list_app_admins() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION list_app_admins() TO authenticated;

-- Pede para a API recarregar o schema, para a função corrigida valer já.
NOTIFY pgrst, 'reload schema';
