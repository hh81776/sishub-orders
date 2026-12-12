-- SiSHUB 訂單採購系統 — Supabase schema (applied as migrations "init_schema" + "revoke_anon_helpers")
-- Tables: app_users (allowlist), products, settings, serials, documents
-- RPC: claim_first_admin(), next_doc_no(type), peek_doc_no(type)
-- All tables have RLS: only emails listed in app_users can read; only admins can change products/settings/users.

create table public.app_users (
  email text primary key check (email = lower(email)),
  role text not null default 'staff' check (role in ('admin','staff')),
  display_name text,
  created_at timestamptz not null default now()
);

create or replace function public.current_email() returns text
language sql stable set search_path = '' as $$
  select lower(coalesce(auth.jwt() ->> 'email', ''))
$$;

create or replace function public.is_member() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.app_users where email = public.current_email())
$$;

create or replace function public.is_admin() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.app_users where email = public.current_email() and role = 'admin')
$$;

create or replace function public.claim_first_admin() returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null or public.current_email() = '' then return false; end if;
  lock table public.app_users in exclusive mode;
  if exists (select 1 from public.app_users) then return false; end if;
  insert into public.app_users(email, role) values (public.current_email(), 'admin');
  return true;
end $$;

create table public.products (
  id uuid primary key default gen_random_uuid(),
  model text not null, descr text not null default '',
  cost_rmb numeric(14,2) not null default 0, price_usd numeric(14,2) not null default 0, price_ntd numeric(14,2) not null default 0,
  grp text not null default '', sort int not null default 0, active boolean not null default true,
  updated_at timestamptz not null default now()
);

create table public.settings (
  id int primary key default 1 check (id = 1),
  data jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

create table public.serials (
  day date not null, doc_type text not null check (doc_type in ('Q','PO')), n int not null default 0,
  primary key (day, doc_type)
);

create table public.documents (
  id uuid primary key default gen_random_uuid(),
  doc_type text not null check (doc_type in ('Q','PO')),
  doc_no text not null unique,
  currency text not null check (currency in ('USD','RMB','NTD')),
  status text not null default 'issued' check (status in ('draft','issued','confirmed','completed','cancelled')),
  party text not null default '', meta jsonb not null default '{}'::jsonb, items jsonb not null default '[]'::jsonb,
  total numeric(16,2) not null default 0, total_cost_rmb numeric(16,2) not null default 0,
  created_by text not null default public.current_email(),
  created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create index documents_created_at_idx on public.documents (created_at desc);

create or replace function public.next_doc_no(p_type text) returns text
language plpgsql security definer set search_path = '' as $$
declare d date := (now() at time zone 'Asia/Taipei')::date; v int;
begin
  if not public.is_member() then raise exception 'not authorized'; end if;
  if p_type not in ('Q','PO') then raise exception 'bad type'; end if;
  insert into public.serials(day, doc_type, n) values (d, p_type, 1)
  on conflict (day, doc_type) do update set n = public.serials.n + 1 returning n into v;
  return (case p_type when 'Q' then 'Q' else 'B' end) || to_char(d,'YYYY-MM-DD') || '-' || lpad(v::text, 3, '0');
end $$;

create or replace function public.peek_doc_no(p_type text) returns text
language plpgsql stable security definer set search_path = '' as $$
declare d date := (now() at time zone 'Asia/Taipei')::date; v int;
begin
  if not public.is_member() then raise exception 'not authorized'; end if;
  select n into v from public.serials where day = d and doc_type = p_type;
  return (case p_type when 'Q' then 'Q' else 'B' end) || to_char(d,'YYYY-MM-DD') || '-' || lpad((coalesce(v,0)+1)::text, 3, '0');
end $$;

create or replace function public.touch_updated_at() returns trigger
language plpgsql set search_path = '' as $$ begin new.updated_at = now(); return new; end $$;
create trigger products_touch before update on public.products for each row execute function public.touch_updated_at();
create trigger settings_touch before update on public.settings for each row execute function public.touch_updated_at();
create trigger documents_touch before update on public.documents for each row execute function public.touch_updated_at();

alter table public.app_users enable row level security;
alter table public.products  enable row level security;
alter table public.settings  enable row level security;
alter table public.serials   enable row level security;
alter table public.documents enable row level security;

create policy app_users_read  on public.app_users for select to authenticated using (public.is_member());
create policy app_users_admin on public.app_users for all to authenticated using (public.is_admin()) with check (public.is_admin());
create policy products_read  on public.products for select to authenticated using (public.is_member());
create policy products_admin on public.products for all to authenticated using (public.is_admin()) with check (public.is_admin());
create policy settings_read  on public.settings for select to authenticated using (public.is_member());
create policy settings_admin on public.settings for all to authenticated using (public.is_admin()) with check (public.is_admin());
create policy serials_read on public.serials for select to authenticated using (public.is_member());
create policy documents_read   on public.documents for select to authenticated using (public.is_member());
create policy documents_insert on public.documents for insert to authenticated with check (public.is_member());
create policy documents_update on public.documents for update to authenticated using (public.is_member()) with check (public.is_member());
create policy documents_delete on public.documents for delete to authenticated using (public.is_admin());

revoke all on function public.claim_first_admin(), public.next_doc_no(text), public.peek_doc_no(text),
  public.is_member(), public.is_admin(), public.current_email() from public, anon;
grant execute on function public.claim_first_admin(), public.next_doc_no(text), public.peek_doc_no(text),
  public.is_member(), public.is_admin(), public.current_email() to authenticated;
