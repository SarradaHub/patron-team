-- Modelo compartilhado com o pickup-game-manager no mesmo Postgres.
-- people + person_profiles + goalkeepers (1:1), sessions por data e local, attendances.
-- players, peladas e pelada_players viram views de leitura legado.
-- Escrita do patron-team só pela função sync-pelada (service role), via as funções abaixo.

create table if not exists public.people (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  joined_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.person_profiles (
  person_id uuid primary key references public.people (id) on delete cascade,
  phone text,
  date_of_birth date,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.goalkeepers (
  person_id uuid primary key references public.people (id) on delete cascade,
  goalkeeper_only boolean not null default false,
  prefer_goalkeeper boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.sessions (
  id uuid primary key default gen_random_uuid(),
  played_on date not null,
  location text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint sessions_played_on_location_key unique (played_on, location)
);

create table if not exists public.attendances (
  id uuid primary key default gen_random_uuid(),
  session_id uuid not null references public.sessions (id) on delete cascade,
  person_id uuid not null references public.people (id) on delete cascade,
  role text not null default 'line' check (role in ('line', 'goalkeeper')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint attendances_session_id_person_id_key unique (session_id, person_id)
);

create index if not exists attendances_person_id_idx on public.attendances (person_id);

alter table public.people enable row level security;
alter table public.person_profiles enable row level security;
alter table public.goalkeepers enable row level security;
alter table public.sessions enable row level security;
alter table public.attendances enable row level security;

-- Dados do elenco e da presença anteriores.
do $$
begin
  if to_regclass('public.players') is not null
     and (select relkind from pg_class where oid = 'public.players'::regclass) = 'r' then
    insert into public.people (id, name, joined_at)
    select id, name, joined_at from public.players
    on conflict (id) do nothing;

    insert into public.goalkeepers (person_id, goalkeeper_only, prefer_goalkeeper)
    select id, goalkeeper_only, prefer_goalkeeper from public.players
    on conflict (person_id) do nothing;

    insert into public.sessions (id, played_on, location)
    select id, played_on, 'COPM' from public.peladas
    on conflict do nothing;

    insert into public.attendances (id, session_id, person_id, role)
    select id, pelada_id, player_id, role from public.pelada_players
    on conflict do nothing;

    drop table public.pelada_players;
    drop table public.peladas;
    drop table public.players;
  end if;
end
$$;

create or replace view public.players with (security_invoker = true) as
select p.id,
       p.name,
       coalesce(g.goalkeeper_only, false) as goalkeeper_only,
       coalesce(g.prefer_goalkeeper, false) as prefer_goalkeeper,
       p.joined_at
from public.people p
left join public.goalkeepers g on g.person_id = p.id;

create or replace view public.peladas with (security_invoker = true) as
select id, played_on, location from public.sessions;

create or replace view public.pelada_players with (security_invoker = true) as
select id, session_id as pelada_id, person_id as player_id, role from public.attendances;

-- p_people: [{ id, name, goalkeeper_only, prefer_goalkeeper, joined_at }]
create or replace function public.sync_people(p_people jsonb)
returns integer
language plpgsql
set search_path = public
as $$
begin
  insert into people (id, name, joined_at)
  select (e ->> 'id')::uuid, e ->> 'name', coalesce((e ->> 'joined_at')::timestamptz, now())
  from jsonb_array_elements(coalesce(p_people, '[]'::jsonb)) e
  on conflict (id) do update set name = excluded.name, updated_at = now();

  insert into goalkeepers (person_id, goalkeeper_only, prefer_goalkeeper)
  select (e ->> 'id')::uuid,
         coalesce((e ->> 'goalkeeper_only')::boolean, false),
         coalesce((e ->> 'prefer_goalkeeper')::boolean, false)
  from jsonb_array_elements(coalesce(p_people, '[]'::jsonb)) e
  on conflict (person_id) do update
    set goalkeeper_only = excluded.goalkeeper_only,
        prefer_goalkeeper = excluded.prefer_goalkeeper,
        updated_at = now();

  return jsonb_array_length(coalesce(p_people, '[]'::jsonb));
end;
$$;

-- Substitui a presença da sessão numa transação. O upsert da sessão trava a linha,
-- então registros concorrentes do mesmo dia e local rodam em série.
create or replace function public.register_attendance(p_played_on date, p_location text, p_people jsonb)
returns jsonb
language plpgsql
set search_path = public
as $$
declare
  v_session_id uuid;
  v_count integer;
begin
  perform sync_people(p_people);

  insert into sessions (played_on, location)
  values (p_played_on, coalesce(nullif(trim(p_location), ''), 'COPM'))
  on conflict (played_on, location) do update set updated_at = now()
  returning id into v_session_id;

  delete from attendances where session_id = v_session_id;

  insert into attendances (session_id, person_id, role)
  select v_session_id,
         (e ->> 'id')::uuid,
         case
           when coalesce((e ->> 'goalkeeper_only')::boolean, false)
             or coalesce((e ->> 'prefer_goalkeeper')::boolean, false) then 'goalkeeper'
           else 'line'
         end
  from jsonb_array_elements(coalesce(p_people, '[]'::jsonb)) e;

  get diagnostics v_count = row_count;
  return jsonb_build_object('session_id', v_session_id, 'count', v_count);
end;
$$;

revoke execute on function public.sync_people(jsonb) from public, anon, authenticated;
revoke execute on function public.register_attendance(date, text, jsonb) from public, anon, authenticated;
grant execute on function public.sync_people(jsonb) to service_role;
grant execute on function public.register_attendance(date, text, jsonb) to service_role;
