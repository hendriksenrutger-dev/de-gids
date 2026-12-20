-- =====================================================================
--  De gids — opzetten in Supabase
--
--  Plak dit hele bestand in de SQL Editor van je Supabase-project en
--  klik op Run. Je mag het vaker draaien: bestaande onderdelen worden
--  bijgewerkt en je sleutels blijven hetzelfde.
--
--  Alles heet "gids…", zodat het los staat van je andere apps.
--
--  Werkt ook als je eerder de andere versie van dit script (uit PR #1)
--  hebt gedraaid: je links blijven hetzelfde en de oude onderdelen van
--  die versie worden opgeruimd.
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

-- Per rol maar één sleutel (ook voor een tabel uit de eerdere versie)
create unique index if not exists gids_keys_role_key on public.gids_keys (role);

-- Sleutels alleen aanmaken als ze nog niet bestaan (64 hex-tekens).
insert into public.gids_keys (role, key)
select r, replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', '')
from unnest(array['owner', 'viewer']) as r
where not exists (select 1 from public.gids_keys k where k.role = r);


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
alter table public.gids_items alter column created set default (extract(epoch from now()) * 1000)::bigint;
alter table public.gids_items alter column updated set default (extract(epoch from now()) * 1000)::bigint;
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

-- Opruimen: trigger en functie uit de eerdere versie (PR #1)
drop trigger if exists gids_viewer_guard on public.gids_items;
drop function if exists public.gids_viewer_guard();

drop trigger if exists gids_items_guard on public.gids_items;
create trigger gids_items_guard
  before update on public.gids_items
  for each row execute function public.gids_items_guard();


-- ---------- Opslag voor de videobestanden ----------
insert into storage.buckets (id, name, public, file_size_limit)
values ('gids', 'gids', false, 52428800)
on conflict (id) do update set public = false, file_size_limit = 52428800;

-- Opruimen: storage-regels uit de eerdere versie (PR #1)
drop policy if exists gids_files_select on storage.objects;
drop policy if exists gids_files_insert on storage.objects;
drop policy if exists gids_files_update on storage.objects;
drop policy if exists gids_files_delete on storage.objects;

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
