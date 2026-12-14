-- Comunidade v3: poderes de moderação do Especialista, só na matéria dele.
-- Migration aditiva: nova tabela de registro e funções seguras.
-- Nada é apagado nem alterado em dados existentes por esta migration.
--
-- Segurança: editar/excluir conteúdo de outro aluno NÃO é liberado por
-- policy ampla de UPDATE/DELETE (isso deixaria o especialista trocar
-- qualquer coluna, inclusive o dono). Em vez disso, cada ação passa por
-- uma função SECURITY DEFINER que valida no banco: autor, administrador
-- ou especialista da matéria do conteúdo. Aluno comum chamando a API
-- direto não consegue editar nem excluir nada dos outros.
-- Toda ação de especialista/admin sobre conteúdo alheio fica registrada
-- em community_moderation_log para o Juliano auditar no painel.

CREATE TABLE IF NOT EXISTS community_moderation_log (
  id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  actor_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  action TEXT NOT NULL CHECK (action IN ('edit', 'delete')),
  target_type TEXT NOT NULL CHECK (target_type IN ('question', 'answer', 'activity', 'quiz')),
  target_id TEXT NOT NULL,
  subject TEXT NOT NULL DEFAULT '',
  target_author_id UUID,
  details JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_community_moderation_log_created
  ON community_moderation_log(created_at DESC);

ALTER TABLE community_moderation_log ENABLE ROW LEVEL SECURITY;

-- Só o administrador lê o registro. Ninguém insere direto: só as funções
-- de moderação abaixo, que rodam como SECURITY DEFINER.
DROP POLICY IF EXISTS "Admins can view moderation log" ON community_moderation_log;
CREATE POLICY "Admins can view moderation log" ON community_moderation_log
  FOR SELECT USING (is_community_admin());

-- Verdadeiro se o usuário logado é especialista da matéria informada
-- (sem diferenciar maiúsculas e espaços nas pontas).
CREATE OR REPLACE FUNCTION is_specialist_of(p_subject TEXT) RETURNS BOOLEAN AS $$
  SELECT EXISTS (
    SELECT 1 FROM community_specialists
    WHERE user_id = auth.uid()
      AND lower(trim(subject)) = lower(trim(coalesce(p_subject, '')))
      AND trim(coalesce(p_subject, '')) <> ''
  );
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public;

-- Verdadeiro se pode moderar conteúdo da matéria: admin ou especialista dela.
CREATE OR REPLACE FUNCTION can_moderate_subject(p_subject TEXT) RETURNS BOOLEAN AS $$
  SELECT is_community_admin() OR is_specialist_of(p_subject);
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public;

CREATE OR REPLACE FUNCTION log_moderation(
  p_action TEXT,
  p_target_type TEXT,
  p_target_id TEXT,
  p_subject TEXT,
  p_target_author_id UUID,
  p_details JSONB DEFAULT '{}'::jsonb
) RETURNS VOID AS $$
BEGIN
  INSERT INTO community_moderation_log
    (actor_id, action, target_type, target_id, subject, target_author_id, details)
  VALUES
    (auth.uid(), p_action, p_target_type, p_target_id,
     coalesce(p_subject, ''), p_target_author_id, coalesce(p_details, '{}'::jsonb));
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public;

-- Perguntas ---------------------------------------------------------------

CREATE OR REPLACE FUNCTION moderate_update_question(
  p_question_id UUID,
  p_title TEXT,
  p_body TEXT
) RETURNS BOOLEAN AS $$
DECLARE
  q RECORD;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'É preciso estar logado'; END IF;
  SELECT * INTO q FROM community_questions WHERE id = p_question_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Pergunta não encontrada'; END IF;
  IF q.user_id <> auth.uid() AND NOT can_moderate_subject(q.subject) THEN
    RAISE EXCEPTION 'Sem permissão para editar esta pergunta';
  END IF;
  IF char_length(trim(p_title)) < 5 OR char_length(trim(p_title)) > 200 THEN
    RAISE EXCEPTION 'Título inválido';
  END IF;
  UPDATE community_questions
    SET title = trim(p_title), body = coalesce(p_body, ''), updated_at = NOW()
    WHERE id = p_question_id;
  IF q.user_id <> auth.uid() THEN
    PERFORM log_moderation('edit', 'question', p_question_id::text, q.subject, q.user_id,
      jsonb_build_object('title_before', q.title, 'title_after', trim(p_title)));
  END IF;
  RETURN true;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public;

CREATE OR REPLACE FUNCTION moderate_delete_question(p_question_id UUID)
RETURNS BOOLEAN AS $$
DECLARE
  q RECORD;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'É preciso estar logado'; END IF;
  SELECT * INTO q FROM community_questions WHERE id = p_question_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Pergunta não encontrada'; END IF;
  IF q.user_id <> auth.uid() AND NOT can_moderate_subject(q.subject) THEN
    RAISE EXCEPTION 'Sem permissão para excluir esta pergunta';
  END IF;
  IF q.user_id <> auth.uid() THEN
    PERFORM log_moderation('delete', 'question', p_question_id::text, q.subject, q.user_id,
      jsonb_build_object('title', q.title));
  END IF;
  DELETE FROM community_questions WHERE id = p_question_id;
  RETURN true;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public;

-- Respostas ---------------------------------------------------------------

CREATE OR REPLACE FUNCTION moderate_update_answer(
  p_answer_id UUID,
  p_body TEXT
) RETURNS BOOLEAN AS $$
DECLARE
  a RECORD;
  q_subject TEXT;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'É preciso estar logado'; END IF;
  SELECT * INTO a FROM community_answers WHERE id = p_answer_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Resposta não encontrada'; END IF;
  SELECT subject INTO q_subject FROM community_questions WHERE id = a.question_id;
  IF a.user_id <> auth.uid() AND NOT can_moderate_subject(q_subject) THEN
    RAISE EXCEPTION 'Sem permissão para editar esta resposta';
  END IF;
  IF char_length(trim(p_body)) < 1 OR char_length(trim(p_body)) > 5000 THEN
    RAISE EXCEPTION 'Resposta inválida';
  END IF;
  UPDATE community_answers
    SET body = trim(p_body), updated_at = NOW()
    WHERE id = p_answer_id;
  IF a.user_id <> auth.uid() THEN
    PERFORM log_moderation('edit', 'answer', p_answer_id::text, q_subject, a.user_id,
      jsonb_build_object('question_id', a.question_id));
  END IF;
  RETURN true;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public;

CREATE OR REPLACE FUNCTION moderate_delete_answer(p_answer_id UUID)
RETURNS BOOLEAN AS $$
DECLARE
  a RECORD;
  q_subject TEXT;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'É preciso estar logado'; END IF;
  SELECT * INTO a FROM community_answers WHERE id = p_answer_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Resposta não encontrada'; END IF;
  SELECT subject INTO q_subject FROM community_questions WHERE id = a.question_id;
  IF a.user_id <> auth.uid() AND NOT can_moderate_subject(q_subject) THEN
    RAISE EXCEPTION 'Sem permissão para excluir esta resposta';
  END IF;
  IF a.user_id <> auth.uid() THEN
    PERFORM log_moderation('delete', 'answer', p_answer_id::text, q_subject, a.user_id,
      jsonb_build_object('question_id', a.question_id, 'body_preview', left(a.body, 200)));
  END IF;
  DELETE FROM community_answers WHERE id = p_answer_id;
  RETURN true;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public;

-- Atividades --------------------------------------------------------------

CREATE OR REPLACE FUNCTION moderate_update_activity(
  p_activity_id UUID,
  p_title TEXT,
  p_description TEXT,
  p_subject TEXT,
  p_course TEXT,
  p_course_year TEXT
) RETURNS BOOLEAN AS $$
DECLARE
  act RECORD;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'É preciso estar logado'; END IF;
  SELECT * INTO act FROM activities WHERE id = p_activity_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Atividade não encontrada'; END IF;
  -- Vale a matéria atual do material: especialista não pode "puxar" um
  -- material de outra matéria para a dele só para ganhar poder sobre ele.
  IF act.user_id <> auth.uid() AND NOT can_moderate_subject(act.subject) THEN
    RAISE EXCEPTION 'Sem permissão para editar esta atividade';
  END IF;
  IF char_length(trim(p_title)) < 3 OR char_length(trim(p_title)) > 200 THEN
    RAISE EXCEPTION 'Título inválido';
  END IF;
  UPDATE activities
    SET title = trim(p_title),
        description = coalesce(p_description, ''),
        subject = trim(coalesce(p_subject, act.subject)),
        course = coalesce(p_course, ''),
        course_year = coalesce(p_course_year, ''),
        updated_at = NOW()
    WHERE id = p_activity_id;
  IF act.user_id <> auth.uid() THEN
    PERFORM log_moderation('edit', 'activity', p_activity_id::text, act.subject, act.user_id,
      jsonb_build_object('title_before', act.title, 'title_after', trim(p_title)));
  END IF;
  RETURN true;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public;

-- Exclui o registro e devolve o caminho do arquivo para o cliente remover
-- do storage (a policy abaixo permite especialista/admin remover o arquivo).
CREATE OR REPLACE FUNCTION moderate_delete_activity(p_activity_id UUID)
RETURNS TEXT AS $$
DECLARE
  act RECORD;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'É preciso estar logado'; END IF;
  SELECT * INTO act FROM activities WHERE id = p_activity_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Atividade não encontrada'; END IF;
  IF act.user_id <> auth.uid() AND NOT can_moderate_subject(act.subject) THEN
    RAISE EXCEPTION 'Sem permissão para excluir esta atividade';
  END IF;
  IF act.user_id <> auth.uid() THEN
    PERFORM log_moderation('delete', 'activity', p_activity_id::text, act.subject, act.user_id,
      jsonb_build_object('title', act.title, 'file_path', act.file_path));
  END IF;
  DELETE FROM activities WHERE id = p_activity_id;
  RETURN act.file_path;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public;

-- Arquivo da atividade: especialista da matéria ou admin pode remover o
-- arquivo do bucket ao excluir o material de outro aluno.
DROP POLICY IF EXISTS "Specialists can delete activity files" ON storage.objects;
CREATE POLICY "Specialists can delete activity files" ON storage.objects
  FOR DELETE USING (
    bucket_id = 'atividades'
    AND EXISTS (
      SELECT 1 FROM public.activities a
      WHERE a.file_path = storage.objects.name
        AND public.can_moderate_subject(a.subject)
    )
  );

-- Provas (quizzes) --------------------------------------------------------
-- A prova não tem coluna de matéria própria: a matéria é reconhecida pelo
-- curso, área, subárea ou faculdade, igual ao cartão da aba Provas.
-- O especialista edita os dados da prova (título, curso, faculdade, ano,
-- área e subárea) e pode excluir a prova da matéria dele. Editar as
-- questões e o gabarito de prova de outro aluno NÃO é liberado aqui:
-- mexer no gabarito afetaria as respostas já dadas pelos alunos.

CREATE OR REPLACE FUNCTION quiz_matches_specialist(
  p_course TEXT,
  p_area TEXT,
  p_subarea TEXT,
  p_faculty TEXT
) RETURNS BOOLEAN AS $$
  SELECT is_community_admin()
      OR is_specialist_of(p_course)
      OR is_specialist_of(p_area)
      OR is_specialist_of(p_subarea)
      OR is_specialist_of(p_faculty);
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public;

CREATE OR REPLACE FUNCTION moderate_update_quiz(
  p_quiz_id UUID,
  p_title TEXT,
  p_description TEXT,
  p_course TEXT,
  p_faculty TEXT,
  p_course_year TEXT,
  p_area TEXT,
  p_subarea TEXT
) RETURNS BOOLEAN AS $$
DECLARE
  qz RECORD;
  matched_subject TEXT;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'É preciso estar logado'; END IF;
  SELECT * INTO qz FROM quizzes WHERE id = p_quiz_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Prova não encontrada'; END IF;
  IF qz.user_id <> auth.uid()
     AND NOT quiz_matches_specialist(qz.course, qz.area_of_interest, qz.subarea_of_interest, qz.faculty) THEN
    RAISE EXCEPTION 'Sem permissão para editar esta prova';
  END IF;
  IF char_length(trim(p_title)) < 3 THEN
    RAISE EXCEPTION 'Título inválido';
  END IF;
  matched_subject := coalesce(nullif(trim(qz.course), ''), nullif(trim(qz.area_of_interest), ''),
                              nullif(trim(qz.subarea_of_interest), ''), coalesce(qz.faculty, ''));
  UPDATE quizzes
    SET title = trim(p_title),
        description = coalesce(p_description, ''),
        course = coalesce(p_course, ''),
        faculty = coalesce(p_faculty, ''),
        course_year = coalesce(p_course_year, ''),
        area_of_interest = coalesce(p_area, ''),
        subarea_of_interest = coalesce(p_subarea, '')
    WHERE id = p_quiz_id;
  IF qz.user_id <> auth.uid() THEN
    PERFORM log_moderation('edit', 'quiz', p_quiz_id::text, matched_subject, qz.user_id,
      jsonb_build_object('title_before', qz.title, 'title_after', trim(p_title)));
  END IF;
  RETURN true;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public;

CREATE OR REPLACE FUNCTION moderate_delete_quiz(p_quiz_id UUID)
RETURNS BOOLEAN AS $$
DECLARE
  qz RECORD;
  matched_subject TEXT;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'É preciso estar logado'; END IF;
  SELECT * INTO qz FROM quizzes WHERE id = p_quiz_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Prova não encontrada'; END IF;
  IF qz.user_id <> auth.uid()
     AND NOT quiz_matches_specialist(qz.course, qz.area_of_interest, qz.subarea_of_interest, qz.faculty) THEN
    RAISE EXCEPTION 'Sem permissão para excluir esta prova';
  END IF;
  matched_subject := coalesce(nullif(trim(qz.course), ''), nullif(trim(qz.area_of_interest), ''),
                              nullif(trim(qz.subarea_of_interest), ''), coalesce(qz.faculty, ''));
  IF qz.user_id <> auth.uid() THEN
    PERFORM log_moderation('delete', 'quiz', p_quiz_id::text, matched_subject, qz.user_id,
      jsonb_build_object('title', qz.title));
  END IF;
  DELETE FROM quizzes WHERE id = p_quiz_id;
  RETURN true;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public;

-- Histórico para o painel do Juliano ---------------------------------------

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
  IF NOT is_community_admin() THEN
    RAISE EXCEPTION 'Acesso restrito ao administrador';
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

REVOKE ALL ON FUNCTION is_specialist_of(TEXT) FROM PUBLIC;
REVOKE ALL ON FUNCTION can_moderate_subject(TEXT) FROM PUBLIC;
REVOKE ALL ON FUNCTION log_moderation(TEXT, TEXT, TEXT, TEXT, UUID, JSONB) FROM PUBLIC;
REVOKE ALL ON FUNCTION moderate_update_question(UUID, TEXT, TEXT) FROM PUBLIC;
REVOKE ALL ON FUNCTION moderate_delete_question(UUID) FROM PUBLIC;
REVOKE ALL ON FUNCTION moderate_update_answer(UUID, TEXT) FROM PUBLIC;
REVOKE ALL ON FUNCTION moderate_delete_answer(UUID) FROM PUBLIC;
REVOKE ALL ON FUNCTION moderate_update_activity(UUID, TEXT, TEXT, TEXT, TEXT, TEXT) FROM PUBLIC;
REVOKE ALL ON FUNCTION moderate_delete_activity(UUID) FROM PUBLIC;
REVOKE ALL ON FUNCTION quiz_matches_specialist(TEXT, TEXT, TEXT, TEXT) FROM PUBLIC;
REVOKE ALL ON FUNCTION moderate_update_quiz(UUID, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT) FROM PUBLIC;
REVOKE ALL ON FUNCTION moderate_delete_quiz(UUID) FROM PUBLIC;
REVOKE ALL ON FUNCTION admin_moderation_log(INTEGER) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION is_specialist_of(TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION can_moderate_subject(TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION moderate_update_question(UUID, TEXT, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION moderate_delete_question(UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION moderate_update_answer(UUID, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION moderate_delete_answer(UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION moderate_update_activity(UUID, TEXT, TEXT, TEXT, TEXT, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION moderate_delete_activity(UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION moderate_update_quiz(UUID, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION moderate_delete_quiz(UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION admin_moderation_log(INTEGER) TO authenticated;
