-- =====================================================================
--  De gids — opzetten in Supabase
--
--  Plak dit hele bestand in de SQL Editor van je Supabase-project en
--  klik op Run. Je mag het vaker draaien: bestaande onderdelen worden
--  bijgewerkt en je sleutels blijven hetzelfde.
--
--  Alles heet "gids…", zodat het los staat van je andere apps.
--  Weer weghalen: zie gids-verwijderen.sql.
--
--  Onderaan verschijnen je twee links:
--    owner  = jouw link (alles mag)
--    viewer = link voor de ander (kijken en categorie veranderen)
--
--  GELEKTE VIEWER-LINK VERVANGEN
--  Draai dit (alleen deze twee regels) in de SQL Editor:
--
--    update public.gids_keys
--       set key = replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', '')
--     where role = 'viewer';
--    select role, 'https://hendriksenrutger-dev.github.io/de-gids/#k=' || key as link
--      from public.gids_keys order by role;
--
--  De oude viewer-link werkt dan meteen niet meer. Stuur de nieuwe link
--  naar de ander. (Voor je eigen link: zelfde, met role = 'owner'.)
-- =====================================================================


-- ---------- Sleutels ----------
create table if not exists public.gids_keys (
  role       text primary key check (role in ('owner', 'viewer')),
  key        text not null unique check (key ~ '^[0-9a-f]{64}$'),
  created_at timestamptz not null default now()
);
alter table public.gids_keys enable row level security;
-- Geen policies en geen rechten: via de API is deze tabel onzichtbaar.
revoke all on table public.gids_keys from public, anon, authenticated;

-- Sleutels alleen aanmaken als ze nog niet bestaan (64 hex-tekens).
insert into public.gids_keys (role, key)
select r, replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', '')
from unnest(array['owner', 'viewer']) as r
on conflict (role) do nothing;


-- ---------- Rol bepalen uit de header x-gids-key ----------
create or replace function public.gids_role()
returns text
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select k.role
  from public.gids_keys k
  where k.key = (nullif(current_setting('request.headers', true), '')::json ->> 'x-gids-key')
  limit 1
$$;
revoke all on function public.gids_role() from public;
grant execute on function public.gids_role() to anon, authenticated;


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
revoke all on table public.gids_items from public, anon, authenticated;
grant select, insert, update, delete on table public.gids_items to anon, authenticated;

drop policy if exists gids_items_select on public.gids_items;
drop policy if exists gids_items_insert on public.gids_items;
drop policy if exists gids_items_update on public.gids_items;
drop policy if exists gids_items_delete on public.gids_items;

create policy gids_items_select on public.gids_items
  for select to anon, authenticated
  using (public.gids_role() in ('owner', 'viewer'));

create policy gids_items_insert on public.gids_items
  for insert to anon, authenticated
  with check (public.gids_role() = 'owner');

create policy gids_items_update on public.gids_items
  for update to anon, authenticated
  using (public.gids_role() in ('owner', 'viewer'))
  with check (public.gids_role() in ('owner', 'viewer'));

create policy gids_items_delete on public.gids_items
  for delete to anon, authenticated
  using (public.gids_role() = 'owner');

-- Viewer mag alleen cat (en updated) veranderen: de rest wordt teruggezet.
-- Geldt alleen voor verzoeken via de API (anon/authenticated), niet voor
-- wijzigingen die jij zelf in de SQL Editor of de Table Editor doet.
create or replace function public.gids_items_guard()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  if current_user in ('anon', 'authenticated') and public.gids_role() is distinct from 'owner' then
    new.id      := old.id;
    new.title   := old.title;
    new.note    := old.note;
    new.url     := old.url;
    new.path    := old.path;
    new.type    := old.type;
    new.thumb   := old.thumb;
    new.created := old.created;
  end if;
  return new;
end
$$;
revoke all on function public.gids_items_guard() from public;

drop trigger if exists gids_items_guard on public.gids_items;
create trigger gids_items_guard
  before update on public.gids_items
  for each row execute function public.gids_items_guard();


-- ---------- Opslag voor de videobestanden ----------
insert into storage.buckets (id, name, public, file_size_limit)
values ('gids', 'gids', false, 52428800)
on conflict (id) do update set public = false, file_size_limit = 52428800;

drop policy if exists gids_storage_select on storage.objects;
drop policy if exists gids_storage_insert on storage.objects;
drop policy if exists gids_storage_update on storage.objects;
drop policy if exists gids_storage_delete on storage.objects;

create policy gids_storage_select on storage.objects
  for select to anon, authenticated
  using (bucket_id = 'gids' and public.gids_role() in ('owner', 'viewer'));

create policy gids_storage_insert on storage.objects
  for insert to anon, authenticated
  with check (bucket_id = 'gids' and public.gids_role() = 'owner');

create policy gids_storage_update on storage.objects
  for update to anon, authenticated
  using (bucket_id = 'gids' and public.gids_role() = 'owner')
  with check (bucket_id = 'gids' and public.gids_role() = 'owner');

create policy gids_storage_delete on storage.objects
  for delete to anon, authenticated
  using (bucket_id = 'gids' and public.gids_role() = 'owner');


-- ---------- Je links ----------
select role,
       'https://hendriksenrutger-dev.github.io/de-gids/#k=' || key as link
from public.gids_keys
order by role;
