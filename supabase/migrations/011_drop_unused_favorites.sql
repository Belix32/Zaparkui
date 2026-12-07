-- ====================================================================
-- ZAPARKUI — 011_drop_unused_favorites
-- The `favorites` Supabase table is unused: the frontend keeps favorites
-- in localStorage (hooks/useFavorites.ts); the Supabase favorites
-- repository (lib/repositories/favorites.ts) was removed. Drop the table.
-- ====================================================================
DROP TABLE IF EXISTS public.favorites CASCADE;
