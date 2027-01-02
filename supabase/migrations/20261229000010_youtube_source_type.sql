-- Correcao do salvamento logado do YouTube (homologacao,
-- 29/12/2026): o frontend grava source_type =
-- 'youtube_legenda' nas questoes/cartões gerados da legenda,
-- mas a regra antiga da tabela nao aceitava esse valor e o
-- insert inteiro falhava depois da geracao. Amplia a lista
-- mantendo todos os valores anteriores.
ALTER TABLE public.questions
  DROP CONSTRAINT IF EXISTS questions_source_type_check;

ALTER TABLE public.questions
  ADD CONSTRAINT questions_source_type_check
  CHECK ((source_type = ANY (ARRAY[
    'comunidade'::text,
    'aluno'::text,
    'grupo'::text,
    'prova_oficial'::text,
    'importacao'::text,
    'manual'::text,
    'outro'::text,
    'youtube_legenda'::text
  ])));
