-- =====================================================================
--  De gids — alles weer verwijderen uit Supabase
--
--  EERST: ga in het Supabase-dashboard naar Storage, open de bucket
--  'gids', maak hem leeg en verwijder hem (Empty bucket, dan Delete
--  bucket). Supabase blokkeert het verwijderen van opslagbestanden via
--  SQL, dus dat kan alleen in het dashboard.
--
--  DAARNA: plak dit bestand in de SQL Editor en klik op Run.
--  Je andere apps (zoals FitnessApp) worden niet aangeraakt.
--  Let op: de filmpjes zijn daarna voorgoed weg.
-- =====================================================================

-- Versie met inloggen
drop policy if exists gids_storage_huishouden on storage.objects;

-- Open versie
drop policy if exists gids_storage_iedereen on storage.objects;

-- Namen uit eerdere versies, voor het geval die nog bestaan
drop policy if exists gids_storage_select on storage.objects;
drop policy if exists gids_storage_insert on storage.objects;
drop policy if exists gids_storage_update on storage.objects;
drop policy if exists gids_storage_delete on storage.objects;
drop policy if exists gids_files_select on storage.objects;
drop policy if exists gids_files_insert on storage.objects;
drop policy if exists gids_files_update on storage.objects;
drop policy if exists gids_files_delete on storage.objects;
drop trigger if exists gids_items_guard on public.gids_items;
drop trigger if exists gids_viewer_guard on public.gids_items;

-- Policies op gids_items verdwijnen samen met de tabel.
drop table if exists public.gids_items;
drop table if exists public.gids_keys;

drop function if exists public.gids_items_guard();
drop function if exists public.gids_viewer_guard();
drop function if exists public.gids_role();
