-- Imagem/ícone do card escolhido pelo dono do quiz/flashcards.
-- Valor: "icon:<nome>" (ícone pronto) ou data URL pequena da
-- imagem enviada. Nulo = livrinho padrão.
alter table public.quizzes
  add column if not exists cover_icon text;
