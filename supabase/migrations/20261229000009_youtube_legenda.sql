-- Quiz/flashcards a partir de link do YouTube, só pela legenda
-- (homologação, 29/12/2026). Guarda a origem do vídeo e o
-- minuto de cada questão/cartão para voltar no trecho.
ALTER TABLE public.questions
  ADD COLUMN IF NOT EXISTS source_url TEXT,
  ADD COLUMN IF NOT EXISTS source_start_seconds INTEGER;

ALTER TABLE public.quizzes
  ADD COLUMN IF NOT EXISTS youtube_video_id TEXT,
  ADD COLUMN IF NOT EXISTS youtube_title TEXT,
  ADD COLUMN IF NOT EXISTS youtube_channel TEXT;
