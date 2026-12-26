-- Remove sobrecargas antigas que criavam duelo sem questões e aceite sem trava Premium/token.
DROP FUNCTION IF EXISTS public.create_duel(TEXT, UUID, INTEGER);
DROP FUNCTION IF EXISTS public.accept_duel(UUID);
NOTIFY pgrst, 'reload schema';
