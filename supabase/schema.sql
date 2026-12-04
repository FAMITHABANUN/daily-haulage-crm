-- =====================================================================
-- Daily Haulage CRM : database schema, security rules and triggers
-- Run this ONCE in Supabase: SQL Editor > New query > paste > Run
-- =====================================================================

-- 1. Tables ------------------------------------------------------------
create table if not exists public.profiles (
  id      uuid primary key references auth.users(id) on delete cascade,
  email   text,
  name    text not null,
  role    text not null default 'intern' check (role in ('admin','employee','intern')),
  phone   text default '',
  target  int  default 15,
  active  boolean not null default true,
  joined  date default current_date
);

create table if not exists public.leads (
  id         bigint generated always as identity primary key,
  company    text not null,
  contact    text, mobile text, industry text,
  pickup     text, delivery text, vehicle text, cargo text,
  freq       text, source text,
  status     text not null default 'New Lead',
  next_fu    date,
  value      numeric default 0,
  remarks    text,
  owner_id   uuid references public.profiles(id) on delete set null,
  created_by uuid default auth.uid(),
  created_at timestamptz default now()
);

create table if not exists public.tasks (
  id      bigint generated always as identity primary key,
  title   text not null,
  user_id uuid references public.profiles(id) on delete cascade,
  due     date,
  status  text not null default 'Pending' check (status in ('Pending','In progress','Done'))
);

create table if not exists public.logs (
  id      bigint generated always as identity primary key,
  date    date default current_date,
  user_id uuid default auth.uid() references public.profiles(id) on delete cascade,
  calls   int default 0,
  added   int default 0,
  notes   text default ''
);

create index if not exists leads_owner_idx on public.leads(owner_id);
create index if not exists tasks_user_idx  on public.tasks(user_id);
create index if not exists logs_user_idx   on public.logs(user_id, date);

-- 2. Helper functions ----------------------------------------------------
create or replace function public.is_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.profiles where id = auth.uid() and role = 'admin' and active)
$$;

create or replace function public.is_active() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.profiles where id = auth.uid() and active)
$$;

-- 3. New login => profile. The FIRST user ever created becomes admin;
--    everyone after that starts as intern (roles are set by the admin).
create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles (id, email, name, role)
  values (
    new.id, new.email,
    coalesce(nullif(new.raw_user_meta_data->>'name',''), split_part(new.email,'@',1)),
    case when exists (select 1 from public.profiles) then 'intern' else 'admin' end
  );
  return new;
end $$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

-- Staff may only change a task's status; admin may change everything.
create or replace function public.tasks_guard() returns trigger
language plpgsql as $$
begin
  if not public.is_admin() and (
       new.title   is distinct from old.title or
       new.due     is distinct from old.due   or
       new.user_id is distinct from old.user_id) then
    raise exception 'Only the admin can change task details';
  end if;
  return new;
end $$;

drop trigger if exists tasks_guard_trg on public.tasks;
create trigger tasks_guard_trg before update on public.tasks
  for each row execute function public.tasks_guard();

-- 4. Names-only view so staff can see who colleagues are (no phone/email)
create or replace view public.team_directory as
  select id, name, role, active from public.profiles;

-- 5. Row Level Security --------------------------------------------------
alter table public.profiles enable row level security;
alter table public.leads    enable row level security;
alter table public.tasks    enable row level security;
alter table public.logs     enable row level security;

-- profiles: read own row (admin reads all). Writes happen only through the
-- manage-user Edge Function, never directly from the browser.
drop policy if exists profiles_read on public.profiles;
create policy profiles_read on public.profiles for select to authenticated
  using (id = auth.uid() or public.is_admin());

-- leads: admin = everything; staff = only leads they own
drop policy if exists leads_read   on public.leads;
drop policy if exists leads_insert on public.leads;
drop policy if exists leads_update on public.leads;
drop policy if exists leads_delete on public.leads;
create policy leads_read   on public.leads for select to authenticated
  using (public.is_admin() or (owner_id = auth.uid() and public.is_active()));
create policy leads_insert on public.leads for insert to authenticated
  with check (public.is_admin() or (owner_id = auth.uid() and public.is_active()));
create policy leads_update on public.leads for update to authenticated
  using (public.is_admin() or (owner_id = auth.uid() and public.is_active()))
  with check (public.is_admin() or (owner_id = auth.uid() and public.is_active()));
create policy leads_delete on public.leads for delete to authenticated
  using (public.is_admin());

-- tasks: admin assigns/deletes; staff see and update only their own
drop policy if exists tasks_read   on public.tasks;
drop policy if exists tasks_insert on public.tasks;
drop policy if exists tasks_update on public.tasks;
drop policy if exists tasks_delete on public.tasks;
create policy tasks_read   on public.tasks for select to authenticated
  using (public.is_admin() or (user_id = auth.uid() and public.is_active()));
create policy tasks_insert on public.tasks for insert to authenticated
  with check (public.is_admin());
create policy tasks_update on public.tasks for update to authenticated
  using (public.is_admin() or (user_id = auth.uid() and public.is_active()))
  with check (public.is_admin() or (user_id = auth.uid() and public.is_active()));
create policy tasks_delete on public.tasks for delete to authenticated
  using (public.is_admin());

-- logs: admin = everything; staff add/edit/read only their own
drop policy if exists logs_read   on public.logs;
drop policy if exists logs_insert on public.logs;
drop policy if exists logs_update on public.logs;
drop policy if exists logs_delete on public.logs;
create policy logs_read   on public.logs for select to authenticated
  using (public.is_admin() or (user_id = auth.uid() and public.is_active()));
create policy logs_insert on public.logs for insert to authenticated
  with check (public.is_admin() or (user_id = auth.uid() and public.is_active()));
create policy logs_update on public.logs for update to authenticated
  using (public.is_admin() or (user_id = auth.uid() and public.is_active()))
  with check (public.is_admin() or (user_id = auth.uid() and public.is_active()));
create policy logs_delete on public.logs for delete to authenticated
  using (public.is_admin());

-- 6. Privileges: nothing for anonymous visitors ----------------------------
revoke all on public.profiles, public.leads, public.tasks, public.logs, public.team_directory from anon;
revoke insert, update, delete on public.profiles from authenticated;
grant select on public.profiles, public.team_directory to authenticated;
grant select, insert, update, delete on public.leads, public.tasks, public.logs to authenticated;
