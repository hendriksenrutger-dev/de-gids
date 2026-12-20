-- =====================================================================
--  De gids — opzetten in Supabase (open versie)
--
--  Plak dit hele bestand in de SQL Editor van je Supabase-project en
--  klik op Run. Je mag het vaker draaien. Bestaande filmpjes blijven
--  staan.
--
--  LET OP: iedereen die De gids opent, mag alles: kijken, toevoegen,
--  bewerken, verplaatsen en verwijderen. Er is geen code of link meer.
--  Het adres van de app is openbaar te vinden, dus ook vreemden kunnen
--  dit doen. Zo heb je het zelf gekozen.
--
--  Werkt ook als je eerder een versie met persoonlijke links hebt
--  gedraaid: de sleutels, controles en oude regels daarvan worden
--  opgeruimd (de oude links werken daarna niet meer, maar zijn ook niet
--  meer nodig).
--
--  Alles heet "gids…", zodat het los staat van je andere apps.
--  Weer weghalen: zie gids-verwijderen.sql.
-- =====================================================================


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
grant select, insert, update, delete on table public.gids_items to anon, authenticated;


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


-- ---------- Iedereen mag alles ----------
drop policy if exists gids_items_iedereen on public.gids_items;
create policy gids_items_iedereen on public.gids_items
  for all to anon, authenticated
  using (true)
  with check (true);


-- ---------- Opslag voor de videobestanden (max 50 MB per bestand) ----------
insert into storage.buckets (id, name, public, file_size_limit)
values ('gids', 'gids', false, 52428800)
on conflict (id) do update set public = false, file_size_limit = 52428800;

drop policy if exists gids_storage_iedereen on storage.objects;
create policy gids_storage_iedereen on storage.objects
  for all to anon, authenticated
  using (bucket_id = 'gids')
  with check (bucket_id = 'gids');


select 'De gids staat klaar. Iedereen die de app opent, kan alles zien en aanpassen.' as klaar;
