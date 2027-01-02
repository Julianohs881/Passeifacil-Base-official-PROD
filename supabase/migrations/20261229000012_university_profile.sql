-- Comunidade nova (homologação): faculdade do aluno no perfil, para
-- a Comunidade abrir filtrada pela turma dele. Curso, turma/ano e
-- matéria já existiam (cadastro leve). Nada é apagado.
alter table public.profiles
  add column if not exists university text;
