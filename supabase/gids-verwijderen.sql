-- De gids — helemaal verwijderen uit Supabase
-- STAP 1 (eerst!): ga in Supabase naar Storage, klik bij de bucket "gids" op ⋯ en kies "Delete bucket".
--                  Dat verwijdert ook alle videobestanden. (Via SQL mag Supabase dat niet.)
-- STAP 2: plak dit script in de SQL Editor en klik op Run.
-- Cucina, FitnessApp en je andere apps blijven onaangetast: alles hieronder heet "gids".

drop policy if exists gids_files_select on storage.objects;
drop policy if exists gids_files_insert on storage.objects;
drop policy if exists gids_files_update on storage.objects;
drop policy if exists gids_files_delete on storage.objects;

drop table if exists public.gids_items cascade;
drop function if exists public.gids_viewer_guard();
drop table if exists public.gids_keys cascade;
drop function if exists public.gids_role();

-- Controle: dit moet niets opleveren
select table_name from information_schema.tables where table_schema = 'public' and table_name like 'gids%';
