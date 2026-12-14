-- Limite de IA do assinante comum renovando todo mês.
-- Migration aditiva: só adiciona a coluna do mês de referência.
-- Nenhum contador é zerado na mão e nenhum dado é apagado.
--
-- Como funciona: profiles.ai_questions_created passa a ser o uso do
-- mês guardado em profiles.ai_questions_month (formato AAAA-MM, mês
-- civil de America/Sao_Paulo). Quando o mês corrente é diferente do
-- mês guardado, a interface entende o uso como zero e, na próxima
-- geração, grava o mês novo com a contagem daquele mês. A sobra não
-- acumula: o teto continua 50 em cada mês. Sem tarefa agendada.
--
-- Transição: a coluna nasce vazia para todo mundo, então quem estava
-- travado no teto acumulado antigo começa o ciclo limpo no mês da
-- virada, sem punição permanente. O valor antigo do contador só é
-- substituído quando a pessoa gerar de novo, já no ciclo mensal.
-- Administrador continua com IA ilimitada e sem contador.

ALTER TABLE profiles
  ADD COLUMN IF NOT EXISTS ai_questions_month TEXT;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'profiles_ai_questions_month_format'
  ) THEN
    ALTER TABLE profiles
      ADD CONSTRAINT profiles_ai_questions_month_format
      CHECK (ai_questions_month IS NULL OR ai_questions_month ~ '^[0-9]{4}-(0[1-9]|1[0-2])$');
  END IF;
END $$;

COMMENT ON COLUMN profiles.ai_questions_month IS
  'Mes de referencia (AAAA-MM, America/Sao_Paulo) do contador ai_questions_created. Mes diferente do corrente significa ciclo mensal novo, uso zero.';

NOTIFY pgrst, 'reload schema';
