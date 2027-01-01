-- =====================================================================
--  De gids — opzetten in Supabase (met inloggen)
--
--  VOLGORDE - belangrijk:
--   1. Eerst de nieuwe versie van De gids live (met inlogscherm).
--   2. Open De gids, log in en controleer dat je filmpjes er staan.
--   3. Pas dan dit hele bestand in de SQL Editor plakken en op Run klikken.
--
--  Daarna kunnen alleen accounts op de lijst public.toegestane_gebruikers
--  (gemaakt met beveiliging.sql van Cucina) erbij. Bestaande filmpjes
--  blijven staan. Je mag het vaker draaien.
--
--  Let op: dezelfde lijst geldt voor Cucina, Boodschappen en Energie.
--  Wie je toevoegt, krijgt dus ook toegang tot die apps.
--
--  Weer weghalen: zie gids-verwijderen.sql.
-- =====================================================================


-- ---------- Controle vooraf: sluit niemand per ongeluk buiten ----------
do $$
begin
  if to_regprocedure('public.is_toegestaan()') is null then
    raise exception 'Functie is_toegestaan() ontbreekt: voer eerst beveiliging.sql van Cucina uit.';
  end if;
  if not exists (select 1 from public.toegestane_gebruikers) then
    raise exception 'De lijst toegestane_gebruikers is leeg: anders sluit je jezelf buiten.';
  end if;
end $$;


-- ---------- Filmpjes ----------
create table if not exists public.gids_items (
  id      text primary key,
  cat     text not null check (cat in ('wel', 'misschien', 'niet')),
  title   text not null default '',
  note    text not null default '',
  url     text,
  path    text,
  type    text,
  thumb   text,
  created bigint not null default (extract(epoch from now()) * 1000)::bigint,
  updated bigint not null default (extract(epoch from now()) * 1000)::bigint
);
alter table public.gids_items enable row level security;
alter table public.gids_items alter column created set default (extract(epoch from now()) * 1000)::bigint;
alter table public.gids_items alter column updated set default (extract(epoch from now()) * 1000)::bigint;
revoke all on table public.gids_items from public, anon, authenticated;
grant select, insert, update, delete on table public.gids_items to authenticated;


-- ---------- Opruimen: versies met persoonlijke links ----------
drop policy if exists gids_items_select on public.gids_items;
drop policy if exists gids_items_insert on public.gids_items;
drop policy if exists gids_items_update on public.gids_items;
drop policy if exists gids_items_delete on public.gids_items;

drop trigger if exists gids_items_guard on public.gids_items;
drop function if exists public.gids_items_guard();
drop trigger if exists gids_viewer_guard on public.gids_items;
drop function if exists public.gids_viewer_guard();

drop policy if exists gids_storage_select on storage.objects;
drop policy if exists gids_storage_insert on storage.objects;
drop policy if exists gids_storage_update on storage.objects;
drop policy if exists gids_storage_delete on storage.objects;
drop policy if exists gids_files_select on storage.objects;
drop policy if exists gids_files_insert on storage.objects;
drop policy if exists gids_files_update on storage.objects;
drop policy if exists gids_files_delete on storage.objects;

drop function if exists public.gids_role();
drop table if exists public.gids_keys;


-- ---------- Alleen accounts op de lijst ----------
drop policy if exists gids_items_iedereen on public.gids_items;
drop policy if exists gids_items_huishouden on public.gids_items;
create policy gids_items_huishouden on public.gids_items
  for all to authenticated
  using (public.is_toegestaan())
  with check (public.is_toegestaan());


-- ---------- Opslag voor de videobestanden (max 50 MB per bestand) ----------
insert into storage.buckets (id, name, public, file_size_limit)
values ('gids', 'gids', false, 52428800)
on conflict (id) do update set public = false, file_size_limit = 52428800;

drop policy if exists gids_storage_iedereen on storage.objects;
drop policy if exists gids_storage_huishouden on storage.objects;
create policy gids_storage_huishouden on storage.objects
  for all to authenticated
  using (bucket_id = 'gids' and public.is_toegestaan())
  with check (bucket_id = 'gids' and public.is_toegestaan());


-- Deze accounts kunnen nu bij De gids:
select u.email as heeft_toegang
from public.toegestane_gebruikers t join auth.users u on u.id = t.user_id;
