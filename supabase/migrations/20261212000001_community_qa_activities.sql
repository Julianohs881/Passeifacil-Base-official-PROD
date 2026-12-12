-- Comunidade Passei Fácil: Perguntas e respostas (gratuito, só comunidade)
-- e Atividades (materiais enviados, download Premium na interface).
-- Aplicar manualmente no Supabase de HOMOLOGAÇÃO antes de promover.

-- Perguntas da comunidade
CREATE TABLE IF NOT EXISTS community_questions (
  id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  title TEXT NOT NULL CHECK (char_length(title) BETWEEN 5 AND 200),
  body TEXT NOT NULL DEFAULT '',
  subject TEXT NOT NULL DEFAULT '',
  course TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
  updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

-- Respostas da comunidade (sem IA: só alunos respondem)
CREATE TABLE IF NOT EXISTS community_answers (
  id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  question_id UUID NOT NULL REFERENCES community_questions(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  body TEXT NOT NULL CHECK (char_length(body) BETWEEN 1 AND 5000),
  created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
  updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

-- Votos de confiança: um voto por usuário por resposta, podendo trocar
CREATE TABLE IF NOT EXISTS community_answer_votes (
  answer_id UUID NOT NULL REFERENCES community_answers(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  trust BOOLEAN NOT NULL,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
  PRIMARY KEY (answer_id, user_id)
);

-- Denúncias de perguntas ou respostas
CREATE TABLE IF NOT EXISTS community_reports (
  id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  reporter_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  question_id UUID REFERENCES community_questions(id) ON DELETE CASCADE,
  answer_id UUID REFERENCES community_answers(id) ON DELETE CASCADE,
  reason TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
  CHECK (question_id IS NOT NULL OR answer_id IS NOT NULL)
);

-- Atividades e materiais enviados pelos alunos (arquivo no bucket "atividades")
CREATE TABLE IF NOT EXISTS activities (
  id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  title TEXT NOT NULL CHECK (char_length(title) BETWEEN 3 AND 200),
  description TEXT NOT NULL DEFAULT '',
  subject TEXT NOT NULL DEFAULT '',
  course TEXT NOT NULL DEFAULT '',
  course_year TEXT NOT NULL DEFAULT '',
  file_path TEXT NOT NULL,
  file_name TEXT NOT NULL DEFAULT '',
  file_type TEXT NOT NULL DEFAULT '',
  file_size BIGINT NOT NULL DEFAULT 0,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
  updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_community_questions_created_at ON community_questions(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_community_questions_subject ON community_questions(subject);
CREATE INDEX IF NOT EXISTS idx_community_answers_question_id ON community_answers(question_id);
CREATE INDEX IF NOT EXISTS idx_community_answers_user_id ON community_answers(user_id);
CREATE INDEX IF NOT EXISTS idx_community_answer_votes_answer_id ON community_answer_votes(answer_id);
CREATE INDEX IF NOT EXISTS idx_activities_created_at ON activities(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_activities_subject ON activities(subject);

ALTER TABLE community_questions ENABLE ROW LEVEL SECURITY;
ALTER TABLE community_answers ENABLE ROW LEVEL SECURITY;
ALTER TABLE community_answer_votes ENABLE ROW LEVEL SECURITY;
ALTER TABLE community_reports ENABLE ROW LEVEL SECURITY;
ALTER TABLE activities ENABLE ROW LEVEL SECURITY;

-- Leitura pública (perguntas, respostas, votos e metadados das atividades)
CREATE POLICY "Anyone can view community questions" ON community_questions
  FOR SELECT USING (true);
CREATE POLICY "Anyone can view community answers" ON community_answers
  FOR SELECT USING (true);
CREATE POLICY "Anyone can view answer votes" ON community_answer_votes
  FOR SELECT USING (true);
CREATE POLICY "Anyone can view activities metadata" ON activities
  FOR SELECT USING (true);

-- Escrita só autenticado e dono do registro
CREATE POLICY "Users can insert their own questions" ON community_questions
  FOR INSERT WITH CHECK (auth.uid() = user_id);
CREATE POLICY "Users can update their own questions" ON community_questions
  FOR UPDATE USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
CREATE POLICY "Users can delete their own questions" ON community_questions
  FOR DELETE USING (auth.uid() = user_id);

CREATE POLICY "Users can insert their own answers" ON community_answers
  FOR INSERT WITH CHECK (auth.uid() = user_id);
CREATE POLICY "Users can update their own answers" ON community_answers
  FOR UPDATE USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
CREATE POLICY "Users can delete their own answers" ON community_answers
  FOR DELETE USING (auth.uid() = user_id);

CREATE POLICY "Users can insert their own votes" ON community_answer_votes
  FOR INSERT WITH CHECK (auth.uid() = user_id);
CREATE POLICY "Users can update their own votes" ON community_answer_votes
  FOR UPDATE USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
CREATE POLICY "Users can delete their own votes" ON community_answer_votes
  FOR DELETE USING (auth.uid() = user_id);

CREATE POLICY "Users can insert their own reports" ON community_reports
  FOR INSERT WITH CHECK (auth.uid() = reporter_id);
CREATE POLICY "Users can view their own reports" ON community_reports
  FOR SELECT USING (auth.uid() = reporter_id);

CREATE POLICY "Users can insert their own activities" ON activities
  FOR INSERT WITH CHECK (auth.uid() = user_id);
CREATE POLICY "Users can update their own activities" ON activities
  FOR UPDATE USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
CREATE POLICY "Users can delete their own activities" ON activities
  FOR DELETE USING (auth.uid() = user_id);

-- updated_at automático (função já existe de migration anterior; recria por segurança)
CREATE OR REPLACE FUNCTION update_updated_at_column()
RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = NOW();
  RETURN NEW;
END;
$$ language 'plpgsql';

DROP TRIGGER IF EXISTS update_community_questions_updated_at ON community_questions;
CREATE TRIGGER update_community_questions_updated_at
  BEFORE UPDATE ON community_questions
  FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

DROP TRIGGER IF EXISTS update_community_answers_updated_at ON community_answers;
CREATE TRIGGER update_community_answers_updated_at
  BEFORE UPDATE ON community_answers
  FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

DROP TRIGGER IF EXISTS update_activities_updated_at ON activities;
CREATE TRIGGER update_activities_updated_at
  BEFORE UPDATE ON activities
  FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

-- Bucket de arquivos das atividades.
-- LIMITAÇÃO CONHECIDA: o bucket é público para o download funcionar com URL
-- pública; a interface só mostra o link de abrir/baixar para Premium, mas
-- quem tiver a URL direta do arquivo consegue acessá-lo. Para restringir de
-- verdade por plano, migrar para bucket privado com URLs assinadas geradas
-- por Edge Function que confira a assinatura antes de assinar.
INSERT INTO storage.buckets (id, name, public)
VALUES ('atividades', 'atividades', true)
ON CONFLICT (id) DO NOTHING;

CREATE POLICY "Anyone can view activity files" ON storage.objects
  FOR SELECT USING (bucket_id = 'atividades');

CREATE POLICY "Users can upload activity files to their folder" ON storage.objects
  FOR INSERT WITH CHECK (
    bucket_id = 'atividades'
    AND auth.uid() IS NOT NULL
    AND (storage.foldername(name))[1] = auth.uid()::text
  );

CREATE POLICY "Users can update their own activity files" ON storage.objects
  FOR UPDATE USING (
    bucket_id = 'atividades'
    AND (storage.foldername(name))[1] = auth.uid()::text
  );

CREATE POLICY "Users can delete their own activity files" ON storage.objects
  FOR DELETE USING (
    bucket_id = 'atividades'
    AND (storage.foldername(name))[1] = auth.uid()::text
  );
