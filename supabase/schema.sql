-- Starlight Map — Supabase PostgreSQL Schema
-- Run this script in your Supabase Dashboard -> SQL Editor.
-- Safe to re-run on an existing database (includes additive migrations).

-- 1. Extensions
create extension if not exists pgcrypto;

-- 2. Profiles (no avatars, no followers, no likes)
create table if not exists public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  username text not null unique check (char_length(trim(username)) between 2 and 24),
  star_color text not null default '#dbeafe' check (
    star_color ~ '^#[0-9A-Fa-f]{6}$'
  ),
  star_style text not null default 'classic' check (
    star_style in ('classic', 'halo', 'ringed', 'nova')
  ),
  mood_tag text check (mood_tag is null or char_length(mood_tag) <= 32),
  bio text check (bio is null or char_length(bio) <= 120),
  showcase_badges text[] not null default '{}'::text[] check (
    coalesce(array_length(showcase_badges, 1), 0) <= 3
  ),
  is_admin boolean not null default false,
  is_banned boolean not null default false,
  xp integer not null default 0 check (xp >= 0),
  level integer not null default 1 check (level >= 1),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Additive migrations for existing projects
alter table public.profiles add column if not exists is_admin boolean not null default false;
alter table public.profiles add column if not exists is_banned boolean not null default false;
alter table public.profiles add column if not exists xp integer not null default 0;
alter table public.profiles add column if not exists level integer not null default 1;
alter table public.profiles add column if not exists star_style text not null default 'classic';
alter table public.profiles add column if not exists bio text;
alter table public.profiles add column if not exists showcase_badges text[] not null default '{}'::text[];
alter table public.profiles add column if not exists updated_at timestamptz not null default now();

