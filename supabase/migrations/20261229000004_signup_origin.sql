-- Origem do cadastro para o CRM (Google Analytics/UTM, 29/12/2026).
-- Aplicar SO no Supabase de HOMOLOGACAO. Sem apagar dado.
ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS signup_utm_source TEXT,
  ADD COLUMN IF NOT EXISTS signup_utm_medium TEXT,
  ADD COLUMN IF NOT EXISTS signup_utm_campaign TEXT,
  ADD COLUMN IF NOT EXISTS signup_referrer TEXT;