-- Expand star_color (any valid #RRGGBB hex), star_style, bio & showcase_badges constraints
alter table public.profiles drop constraint if exists profiles_bio_check;
alter table public.profiles add constraint profiles_bio_check check (
  bio is null or char_length(bio) <= 120
);
alter table public.profiles drop constraint if exists profiles_showcase_badges_check;
alter table public.profiles add constraint profiles_showcase_badges_check check (
  coalesce(array_length(showcase_badges, 1), 0) <= 3
);

-- Public aggregate stats helper (exposes counts only, no private content or partner IDs)
create or replace function public.get_public_user_stats(target_user_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select jsonb_build_object(
    'active_stars', (
      select count(*)::integer
      from public.stars
      where user_id = target_user_id
        and expires_at > now()
    ),
    'total_stars', (
      select count(*)::integer
      from public.stars
      where user_id = target_user_id
    ),
    'constellations', (
      select count(*)::integer
      from public.connections
      where status = 'accepted'
        and (sender_id = target_user_id or receiver_id = target_user_id)
    ),
    'has_featured', (
      select exists (
        select 1
        from public.stars
        where user_id = target_user_id
          and featured_until is not null
          and featured_until > now()
      )
    )
  );
$$;

grant execute on function public.get_public_user_stats(uuid) to anon, authenticated;

-- Expand star_color (any valid #RRGGBB hex) & star_style constraints cleanly on existing databases
alter table public.profiles drop constraint if exists profiles_star_color_check;
alter table public.profiles add constraint profiles_star_color_check check (
  star_color ~ '^#[0-9A-Fa-f]{6}$'
);
alter table public.profiles drop constraint if exists profiles_star_style_check;
alter table public.profiles add constraint profiles_star_style_check check (
  star_style in ('classic', 'halo', 'ringed', 'nova')
);

-- Security helper: check whether current user is an admin without recursive RLS
create or replace function public.is_current_user_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select coalesce((select is_admin from public.profiles where id = auth.uid()), false);
$$;

-- Security helper: check whether current user is banned
create or replace function public.is_current_user_banned()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select coalesce((select is_banned from public.profiles where id = auth.uid()), false);
$$;

-- Prevent non-admins from escalating is_admin or clearing is_banned on their own row
create or replace function public.protect_profile_moderation_flags()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.is_current_user_admin() then
    new.is_admin := old.is_admin;
    new.is_banned := old.is_banned;
  end if;

  -- Keep level consistent with XP formula: floor(xp / 100) + 1
  new.xp := greatest(0, coalesce(new.xp, 0));
  new.level := floor(new.xp / 100.0)::integer + 1;
  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists trg_protect_profile_flags on public.profiles;
create trigger trg_protect_profile_flags
  before update on public.profiles
  for each row
  execute function public.protect_profile_moderation_flags();

-- 3. Stars (level-based expiration 24h–120h, optional title max 16, max 280 chars, optional spotlight max 8h)
create table if not exists public.stars (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  title text check (title is null or char_length(title) <= 16),
  content text not null check (char_length(trim(content)) between 1 and 280),
  x_pos double precision not null,
  y_pos double precision not null,
  featured_until timestamptz,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default (now() + interval '24 hours')
);

-- Additive migrations for existing projects
alter table public.stars add column if not exists title text;
alter table public.stars add column if not exists featured_until timestamptz;
alter table public.stars drop constraint if exists stars_title_check;
alter table public.stars add constraint stars_title_check check (
  title is null or char_length(title) <= 16
);

create index if not exists stars_expires_at_idx on public.stars (expires_at desc);
create index if not exists stars_user_created_idx on public.stars (user_id, created_at desc);
create index if not exists stars_featured_until_idx on public.stars (featured_until desc);

-- Enforce fixed rolling 24-hour limit of 3 stars per user (admins unlimited)
-- and set server-side expiration by rank level (24h/48h/72h/96h/120h).
create or replace function public.enforce_daily_star_limit()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  recent_count integer;
  caller_is_admin boolean;
  caller_level integer;
  duration_hours integer;
begin
  select coalesce(is_admin, false), coalesce(level, 1)
    into caller_is_admin, caller_level
    from public.profiles
   where id = new.user_id;

  if not coalesce(caller_is_admin, false) then
    select count(*)
      into recent_count
      from public.stars
     where user_id = new.user_id
       and created_at >= (now() - interval '24 hours');

    if recent_count >= 3 then
      raise exception 'Daily star limit reached (3 stars per 24 hours).'
        using errcode = 'P0001';
    end if;
  end if;

  if caller_level >= 10 then
    duration_hours := 120;
  elsif caller_level >= 7 then
    duration_hours := 96;
  elsif caller_level >= 5 then
    duration_hours := 72;
  elsif caller_level >= 3 then
    duration_hours := 48;
  else
    duration_hours := 24;
  end if;

  new.expires_at := coalesce(new.created_at, now()) + make_interval(hours => duration_hours);
  if new.featured_until is not null then
    new.featured_until := least(new.featured_until, now() + interval '8 hours');
  end if;
  return new;
end;
$$;

-- Guard star updates so owners can only spotlight (max 8h) without mutating immutable fields
create or replace function public.guard_star_spotlight_update()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.is_current_user_admin() then
    new.user_id := old.user_id;
    new.content := old.content;
    new.title := old.title;
    new.x_pos := old.x_pos;
    new.y_pos := old.y_pos;
    new.created_at := old.created_at;
    new.expires_at := old.expires_at;
  end if;

  if new.featured_until is not null then
    new.featured_until := least(new.featured_until, now() + interval '8 hours');
  end if;
  return new;
end;
$$;

drop trigger if exists trg_guard_star_spotlight_update on public.stars;
create trigger trg_guard_star_spotlight_update
  before update on public.stars
  for each row
  execute function public.guard_star_spotlight_update();

drop trigger if exists trg_enforce_daily_star_limit on public.stars;
create trigger trg_enforce_daily_star_limit
  before insert on public.stars
  for each row
  execute function public.enforce_daily_star_limit();

-- 4. Connections (Spark / Reply -> pending -> accepted -> constellation)
create table if not exists public.connections (
  id uuid primary key default gen_random_uuid(),
  sender_id uuid not null references public.profiles (id) on delete cascade,
  receiver_id uuid not null references public.profiles (id) on delete cascade,
  star_id uuid references public.stars (id) on delete set null,
  reply_message text check (reply_message is null or char_length(reply_message) <= 280),
  status text not null default 'pending' check (status in ('pending', 'accepted', 'declined', 'blocked')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint connections_no_self check (sender_id <> receiver_id)
);

create unique index if not exists connections_pair_unique_idx
  on public.connections (least(sender_id, receiver_id), greatest(sender_id, receiver_id));

create index if not exists connections_sender_idx on public.connections (sender_id);
create index if not exists connections_receiver_idx on public.connections (receiver_id);

-- Auto-update updated_at
create or replace function public.touch_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists trg_connections_updated_at on public.connections;
create trigger trg_connections_updated_at
  before update on public.connections
  for each row
  execute function public.touch_updated_at();

-- 5. Messages (1-on-1 Realtime chat for accepted constellations)
create table if not exists public.messages (
  id uuid primary key default gen_random_uuid(),
  connection_id uuid not null references public.connections (id) on delete cascade,
  sender_id uuid not null references public.profiles (id) on delete cascade,
  content text not null check (char_length(trim(content)) between 1 and 1000),
  created_at timestamptz not null default now()
);

create index if not exists messages_connection_created_idx
  on public.messages (connection_id, created_at asc);

-- 6. Reports (Moderation queue)
create table if not exists public.reports (
  id uuid primary key default gen_random_uuid(),
  reporter_id uuid not null references public.profiles (id) on delete cascade,
  reported_user_id uuid not null references public.profiles (id) on delete cascade,
  connection_id uuid references public.connections (id) on delete set null,
  star_id uuid references public.stars (id) on delete set null,
  reason text,
  status text not null default 'open' check (status in ('open', 'reviewed', 'dismissed')),
  created_at timestamptz not null default now()
);

alter table public.reports add column if not exists star_id uuid references public.stars (id) on delete set null;
alter table public.reports add column if not exists status text not null default 'open';

create index if not exists reports_status_created_idx
  on public.reports (status, created_at desc);

-- 7. Row Level Security
alter table public.profiles enable row level security;
alter table public.stars enable row level security;
alter table public.connections enable row level security;
alter table public.messages enable row level security;
alter table public.reports enable row level security;

-- Profiles policies
drop policy if exists "Profiles are viewable by everyone" on public.profiles;
create policy "Profiles are viewable by everyone"
  on public.profiles for select
  using (true);

drop policy if exists "Users can create own profile" on public.profiles;
create policy "Users can create own profile"
  on public.profiles for insert
  to authenticated
  with check (auth.uid() = id and is_admin = false and is_banned = false);

drop policy if exists "Users can update own profile" on public.profiles;
create policy "Users can update own profile"
  on public.profiles for update
  to authenticated
  using (auth.uid() = id or public.is_current_user_admin())
  with check (auth.uid() = id or public.is_current_user_admin());

-- Stars policies
drop policy if exists "Active stars are viewable by everyone" on public.stars;
create policy "Active stars are viewable by everyone"
  on public.stars for select
  using (expires_at > now() or auth.uid() = user_id or public.is_current_user_admin());

drop policy if exists "Users can create own stars" on public.stars;
create policy "Users can create own stars"
  on public.stars for insert
  to authenticated
  with check (auth.uid() = user_id and not public.is_current_user_banned());

drop policy if exists "Users can update own stars" on public.stars;
create policy "Users can update own stars"
  on public.stars for update
  to authenticated
  using ((auth.uid() = user_id or public.is_current_user_admin()) and not public.is_current_user_banned())
  with check (auth.uid() = user_id or public.is_current_user_admin());

drop policy if exists "Users can delete own stars" on public.stars;
create policy "Users can delete own stars"
  on public.stars for delete
  to authenticated
  using (auth.uid() = user_id or public.is_current_user_admin());

-- Connections policies
drop policy if exists "Participants can view connections" on public.connections;
create policy "Participants can view connections"
  on public.connections for select
  to authenticated
  using (auth.uid() = sender_id or auth.uid() = receiver_id);

drop policy if exists "Authenticated users can send spark" on public.connections;
create policy "Authenticated users can send spark"
  on public.connections for insert
  to authenticated
  with check (
    auth.uid() = sender_id
    and sender_id <> receiver_id
    and (
      status = 'pending'
      or (status = 'accepted' and public.is_current_user_admin())
    )
    and not public.is_current_user_banned()
  );

drop policy if exists "Participants can update connections" on public.connections;
create policy "Participants can update connections"
  on public.connections for update
  to authenticated
  using (
    (auth.uid() = sender_id or auth.uid() = receiver_id)
    and not public.is_current_user_banned()
  )
  with check (auth.uid() = sender_id or auth.uid() = receiver_id);

-- Messages policies
drop policy if exists "Participants can read messages" on public.messages;
create policy "Participants can read messages"
  on public.messages for select
  to authenticated
  using (
    exists (
      select 1
      from public.connections c
      where c.id = connection_id
        and c.status = 'accepted'
        and (c.sender_id = auth.uid() or c.receiver_id = auth.uid())
    )
  );

drop policy if exists "Participants can send messages" on public.messages;
create policy "Participants can send messages"
  on public.messages for insert
  to authenticated
  with check (
    auth.uid() = sender_id
    and not public.is_current_user_banned()
    and exists (
      select 1
      from public.connections c
      where c.id = connection_id
        and c.status = 'accepted'
        and (c.sender_id = auth.uid() or c.receiver_id = auth.uid())
    )
  );

-- Reports policies
drop policy if exists "Users can submit reports" on public.reports;
create policy "Users can submit reports"
  on public.reports for insert
  to authenticated
  with check (auth.uid() = reporter_id);

drop policy if exists "Admins can view reports" on public.reports;
create policy "Admins can view reports"
  on public.reports for select
  to authenticated
  using (public.is_current_user_admin());

drop policy if exists "Admins can update reports" on public.reports;
create policy "Admins can update reports"
  on public.reports for update
  to authenticated
  using (public.is_current_user_admin())
  with check (public.is_current_user_admin());

-- 8. Supabase Realtime publication
do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'stars'
  ) then
    alter publication supabase_realtime add table public.stars;
  end if;

  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'connections'
  ) then
    alter publication supabase_realtime add table public.connections;
  end if;

  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'messages'
  ) then
    alter publication supabase_realtime add table public.messages;
  end if;
end $$;
