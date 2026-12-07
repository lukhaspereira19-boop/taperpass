-- =====================================================================
-- SaaS Barbearia · Fase 1 · Schema inicial
-- Rodar no Supabase: SQL Editor (ou `supabase db push`).
-- Convenções: dinheiro em centavos (int), datas em timestamptz (UTC),
-- horários de grade em hora local da barbearia (barbershops.timezone).
-- Escritas sensíveis (pagamentos, assinaturas, webhooks, faturas SaaS)
-- são feitas só pelo backend com service_role (sem policy de escrita).
-- =====================================================================

create extension if not exists btree_gist with schema extensions;
create extension if not exists citext     with schema extensions;

-- Schema privado: funções internas, não expostas pela API (PostgREST).
create schema if not exists private;
revoke all on schema private from public, anon, authenticated;
grant usage on schema private to anon, authenticated, service_role;

-- ---------------------------------------------------------------------
-- ENUMS
-- ---------------------------------------------------------------------
create type public.member_role         as enum ('owner', 'manager', 'barber');
create type public.appointment_status  as enum ('pending_payment', 'confirmed', 'completed', 'cancelled', 'no_show');
create type public.payment_mode        as enum ('online', 'on_site', 'subscription');
create type public.appt_payment_status as enum ('unpaid', 'deposit_paid', 'paid', 'refunded');
create type public.payment_kind        as enum ('deposit', 'appointment', 'subscription', 'saas_fee');
create type public.payment_method      as enum ('pix', 'credit_card', 'boleto', 'cash');
create type public.payment_status      as enum ('pending', 'confirmed', 'received', 'overdue', 'refunded', 'failed', 'cancelled');
create type public.subscription_status as enum ('pending', 'active', 'past_due', 'cancelled');
create type public.deposit_type        as enum ('percent', 'fixed');
create type public.invoice_status      as enum ('open', 'pending', 'paid', 'overdue', 'cancelled');

-- ---------------------------------------------------------------------
-- CONFIGURAÇÃO DA PLATAFORMA (singleton)
-- ---------------------------------------------------------------------
create table public.platform_settings (
  id                            boolean primary key default true check (id),
  subscription_unlock_threshold int          not null default 50,
  active_window_days            int          not null default 60,
  subscription_split_percent    numeric(5,2) not null default 5.00,   -- % do SaaS sobre assinaturas
  updated_at                    timestamptz  not null default now()
);
insert into public.platform_settings default values;

-- Tiers de cobrança da barbearia pelo nº de clientes ativos (valores de exemplo)
create table public.saas_pricing_tiers (
  id          smallint generated always as identity primary key,
  name        text not null,
  min_active  int  not null,
  max_active  int,                         -- null = sem teto
  price_cents int  not null check (price_cents >= 0),
  check (max_active is null or max_active >= min_active)
);
insert into public.saas_pricing_tiers (name, min_active, max_active, price_cents) values
  ('Start',   0,   49,   0),
  ('Growth',  50,  149,  4990),
  ('Pro',     150, 299,  9990),
  ('Scale',   300, null, 14990);

-- ---------------------------------------------------------------------
-- PERFIS (1:1 com auth.users, criado no signup Google)
-- ---------------------------------------------------------------------
create table public.profiles (
  id                uuid primary key references auth.users(id) on delete cascade,
  full_name         text,
  avatar_url        text,
  email             extensions.citext,
  phone             text,
  cpf_cnpj          text,                    -- exigido pelo Asaas
  is_platform_admin boolean not null default false,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now()
);

-- Vínculo do usuário com o customer do Asaas (conta master). Só backend.
create table public.customer_asaas_links (
  user_id           uuid primary key references public.profiles(id) on delete cascade,
  asaas_customer_id text not null unique,
  created_at        timestamptz not null default now()
);

-- ---------------------------------------------------------------------
-- TENANT: BARBEARIA
-- ---------------------------------------------------------------------
create table public.barbershops (
  id                        uuid primary key default gen_random_uuid(),
  slug                      extensions.citext not null unique
                              check (slug ~ '^[a-z0-9](?:[a-z0-9-]{1,38}[a-z0-9])$')
                              check (slug not in ('api','auth','login','logout','painel','admin','app',
                                                  'offline','icons','planos','precos','termos','privacidade','sw')),
  name                      text not null,
  description               text,
  logo_url                  text,
  cover_url                 text,
  phone                     text,
  address                   text,
  timezone                  text not null default 'America/Sao_Paulo',
  owner_id                  uuid not null default auth.uid() references public.profiles(id),
  -- regras de agenda
  slot_interval_min         int  not null default 15 check (slot_interval_min between 5 and 120),
  booking_window_days       int  not null default 30 check (booking_window_days between 1 and 180),
  min_notice_min            int  not null default 60 check (min_notice_min >= 0),
  cancellation_notice_min   int  not null default 120 check (cancellation_notice_min >= 0),
  -- anti no-show
  require_deposit           boolean not null default false,
  deposit_type              public.deposit_type not null default 'percent',
  deposit_value             int  not null default 30 check (deposit_value >= 0),
  allow_pay_on_site         boolean not null default true,
  -- feature gate (só o banco escreve)
  subscriptions_unlocked_at timestamptz,
  is_active                 boolean not null default true,
  created_at                timestamptz not null default now(),
  updated_at                timestamptz not null default now(),
  check (deposit_type <> 'percent' or deposit_value between 1 and 100)
);

-- Dados financeiros/Asaas da barbearia. Dono lê; backend escreve.
create table public.barbershop_billing_accounts (
  barbershop_id       uuid primary key references public.barbershops(id) on delete cascade,
  cpf_cnpj            text,
  asaas_customer_id   text unique,   -- barbearia como cliente do SaaS (mensalidade)
  asaas_account_id    text unique,   -- subconta Asaas da barbearia
  asaas_wallet_id     text unique,   -- walletId usado no split
  onboarding_status   text not null default 'pending',
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now()
);

create table public.barbershop_members (
  barbershop_id uuid not null references public.barbershops(id) on delete cascade,
  user_id       uuid not null references public.profiles(id) on delete cascade,
  role          public.member_role not null,
  created_at    timestamptz not null default now(),
  primary key (barbershop_id, user_id)
);
create index on public.barbershop_members (user_id);

create table public.barbers (
  id            uuid primary key default gen_random_uuid(),
  barbershop_id uuid not null references public.barbershops(id) on delete cascade,
  user_id       uuid references public.profiles(id) on delete set null,  -- login opcional
  display_name  text not null,
  photo_url     text,
  bio           text,
  is_active     boolean not null default true,
  sort_order    int not null default 0,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  unique (barbershop_id, user_id),
  unique (id, barbershop_id)
);
create index on public.barbers (barbershop_id) where is_active;

create table public.services (
  id            uuid primary key default gen_random_uuid(),
  barbershop_id uuid not null references public.barbershops(id) on delete cascade,
  name          text not null,
  description   text,
  duration_min  int  not null check (duration_min between 5 and 480),
  price_cents   int  not null check (price_cents >= 0),
  is_active     boolean not null default true,
  sort_order    int not null default 0,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  unique (id, barbershop_id)
);
create index on public.services (barbershop_id) where is_active;

-- Quais serviços cada barbeiro faz (vazio = todos, regra da app)
create table public.barber_services (
  barber_id  uuid not null references public.barbers(id) on delete cascade,
  service_id uuid not null references public.services(id) on delete cascade,
  primary key (barber_id, service_id)
);

-- Grade semanal (hora local). Vários intervalos por dia permitem pausa de almoço.
create table public.working_hours (
  id         uuid primary key default gen_random_uuid(),
  barber_id  uuid not null references public.barbers(id) on delete cascade,
  weekday    smallint not null check (weekday between 0 and 6),   -- 0 = domingo
  start_time time not null,
  end_time   time not null,
  check (end_time > start_time),
  exclude using gist (
    barber_id with =, weekday with =,
    tsrange('2000-01-01'::date + start_time, '2000-01-01'::date + end_time) with &&
  )
);

-- Bloqueios pontuais (folga, férias, compromisso)
create table public.schedule_blocks (
  id         uuid primary key default gen_random_uuid(),
  barber_id  uuid not null references public.barbers(id) on delete cascade,
  starts_at  timestamptz not null,
  ends_at    timestamptz not null,
  reason     text,
  created_by uuid default auth.uid() references public.profiles(id),
  created_at timestamptz not null default now(),
  check (ends_at > starts_at)
);
create index on public.schedule_blocks using gist (barber_id, tstzrange(starts_at, ends_at));

-- ---------------------------------------------------------------------
-- CLUBE DE ASSINATURAS (gated)
-- ---------------------------------------------------------------------
create table public.subscription_plans (
  id              uuid primary key default gen_random_uuid(),
  barbershop_id   uuid not null references public.barbershops(id) on delete cascade,
  name            text not null,
  description     text,
  price_cents     int  not null check (price_cents > 0),
  uses_per_cycle  int  check (uses_per_cycle is null or uses_per_cycle > 0),  -- null = ilimitado
  is_active       boolean not null default true,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  unique (id, barbershop_id)
);

create table public.plan_services (
  plan_id    uuid not null references public.subscription_plans(id) on delete cascade,
  service_id uuid not null references public.services(id) on delete cascade,
  primary key (plan_id, service_id)
);

create table public.customer_subscriptions (
  id                    uuid primary key default gen_random_uuid(),
  barbershop_id         uuid not null references public.barbershops(id) on delete cascade,
  plan_id               uuid not null,
  customer_id           uuid not null references public.profiles(id) on delete cascade,
  status                public.subscription_status not null default 'pending',
  asaas_subscription_id text unique,
  current_period_start  timestamptz,
  current_period_end    timestamptz,
  uses_in_period        int not null default 0,
  cancelled_at          timestamptz,
  created_at            timestamptz not null default now(),
  updated_at            timestamptz not null default now(),
  foreign key (plan_id, barbershop_id) references public.subscription_plans(id, barbershop_id)
);
create unique index customer_subscriptions_one_live
  on public.customer_subscriptions (barbershop_id, customer_id)
  where status in ('pending', 'active', 'past_due');

-- ---------------------------------------------------------------------
-- AGENDAMENTOS
-- ---------------------------------------------------------------------
create table public.appointments (
  id                       uuid primary key default gen_random_uuid(),
  barbershop_id            uuid not null references public.barbershops(id) on delete cascade,
  barber_id                uuid not null,
  service_id               uuid not null,
  customer_id              uuid not null references public.profiles(id),
  starts_at                timestamptz not null,
  ends_at                  timestamptz not null,
  status                   public.appointment_status  not null default 'pending_payment',
  payment_mode             public.payment_mode        not null,
  payment_status           public.appt_payment_status not null default 'unpaid',
  price_cents              int not null check (price_cents >= 0),
  deposit_cents            int not null default 0 check (deposit_cents >= 0),
  customer_subscription_id uuid references public.customer_subscriptions(id),
  hold_expires_at          timestamptz,             -- reserva temporária aguardando Pix
  notes                    text,
  paid_at                  timestamptz,
  completed_at             timestamptz,
  cancelled_at             timestamptz,
  created_at               timestamptz not null default now(),
  updated_at               timestamptz not null default now(),
  check (ends_at > starts_at),
  check (payment_mode <> 'subscription' or customer_subscription_id is not null),
  foreign key (barber_id, barbershop_id)  references public.barbers(id, barbershop_id),
  foreign key (service_id, barbershop_id) references public.services(id, barbershop_id),
  -- impede dois agendamentos sobrepostos no mesmo barbeiro
  constraint appointments_no_overlap exclude using gist (
    barber_id with =, tstzrange(starts_at, ends_at) with &&
  ) where (status in ('pending_payment', 'confirmed', 'completed'))
);
create index on public.appointments (barbershop_id, starts_at);
create index on public.appointments (customer_id, starts_at desc);
create index appointments_active_calc on public.appointments
  (barbershop_id, customer_id, completed_at, paid_at)
  where status = 'completed' or payment_status = 'paid';

-- Clientes da barbearia (preenchido automaticamente no 1º agendamento)
create table public.barbershop_customers (
  barbershop_id uuid not null references public.barbershops(id) on delete cascade,
  customer_id   uuid not null references public.profiles(id) on delete cascade,
  first_seen_at timestamptz not null default now(),
  notes         text,
  primary key (barbershop_id, customer_id)
);
create index on public.barbershop_customers (customer_id);

-- ---------------------------------------------------------------------
-- PAGAMENTOS / ASAAS
-- ---------------------------------------------------------------------
create table public.payments (
  id                       uuid primary key default gen_random_uuid(),
  barbershop_id            uuid not null references public.barbershops(id) on delete cascade,
  customer_id              uuid references public.profiles(id),
  appointment_id           uuid references public.appointments(id) on delete set null,
  customer_subscription_id uuid references public.customer_subscriptions(id) on delete set null,
  kind                     public.payment_kind   not null,
  method                   public.payment_method not null,
  status                   public.payment_status not null default 'pending',
  amount_cents             int not null check (amount_cents >= 0),
  platform_fee_cents       int not null default 0,   -- parte do split do SaaS
  asaas_payment_id         text unique,
  pix_qr_code              text,
  pix_copy_paste           text,
  invoice_url              text,
  due_date                 date,
  paid_at                  timestamptz,
  created_at               timestamptz not null default now(),
  updated_at               timestamptz not null default now()
);
create index on public.payments (barbershop_id, created_at desc);
create index on public.payments (appointment_id);

-- Idempotência de webhooks Asaas. Só backend.
create table public.asaas_webhook_events (
  id           text primary key,          -- id do evento Asaas
  event        text not null,
  payload      jsonb not null,
  received_at  timestamptz not null default now(),
  processed_at timestamptz,
  error        text
);

-- Fatura mensal do SaaS para a barbearia (tier por clientes ativos)
create table public.saas_invoices (
  id                uuid primary key default gen_random_uuid(),
  barbershop_id     uuid not null references public.barbershops(id) on delete cascade,
  period_month      date not null check (extract(day from period_month) = 1),
  active_customers  int  not null,
  tier_id           smallint references public.saas_pricing_tiers(id),
  amount_cents      int  not null,
  status            public.invoice_status not null default 'open',
  asaas_payment_id  text unique,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  unique (barbershop_id, period_month)
);

-- Histórico diário para o medidor/gráfico do painel (Fase 3)
create table public.active_customer_snapshots (
  barbershop_id    uuid not null references public.barbershops(id) on delete cascade,
  snapshot_date    date not null,
  active_customers int  not null,
  primary key (barbershop_id, snapshot_date)
);

-- =====================================================================
-- HELPERS (private, security definer -> sem recursão de RLS)
-- =====================================================================
create or replace function private.is_backend()
returns boolean language sql stable as $$
  -- true para service_role ou conexão direta ao banco (SQL editor, pg_cron)
  select coalesce(
    nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'role',
    'service_role'
  ) = 'service_role';
$$;

create or replace function private.is_platform_admin()
returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce((select p.is_platform_admin from public.profiles p where p.id = auth.uid()), false);
$$;

create or replace function private.is_shop_member(p_shop uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.barbershop_members m
                 where m.barbershop_id = p_shop and m.user_id = auth.uid());
$$;

create or replace function private.is_shop_admin(p_shop uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.barbershop_members m
                 where m.barbershop_id = p_shop and m.user_id = auth.uid()
                   and m.role in ('owner', 'manager'));
$$;

create or replace function private.is_shop_owner(p_shop uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.barbershop_members m
                 where m.barbershop_id = p_shop and m.user_id = auth.uid() and m.role = 'owner');
$$;

-- admin da barbearia ou o próprio barbeiro
create or replace function private.can_manage_barber(p_barber uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.barbers b
    where b.id = p_barber
      and (b.user_id = auth.uid() or private.is_shop_admin(b.barbershop_id))
  );
$$;

create or replace function private.shop_of_barber(p_barber uuid)
returns uuid language sql stable security definer set search_path = '' as $$
  select barbershop_id from public.barbers where id = p_barber;
$$;

create or replace function private.shop_of_plan(p_plan uuid)
returns uuid language sql stable security definer set search_path = '' as $$
  select barbershop_id from public.subscription_plans where id = p_plan;
$$;

-- =====================================================================
-- CLIENTES ATIVOS + FEATURE GATE
-- Cliente ativo = cliente único com >= 1 agendamento pago OU concluído
-- (não cancelado) cuja data de pagamento/conclusão está na janela de N dias.
-- =====================================================================
create or replace function private.active_customers_count(p_shop uuid, p_ref timestamptz default now())
returns int language sql stable security definer set search_path = '' as $$
  select count(distinct a.customer_id)::int
  from public.appointments a
  cross join public.platform_settings s
  where a.barbershop_id = p_shop
    and a.status <> 'cancelled'
    and (a.status = 'completed' or a.payment_status = 'paid')
    and greatest(a.completed_at, a.paid_at) >  p_ref - make_interval(days => s.active_window_days)
    and greatest(a.completed_at, a.paid_at) <= p_ref;
$$;

-- Versão pública (RPC): só membros da barbearia, admin da plataforma ou backend
create or replace function public.active_customers_count(p_barbershop_id uuid)
returns int language plpgsql stable security definer set search_path = '' as $$
begin
  if not (private.is_shop_member(p_barbershop_id) or private.is_platform_admin() or private.is_backend()) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  return private.active_customers_count(p_barbershop_id);
end $$;

-- Desbloqueio é "sticky": uma vez liberado, não volta a bloquear
-- (protege assinantes existentes se a base oscilar abaixo de 50).
create or replace function private.refresh_subscription_gate(p_shop uuid)
returns boolean language plpgsql security definer set search_path = '' as $$
declare
  v_unlocked timestamptz;
  v_threshold int;
begin
  select subscriptions_unlocked_at into v_unlocked from public.barbershops where id = p_shop;
  if v_unlocked is not null then return true; end if;

  select subscription_unlock_threshold into v_threshold from public.platform_settings;
  if private.active_customers_count(p_shop) >= v_threshold then
    update public.barbershops set subscriptions_unlocked_at = now()
    where id = p_shop and subscriptions_unlocked_at is null;
    return true;
  end if;
  return false;
end $$;

-- Painel: progresso até o desbloqueio (security_invoker -> respeita RLS)
create or replace view public.barbershop_metrics with (security_invoker = true) as
select
  b.id                                   as barbershop_id,
  b.slug,
  public.active_customers_count(b.id)    as active_customers,
  s.subscription_unlock_threshold        as unlock_threshold,
  s.active_window_days,
  b.subscriptions_unlocked_at is not null as subscriptions_unlocked,
  b.subscriptions_unlocked_at,
  least(100, round(100.0 * public.active_customers_count(b.id)
                   / s.subscription_unlock_threshold))::int as unlock_progress_pct
from public.barbershops b
cross join public.platform_settings s
where private.is_shop_member(b.id) or private.is_platform_admin();

-- Busy ranges públicos para o motor de disponibilidade (sem expor dados do cliente).
-- Mesmo critério da exclusion constraint: holds pendentes ocupam o slot até expirarem.
create or replace function public.barber_busy_ranges(p_barber_id uuid, p_from timestamptz, p_to timestamptz)
returns table (starts_at timestamptz, ends_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select a.starts_at, a.ends_at from public.appointments a
  where a.barber_id = p_barber_id
    and a.status in ('pending_payment', 'confirmed', 'completed')
    and tstzrange(a.starts_at, a.ends_at) && tstzrange(p_from, p_to)
  union all
  select b.starts_at, b.ends_at from public.schedule_blocks b
  where b.barber_id = p_barber_id
    and tstzrange(b.starts_at, b.ends_at) && tstzrange(p_from, p_to)
  order by 1;
$$;

-- Libera reservas cujo Pix não foi pago a tempo (rodar a cada minuto via pg_cron)
create or replace function private.expire_pending_holds()
returns int language plpgsql security definer set search_path = '' as $$
declare v_rows int;
begin
  update public.appointments set status = 'cancelled'
  where status = 'pending_payment' and hold_expires_at is not null and hold_expires_at < now();
  get diagnostics v_rows = row_count;
  return v_rows;
end $$;

-- =====================================================================
-- COBRANÇA SAAS (rodar via pg_cron)
-- =====================================================================
create or replace function private.snapshot_active_customers()
returns void language sql security definer set search_path = '' as $$
  insert into public.active_customer_snapshots (barbershop_id, snapshot_date, active_customers)
  select b.id, (now() at time zone 'America/Sao_Paulo')::date, private.active_customers_count(b.id)
  from public.barbershops b where b.is_active
  on conflict (barbershop_id, snapshot_date) do update set active_customers = excluded.active_customers;
$$;

-- Fecha o mês anterior: conta ativos no último instante do mês e aplica o tier
create or replace function private.close_saas_billing(p_month date default (date_trunc('month', now()) - interval '1 month')::date)
returns int language plpgsql security definer set search_path = '' as $$
declare v_rows int;
begin
  insert into public.saas_invoices (barbershop_id, period_month, active_customers, tier_id, amount_cents)
  select b.id, p_month, c.n, t.id, coalesce(t.price_cents, 0)
  from public.barbershops b
  cross join lateral (
    select private.active_customers_count(
      b.id, ((p_month + interval '1 month')::timestamp at time zone b.timezone)) as n
  ) c
  left join lateral (
    select * from public.saas_pricing_tiers t
    where c.n >= t.min_active and (t.max_active is null or c.n <= t.max_active)
    order by t.min_active desc limit 1
  ) t on true
  where b.is_active
  on conflict (barbershop_id, period_month) do nothing;
  get diagnostics v_rows = row_count;
  return v_rows;   -- backend cria as cobranças Asaas para invoices 'open'
end $$;

-- =====================================================================
-- TRIGGERS
-- =====================================================================
create or replace function private.set_updated_at()
returns trigger language plpgsql as $$
begin new.updated_at = now(); return new; end $$;

do $$
declare t text;
begin
  foreach t in array array['profiles','barbershops','barbershop_billing_accounts','barbers','services',
                           'subscription_plans','customer_subscriptions','appointments','payments','saas_invoices']
  loop
    execute format('create trigger trg_%1$s_updated_at before update on public.%1$I
                    for each row execute function private.set_updated_at()', t);
  end loop;
end $$;

-- Novo usuário (Google OAuth) -> profile
create or replace function private.handle_new_user()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  insert into public.profiles (id, full_name, avatar_url, email)
  values (
    new.id,
    coalesce(new.raw_user_meta_data ->> 'full_name', new.raw_user_meta_data ->> 'name'),
    coalesce(new.raw_user_meta_data ->> 'avatar_url', new.raw_user_meta_data ->> 'picture'),
    new.email
  )
  on conflict (id) do nothing;
  return new;
end $$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function private.handle_new_user();

-- Nova barbearia -> dono vira membro 'owner' + linha de billing
create or replace function private.handle_new_barbershop()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  insert into public.barbershop_members (barbershop_id, user_id, role)
  values (new.id, new.owner_id, 'owner') on conflict do nothing;
  insert into public.barbershop_billing_accounts (barbershop_id) values (new.id) on conflict do nothing;
  return new;
end $$;

create trigger trg_barbershop_created
  after insert on public.barbershops
  for each row execute function private.handle_new_barbershop();

-- Agendamento: completa campos derivados e carimba datas de status
create or replace function private.appointment_before_write()
returns trigger language plpgsql security definer set search_path = '' as $$
declare v_service record;
begin
  if tg_op = 'INSERT' then
    select duration_min, price_cents into v_service
    from public.services where id = new.service_id and barbershop_id = new.barbershop_id;
    if not found then raise exception 'service not found for barbershop'; end if;
    new.ends_at     := coalesce(new.ends_at, new.starts_at + make_interval(mins => v_service.duration_min));
    new.price_cents := coalesce(new.price_cents, v_service.price_cents);
  end if;

  if new.status = 'completed' and new.completed_at is null then new.completed_at := now(); end if;
  if new.status = 'cancelled' and new.cancelled_at is null then new.cancelled_at := now(); end if;
  if new.payment_status = 'paid' and new.paid_at is null then new.paid_at := now(); end if;
  if new.status <> 'pending_payment' then new.hold_expires_at := null; end if;
  return new;
end $$;

create trigger trg_appointment_before_write
  before insert or update on public.appointments
  for each row execute function private.appointment_before_write();

-- Agendamento: registra cliente da barbearia e reavalia o feature gate
create or replace function private.appointment_after_write()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    insert into public.barbershop_customers (barbershop_id, customer_id)
    values (new.barbershop_id, new.customer_id) on conflict do nothing;
  end if;

  if (new.status = 'completed' or new.payment_status = 'paid')
     and (tg_op = 'INSERT' or old.status is distinct from new.status
          or old.payment_status is distinct from new.payment_status) then
    perform private.refresh_subscription_gate(new.barbershop_id);
  end if;
  return null;
end $$;

create trigger trg_appointment_after_write
  after insert or update on public.appointments
  for each row execute function private.appointment_after_write();

-- Feature gate: bloqueia planos/assinaturas se o módulo não foi liberado
-- (vale inclusive para service_role).
create or replace function private.enforce_subscription_gate()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if not exists (select 1 from public.barbershops
                 where id = new.barbershop_id and subscriptions_unlocked_at is not null) then
    raise exception 'SUBSCRIPTIONS_LOCKED: barbearia ainda não atingiu o mínimo de clientes ativos'
      using errcode = 'P0001';
  end if;
  return new;
end $$;

create trigger trg_plans_gate before insert on public.subscription_plans
  for each row execute function private.enforce_subscription_gate();
create trigger trg_customer_subs_gate before insert on public.customer_subscriptions
  for each row execute function private.enforce_subscription_gate();

-- =====================================================================
-- RLS
-- =====================================================================
alter table public.platform_settings            enable row level security;
alter table public.saas_pricing_tiers           enable row level security;
alter table public.profiles                     enable row level security;
alter table public.customer_asaas_links         enable row level security;
alter table public.barbershops                  enable row level security;
alter table public.barbershop_billing_accounts  enable row level security;
alter table public.barbershop_members           enable row level security;
alter table public.barbers                      enable row level security;
alter table public.services                     enable row level security;
alter table public.barber_services              enable row level security;
alter table public.working_hours                enable row level security;
alter table public.schedule_blocks              enable row level security;
alter table public.subscription_plans           enable row level security;
alter table public.plan_services                enable row level security;
alter table public.customer_subscriptions       enable row level security;
alter table public.appointments                 enable row level security;
alter table public.barbershop_customers         enable row level security;
alter table public.payments                     enable row level security;
alter table public.asaas_webhook_events         enable row level security;
alter table public.saas_invoices                enable row level security;
alter table public.active_customer_snapshots    enable row level security;

-- Config / tiers: leitura pública (página de preços)
create policy "settings_read" on public.platform_settings  for select using (true);
create policy "tiers_read"    on public.saas_pricing_tiers for select using (true);

-- Profiles
create policy "profiles_self_read" on public.profiles for select to authenticated
  using (id = auth.uid() or private.is_platform_admin()
         or exists (select 1 from public.barbershop_customers bc
                    where bc.customer_id = profiles.id and private.is_shop_member(bc.barbershop_id)));
create policy "profiles_self_update" on public.profiles for update to authenticated
  using (id = auth.uid()) with check (id = auth.uid());

-- Barbearias: vitrine pública; dono cria/edita
create policy "shops_public_read" on public.barbershops for select
  using (is_active or private.is_shop_member(id) or private.is_platform_admin());
create policy "shops_insert_owner" on public.barbershops for insert to authenticated
  with check (owner_id = auth.uid());
create policy "shops_update_admin" on public.barbershops for update to authenticated
  using (private.is_shop_admin(id)) with check (private.is_shop_admin(id));

create policy "billing_owner_read" on public.barbershop_billing_accounts for select to authenticated
  using (private.is_shop_owner(barbershop_id) or private.is_platform_admin());

-- Membros
create policy "members_read" on public.barbershop_members for select to authenticated
  using (user_id = auth.uid() or private.is_shop_member(barbershop_id));
create policy "members_owner_write" on public.barbershop_members for all to authenticated
  using (private.is_shop_owner(barbershop_id) and role <> 'owner')
  with check (private.is_shop_owner(barbershop_id) and role <> 'owner');

-- Barbeiros / serviços / vínculos: leitura pública, escrita admin
create policy "barbers_read" on public.barbers for select
  using (is_active or private.is_shop_member(barbershop_id));
create policy "barbers_write" on public.barbers for all to authenticated
  using (private.is_shop_admin(barbershop_id)) with check (private.is_shop_admin(barbershop_id));

create policy "services_read" on public.services for select
  using (is_active or private.is_shop_member(barbershop_id));
create policy "services_write" on public.services for all to authenticated
  using (private.is_shop_admin(barbershop_id)) with check (private.is_shop_admin(barbershop_id));

create policy "barber_services_read" on public.barber_services for select using (true);
create policy "barber_services_write" on public.barber_services for all to authenticated
  using (private.is_shop_admin(private.shop_of_barber(barber_id)))
  with check (private.is_shop_admin(private.shop_of_barber(barber_id)));

-- Grade: pública (motor de disponibilidade); barbeiro/admin editam
create policy "hours_read" on public.working_hours for select using (true);
create policy "hours_write" on public.working_hours for all to authenticated
  using (private.can_manage_barber(barber_id)) with check (private.can_manage_barber(barber_id));

-- Bloqueios: só equipe (público usa barber_busy_ranges)
create policy "blocks_read" on public.schedule_blocks for select to authenticated
  using (private.is_shop_member(private.shop_of_barber(barber_id)));
create policy "blocks_write" on public.schedule_blocks for all to authenticated
  using (private.can_manage_barber(barber_id)) with check (private.can_manage_barber(barber_id));

-- Planos: leitura pública dos ativos; escrita do dono (gate via trigger)
create policy "plans_read" on public.subscription_plans for select
  using (is_active or private.is_shop_member(barbershop_id));
create policy "plans_write" on public.subscription_plans for all to authenticated
  using (private.is_shop_admin(barbershop_id)) with check (private.is_shop_admin(barbershop_id));

create policy "plan_services_read" on public.plan_services for select using (true);
create policy "plan_services_write" on public.plan_services for all to authenticated
  using (private.is_shop_admin(private.shop_of_plan(plan_id)))
  with check (private.is_shop_admin(private.shop_of_plan(plan_id)));

-- Assinaturas de clientes: cliente vê as suas, equipe vê da loja; escrita só backend
create policy "csubs_read" on public.customer_subscriptions for select to authenticated
  using (customer_id = auth.uid() or private.is_shop_member(barbershop_id));

-- Agendamentos: cliente vê os seus; equipe vê/gerencia os da loja.
-- Criação pelo cliente passa pelo backend (Fase 2) para validar slot/preço/pagamento.
create policy "appts_read" on public.appointments for select to authenticated
  using (customer_id = auth.uid() or private.is_shop_member(barbershop_id));
create policy "appts_staff_insert" on public.appointments for insert to authenticated
  with check (private.is_shop_member(barbershop_id));
create policy "appts_staff_update" on public.appointments for update to authenticated
  using (private.is_shop_member(barbershop_id)) with check (private.is_shop_member(barbershop_id));

create policy "shop_customers_read" on public.barbershop_customers for select to authenticated
  using (customer_id = auth.uid() or private.is_shop_member(barbershop_id));
create policy "shop_customers_notes" on public.barbershop_customers for update to authenticated
  using (private.is_shop_member(barbershop_id)) with check (private.is_shop_member(barbershop_id));

-- Financeiro: leitura; escrita só backend
create policy "payments_read" on public.payments for select to authenticated
  using (customer_id = auth.uid() or private.is_shop_admin(barbershop_id) or private.is_platform_admin());
create policy "invoices_read" on public.saas_invoices for select to authenticated
  using (private.is_shop_owner(barbershop_id) or private.is_platform_admin());
create policy "snapshots_read" on public.active_customer_snapshots for select to authenticated
  using (private.is_shop_member(barbershop_id) or private.is_platform_admin());
-- customer_asaas_links e asaas_webhook_events: sem policies => só service_role.

-- =====================================================================
-- GRANTS (privilégio por coluna onde o usuário não pode tocar campos críticos)
-- =====================================================================
revoke insert, update, delete on all tables in schema public from anon;

revoke update on public.profiles from authenticated;
grant  update (full_name, avatar_url, phone, cpf_cnpj) on public.profiles to authenticated;

revoke insert, update on public.barbershops from authenticated;
grant  insert (slug, name, description, logo_url, cover_url, phone, address, timezone, owner_id)
  on public.barbershops to authenticated;
grant  update (name, description, logo_url, cover_url, phone, address, timezone,
               slot_interval_min, booking_window_days, min_notice_min, cancellation_notice_min,
               require_deposit, deposit_type, deposit_value, allow_pay_on_site)
  on public.barbershops to authenticated;

revoke insert, update, delete on public.barbershop_billing_accounts, public.customer_subscriptions,
  public.payments, public.saas_invoices, public.active_customer_snapshots,
  public.platform_settings, public.saas_pricing_tiers from authenticated;
revoke all on public.customer_asaas_links, public.asaas_webhook_events from anon, authenticated;

-- Equipe não altera valores pagos/financeiros do agendamento direto
revoke update on public.appointments from authenticated;
grant  update (starts_at, ends_at, barber_id, status, payment_status, notes) on public.appointments to authenticated;

revoke update on public.barbershop_customers from authenticated;
grant  update (notes) on public.barbershop_customers to authenticated;

grant execute on function public.active_customers_count(uuid)                         to authenticated, service_role;
grant execute on function public.barber_busy_ranges(uuid, timestamptz, timestamptz)   to anon, authenticated, service_role;
revoke execute on all functions in schema private from public, anon, authenticated;
-- helpers usados dentro de policies precisam ser executáveis pelo papel da requisição
grant execute on function private.is_platform_admin(), private.is_shop_member(uuid), private.is_shop_admin(uuid),
  private.is_shop_owner(uuid), private.can_manage_barber(uuid), private.shop_of_barber(uuid),
  private.shop_of_plan(uuid), private.is_backend()
  to anon, authenticated, service_role;
grant execute on all functions in schema private to service_role;

-- =====================================================================
-- AGENDAMENTOS (pg_cron) — habilite em Database > Extensions > pg_cron e rode:
-- select cron.schedule('snapshot-active-customers', '10 3 * * *',
--   $$ select private.snapshot_active_customers();
--      select private.refresh_subscription_gate(id) from public.barbershops where is_active; $$);
-- select cron.schedule('expire-holds', '* * * * *', $$ select private.expire_pending_holds(); $$);
-- select cron.schedule('close-saas-billing', '0 6 1 * *', $$ select private.close_saas_billing(); $$);
-- =====================================================================
-- =====================================================================
-- SaaS Barbearia · Fase 2 · Agendamento atômico e cancelamento
-- O front calcula os slots (lib/availability), mas a VERDADE é o banco:
-- book_appointment revalida tudo e a exclusion constraint resolve corrida.
-- =====================================================================

create or replace function public.book_appointment(
  p_barbershop_id uuid,
  p_barber_id     uuid,
  p_service_id    uuid,
  p_starts_at     timestamptz,
  p_payment_mode  public.payment_mode,
  p_notes         text default null
) returns public.appointments
language plpgsql security definer set search_path = '' as $$
declare
  c_hold_minutes  constant int := 15;
  c_max_pending   constant int := 2;
  v_uid     uuid := auth.uid();
  v_shop    public.barbershops;
  v_svc     public.services;
  v_end     timestamptz;
  v_local   timestamp;
  v_sub     public.customer_subscriptions;
  v_plan    public.subscription_plans;
  v_status  public.appointment_status := 'confirmed';
  v_pstatus public.appt_payment_status := 'unpaid';
  v_deposit int := 0;
  v_hold    timestamptz;
  v_row     public.appointments;
begin
  if v_uid is null then raise exception 'AUTH_REQUIRED' using errcode = '28000'; end if;

  select * into v_shop from public.barbershops where id = p_barbershop_id and is_active;
  if not found then raise exception 'SHOP_NOT_FOUND'; end if;

  if not exists (select 1 from public.barbers
                 where id = p_barber_id and barbershop_id = p_barbershop_id and is_active) then
    raise exception 'BARBER_NOT_FOUND';
  end if;

  select * into v_svc from public.services
  where id = p_service_id and barbershop_id = p_barbershop_id and is_active;
  if not found then raise exception 'SERVICE_NOT_FOUND'; end if;

  -- barber_services vazio = barbeiro faz todos os serviços
  if exists (select 1 from public.barber_services where barber_id = p_barber_id)
     and not exists (select 1 from public.barber_services
                     where barber_id = p_barber_id and service_id = p_service_id) then
    raise exception 'SERVICE_NOT_OFFERED';
  end if;

  if p_starts_at < now() + make_interval(mins => v_shop.min_notice_min) then
    raise exception 'TOO_SOON';
  end if;
  if p_starts_at > now() + make_interval(days => v_shop.booking_window_days) then
    raise exception 'TOO_FAR';
  end if;

  v_end   := p_starts_at + make_interval(mins => v_svc.duration_min);
  v_local := p_starts_at at time zone v_shop.timezone;

  -- dentro da grade + alinhado ao intervalo de slots a partir do início do turno
  if not exists (
    select 1 from public.working_hours wh
    where wh.barber_id = p_barber_id
      and wh.weekday = extract(dow from v_local)
      and v_local::time >= wh.start_time
      and (v_end at time zone v_shop.timezone) <= v_local::date + wh.end_time
      and (extract(epoch from (v_local::time - wh.start_time)) / 60)::int % v_shop.slot_interval_min = 0
  ) then
    raise exception 'OUTSIDE_WORKING_HOURS';
  end if;

  if exists (select 1 from public.schedule_blocks b
             where b.barber_id = p_barber_id
               and tstzrange(b.starts_at, b.ends_at) && tstzrange(p_starts_at, v_end)) then
    raise exception 'SLOT_BLOCKED';
  end if;

  -- anti-abuso: limite de reservas aguardando pagamento
  if (select count(*) from public.appointments
      where customer_id = v_uid and barbershop_id = p_barbershop_id
        and status = 'pending_payment') >= c_max_pending then
    raise exception 'TOO_MANY_PENDING';
  end if;

  case p_payment_mode
    when 'subscription' then
      select * into v_sub from public.customer_subscriptions
      where barbershop_id = p_barbershop_id and customer_id = v_uid and status = 'active'
        and (current_period_end is null or p_starts_at < current_period_end)
      for update;
      if not found then raise exception 'NO_ACTIVE_SUBSCRIPTION'; end if;

      select * into v_plan from public.subscription_plans where id = v_sub.plan_id;
      if not exists (select 1 from public.plan_services
                     where plan_id = v_plan.id and service_id = p_service_id) then
        raise exception 'SERVICE_NOT_IN_PLAN';
      end if;
      if v_plan.uses_per_cycle is not null and v_sub.uses_in_period >= v_plan.uses_per_cycle then
        raise exception 'PLAN_LIMIT_REACHED';
      end if;

      update public.customer_subscriptions set uses_in_period = uses_in_period + 1 where id = v_sub.id;
      v_pstatus := 'paid';   -- coberto pela assinatura

    when 'online' then
      -- pagamento integral Pix/cartão (cobrança criada na Fase 4)
      v_status := 'pending_payment';
      v_hold   := now() + make_interval(mins => c_hold_minutes);

    when 'on_site' then
      if v_shop.require_deposit then
        v_status  := 'pending_payment';
        v_hold    := now() + make_interval(mins => c_hold_minutes);
        v_deposit := case v_shop.deposit_type
                       when 'percent' then ceil(v_svc.price_cents * v_shop.deposit_value / 100.0)::int
                       else least(v_shop.deposit_value, v_svc.price_cents) end;
      elsif not v_shop.allow_pay_on_site then
        raise exception 'PAY_ON_SITE_DISABLED';
      end if;
  end case;

  begin
    insert into public.appointments (
      barbershop_id, barber_id, service_id, customer_id, starts_at, ends_at,
      status, payment_mode, payment_status, price_cents, deposit_cents,
      customer_subscription_id, hold_expires_at, notes)
    values (
      p_barbershop_id, p_barber_id, p_service_id, v_uid, p_starts_at, v_end,
      v_status, p_payment_mode, v_pstatus, v_svc.price_cents, v_deposit,
      v_sub.id, v_hold, left(p_notes, 500))
    returning * into v_row;
  exception when exclusion_violation then
    raise exception 'SLOT_TAKEN';
  end;

  return v_row;
end $$;

-- Cancelamento pelo cliente, respeitando a antecedência da barbearia
create or replace function public.cancel_my_appointment(p_appointment_id uuid)
returns public.appointments
language plpgsql security definer set search_path = '' as $$
declare
  v_row  public.appointments;
  v_shop public.barbershops;
begin
  select * into v_row from public.appointments
  where id = p_appointment_id and customer_id = auth.uid()
  for update;
  if not found then raise exception 'NOT_FOUND'; end if;
  if v_row.status not in ('pending_payment', 'confirmed') then raise exception 'NOT_CANCELLABLE'; end if;

  select * into v_shop from public.barbershops where id = v_row.barbershop_id;
  if v_row.status = 'confirmed'
     and v_row.starts_at < now() + make_interval(mins => v_shop.cancellation_notice_min) then
    raise exception 'CANCELLATION_WINDOW_CLOSED';
  end if;

  -- devolve o uso do plano
  if v_row.customer_subscription_id is not null then
    update public.customer_subscriptions
    set uses_in_period = greatest(uses_in_period - 1, 0)
    where id = v_row.customer_subscription_id;
  end if;

  update public.appointments set status = 'cancelled' where id = v_row.id returning * into v_row;
  return v_row;   -- se payment_status = 'paid' via Asaas, o backend estorna (Fase 4)
end $$;

revoke execute on function public.book_appointment(uuid, uuid, uuid, timestamptz, public.payment_mode, text) from public, anon;
revoke execute on function public.cancel_my_appointment(uuid) from public, anon;
grant  execute on function public.book_appointment(uuid, uuid, uuid, timestamptz, public.payment_mode, text) to authenticated;
grant  execute on function public.cancel_my_appointment(uuid) to authenticated;
-- =====================================================================
-- SaaS Barbearia · Fase 3 · Suporte ao painel do dono/barbeiro
-- =====================================================================

-- Substitui a grade semanal de um barbeiro de forma atômica.
-- p_hours: [{"weekday":1,"start_time":"09:00","end_time":"12:00"}, ...]
create or replace function public.set_working_hours(p_barber_id uuid, p_hours jsonb)
returns setof public.working_hours
language plpgsql security definer set search_path = '' as $$
begin
  if not private.can_manage_barber(p_barber_id) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if jsonb_typeof(p_hours) <> 'array' then raise exception 'INVALID_HOURS'; end if;

  delete from public.working_hours where barber_id = p_barber_id;

  insert into public.working_hours (barber_id, weekday, start_time, end_time)
  select p_barber_id, (h ->> 'weekday')::smallint, (h ->> 'start_time')::time, (h ->> 'end_time')::time
  from jsonb_array_elements(p_hours) h;
  -- sobreposição/fim<=início caem nas constraints e desfazem tudo

  return query select * from public.working_hours where barber_id = p_barber_id order by weekday, start_time;
end $$;

-- Adiciona membro pelo e-mail (a pessoa precisa ter entrado 1x com Google).
-- Só o dono adiciona gerente; dono/gerente adicionam barbeiro.
create or replace function public.add_member_by_email(
  p_barbershop_id uuid, p_email text, p_role public.member_role, p_barber_id uuid default null
) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_user uuid;
begin
  if p_role = 'owner' then raise exception 'forbidden' using errcode = '42501'; end if;
  if not (private.is_shop_owner(p_barbershop_id)
          or (p_role = 'barber' and private.is_shop_admin(p_barbershop_id))) then
    raise exception 'forbidden' using errcode = '42501';
  end if;

  select id into v_user from public.profiles where email = lower(trim(p_email))::extensions.citext;
  if v_user is null then raise exception 'USER_NOT_FOUND'; end if;

  insert into public.barbershop_members (barbershop_id, user_id, role)
  values (p_barbershop_id, v_user, p_role)
  on conflict (barbershop_id, user_id) do update set role = excluded.role
  where public.barbershop_members.role <> 'owner';

  if p_barber_id is not null then
    update public.barbers set user_id = v_user
    where id = p_barber_id and barbershop_id = p_barbershop_id;
  end if;
  return v_user;
end $$;

-- Números do painel em uma chamada
create or replace function public.shop_dashboard(p_barbershop_id uuid)
returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_tz     text;
  v_today  date;
  v_s      public.platform_settings;
  v_result jsonb;
begin
  if not (private.is_shop_member(p_barbershop_id) or private.is_platform_admin()) then
    raise exception 'forbidden' using errcode = '42501';
  end if;

  select timezone into v_tz from public.barbershops where id = p_barbershop_id;
  v_today := (now() at time zone v_tz)::date;
  select * into v_s from public.platform_settings;

  with q as (   -- última atividade qualificada de cada cliente
    select a.customer_id, max(greatest(a.completed_at, a.paid_at)) as last_at
    from public.appointments a
    where a.barbershop_id = p_barbershop_id
      and a.status <> 'cancelled'
      and (a.status = 'completed' or a.payment_status = 'paid')
      and greatest(a.completed_at, a.paid_at) <= now()
    group by a.customer_id
  )
  select jsonb_build_object(
    'active_customers', (select count(*) from q where last_at > now() - make_interval(days => v_s.active_window_days)),
    -- clientes que saem da contagem nos próximos 7 dias se não voltarem
    'expiring_7d', (select count(*) from q
                    where last_at >  now() - make_interval(days => v_s.active_window_days)
                      and last_at <= now() - make_interval(days => v_s.active_window_days - 7)),
    'unlock_threshold', v_s.subscription_unlock_threshold,
    'active_window_days', v_s.active_window_days,
    'subscriptions_unlocked', (select subscriptions_unlocked_at is not null from public.barbershops where id = p_barbershop_id),
    'today_appointments', (select count(*) from public.appointments
                           where barbershop_id = p_barbershop_id
                             and status in ('pending_payment', 'confirmed', 'completed')
                             and (starts_at at time zone v_tz)::date = v_today),
    'month_revenue_cents', (select coalesce(sum(price_cents), 0) from public.appointments
                            where barbershop_id = p_barbershop_id
                              and payment_mode <> 'subscription'
                              and (status = 'completed' or payment_status = 'paid')
                              and status <> 'cancelled'
                              and greatest(completed_at, paid_at) >= date_trunc('month', now() at time zone v_tz) at time zone v_tz),
    'history', coalesce((select jsonb_agg(jsonb_build_object('date', snapshot_date, 'value', active_customers) order by snapshot_date)
                         from public.active_customer_snapshots
                         where barbershop_id = p_barbershop_id and snapshot_date > v_today - 60), '[]'::jsonb)
  ) into v_result;

  return v_result;
end $$;

revoke execute on function public.set_working_hours(uuid, jsonb) from public, anon;
revoke execute on function public.add_member_by_email(uuid, text, public.member_role, uuid) from public, anon;
revoke execute on function public.shop_dashboard(uuid) from public, anon;
grant execute on function public.set_working_hours(uuid, jsonb) to authenticated;
grant execute on function public.add_member_by_email(uuid, text, public.member_role, uuid) to authenticated;
grant execute on function public.shop_dashboard(uuid) to authenticated;

-- Ações da equipe na agenda (atômico; devolve crédito do plano ao cancelar)
-- p_action: confirm_deposit | complete | no_show | cancel
create or replace function public.staff_update_appointment(p_appointment_id uuid, p_action text)
returns public.appointments
language plpgsql security definer set search_path = '' as $$
declare v public.appointments;
begin
  select * into v from public.appointments where id = p_appointment_id for update;
  if not found or not private.is_shop_member(v.barbershop_id) then
    raise exception 'forbidden' using errcode = '42501';
  end if;

  case p_action
    when 'confirm_deposit' then   -- sinal/pagamento recebido fora do sistema (ex.: Pix direto)
      if v.status <> 'pending_payment' then raise exception 'INVALID_TRANSITION'; end if;
      update public.appointments
      set status = 'confirmed',
          payment_status = case when v.deposit_cents > 0 then 'deposit_paid' else 'paid' end::public.appt_payment_status
      where id = v.id returning * into v;

    when 'complete' then          -- no local: concluir = recebido
      if v.status not in ('confirmed', 'pending_payment') then raise exception 'INVALID_TRANSITION'; end if;
      update public.appointments
      set status = 'completed',
          payment_status = case when v.payment_mode = 'on_site' then 'paid' else v.payment_status end
      where id = v.id returning * into v;

    when 'no_show' then
      if v.status <> 'confirmed' or v.starts_at > now() then raise exception 'INVALID_TRANSITION'; end if;
      update public.appointments set status = 'no_show' where id = v.id returning * into v;

    when 'cancel' then
      if v.status not in ('pending_payment', 'confirmed') then raise exception 'INVALID_TRANSITION'; end if;
      if v.customer_subscription_id is not null then
        update public.customer_subscriptions set uses_in_period = greatest(uses_in_period - 1, 0)
        where id = v.customer_subscription_id;
      end if;
      update public.appointments set status = 'cancelled' where id = v.id returning * into v;

    else raise exception 'INVALID_ACTION';
  end case;
  return v;
end $$;

revoke execute on function public.staff_update_appointment(uuid, text) from public, anon;
grant  execute on function public.staff_update_appointment(uuid, text) to authenticated;
-- =====================================================================
-- SaaS Barbearia · Fase 4 · Asaas: taxas por faixa, split e pagamentos
-- Modelo: a conta MASTER (TaperPass, CNPJ) emite as cobranças; o split envia
-- (100 - taxa)% do valor LÍQUIDO para a subconta da barbearia (walletId).
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1. Taxa TaperPass por faixa de clientes ativos (substitui mensalidade em R$)
-- ---------------------------------------------------------------------
drop function if exists private.close_saas_billing(date);
drop table if exists public.saas_invoices;

alter table public.saas_pricing_tiers drop column price_cents;
alter table public.saas_pricing_tiers
  add column fee_percent numeric(5,2) not null default 0 check (fee_percent between 0 and 100);
delete from public.saas_pricing_tiers;
insert into public.saas_pricing_tiers (name, min_active, max_active, fee_percent) values
  ('Start',  0,   50,   0.00),
  ('Growth', 51,  100,  5.00),
  ('Pro',    101, 150,  3.50),
  ('Scale',  151, null, 2.50);

alter table public.platform_settings drop column subscription_split_percent;
-- true: taxa vale para assinaturas E pagamentos avulsos/sinal online. false: só assinaturas.
alter table public.platform_settings add column fee_on_single_payments boolean not null default true;

-- ---------------------------------------------------------------------
-- 2. Ajustes de schema
-- ---------------------------------------------------------------------
-- liberado pelo backend quando a subconta Asaas (walletId) existe; dono não altera
alter table public.barbershops add column online_payments_enabled boolean not null default false;

alter table public.payments alter column method drop not null;   -- null = cliente escolhe (UNDEFINED)
alter table public.payments
  add column billing_type     text,
  add column fee_percent      numeric(5,2),
  add column net_value_cents  int,
  add column refunded_at      timestamptz;

alter table public.appointments add column cancel_reason text
  check (cancel_reason in ('hold_expired', 'customer', 'staff'));

-- chave de API da subconta (só backend; schema private não é exposto)
create table private.asaas_subaccount_keys (
  barbershop_id uuid primary key references public.barbershops(id) on delete cascade,
  api_key       text not null,
  created_at    timestamptz not null default now()
);
revoke all on private.asaas_subaccount_keys from public, anon, authenticated;
grant all on private.asaas_subaccount_keys to service_role;

-- ---------------------------------------------------------------------
-- 3. Cálculo da taxa
-- ---------------------------------------------------------------------
create or replace function private.fee_percent(p_shop uuid)
returns numeric language sql stable security definer set search_path = '' as $$
  select coalesce((
    select t.fee_percent from public.saas_pricing_tiers t
    where private.active_customers_count(p_shop) between t.min_active and coalesce(t.max_active, 2147483647)
    order by t.min_active desc limit 1), 0);
$$;

-- Backend: taxa a aplicar numa cobrança nova
create or replace function public.platform_fee_for(p_barbershop_id uuid, p_kind public.payment_kind)
returns numeric language sql stable security definer set search_path = '' as $$
  select case
    when p_kind in ('appointment', 'deposit')
         and not (select fee_on_single_payments from public.platform_settings) then 0
    else private.fee_percent(p_barbershop_id) end;
$$;

-- Painel: taxa atual + tabela de faixas
create or replace function public.shop_fee_info(p_barbershop_id uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if not (private.is_shop_member(p_barbershop_id) or private.is_platform_admin()) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  return jsonb_build_object(
    'active_customers', private.active_customers_count(p_barbershop_id),
    'fee_percent', private.fee_percent(p_barbershop_id),
    'fee_on_single_payments', (select fee_on_single_payments from public.platform_settings),
    'online_payments_enabled', (select online_payments_enabled from public.barbershops where id = p_barbershop_id),
    'tiers', (select jsonb_agg(jsonb_build_object('name', name, 'min', min_active, 'max', max_active, 'fee_percent', fee_percent)
                               order by min_active) from public.saas_pricing_tiers)
  );
end $$;

-- ---------------------------------------------------------------------
-- 4. Agendamento: respeita recebimento online habilitado
-- ---------------------------------------------------------------------
create or replace function public.book_appointment(
  p_barbershop_id uuid,
  p_barber_id     uuid,
  p_service_id    uuid,
  p_starts_at     timestamptz,
  p_payment_mode  public.payment_mode,
  p_notes         text default null
) returns public.appointments
language plpgsql security definer set search_path = '' as $$
declare
  c_hold_minutes  constant int := 15;
  c_max_pending   constant int := 2;
  v_uid     uuid := auth.uid();
  v_shop    public.barbershops;
  v_svc     public.services;
  v_end     timestamptz;
  v_local   timestamp;
  v_sub     public.customer_subscriptions;
  v_plan    public.subscription_plans;
  v_status  public.appointment_status := 'confirmed';
  v_pstatus public.appt_payment_status := 'unpaid';
  v_deposit int := 0;
  v_hold    timestamptz;
  v_row     public.appointments;
begin
  if v_uid is null then raise exception 'AUTH_REQUIRED' using errcode = '28000'; end if;

  select * into v_shop from public.barbershops where id = p_barbershop_id and is_active;
  if not found then raise exception 'SHOP_NOT_FOUND'; end if;

  if not exists (select 1 from public.barbers
                 where id = p_barber_id and barbershop_id = p_barbershop_id and is_active) then
    raise exception 'BARBER_NOT_FOUND';
  end if;

  select * into v_svc from public.services
  where id = p_service_id and barbershop_id = p_barbershop_id and is_active;
  if not found then raise exception 'SERVICE_NOT_FOUND'; end if;

  -- barber_services vazio = barbeiro faz todos os serviços
  if exists (select 1 from public.barber_services where barber_id = p_barber_id)
     and not exists (select 1 from public.barber_services
                     where barber_id = p_barber_id and service_id = p_service_id) then
    raise exception 'SERVICE_NOT_OFFERED';
  end if;

  if p_starts_at < now() + make_interval(mins => v_shop.min_notice_min) then
    raise exception 'TOO_SOON';
  end if;
  if p_starts_at > now() + make_interval(days => v_shop.booking_window_days) then
    raise exception 'TOO_FAR';
  end if;

  v_end   := p_starts_at + make_interval(mins => v_svc.duration_min);
  v_local := p_starts_at at time zone v_shop.timezone;

  -- dentro da grade + alinhado ao intervalo de slots a partir do início do turno
  if not exists (
    select 1 from public.working_hours wh
    where wh.barber_id = p_barber_id
      and wh.weekday = extract(dow from v_local)
      and v_local::time >= wh.start_time
      and (v_end at time zone v_shop.timezone) <= v_local::date + wh.end_time
      and (extract(epoch from (v_local::time - wh.start_time)) / 60)::int % v_shop.slot_interval_min = 0
  ) then
    raise exception 'OUTSIDE_WORKING_HOURS';
  end if;

  if exists (select 1 from public.schedule_blocks b
             where b.barber_id = p_barber_id
               and tstzrange(b.starts_at, b.ends_at) && tstzrange(p_starts_at, v_end)) then
    raise exception 'SLOT_BLOCKED';
  end if;

  -- anti-abuso: limite de reservas aguardando pagamento
  if (select count(*) from public.appointments
      where customer_id = v_uid and barbershop_id = p_barbershop_id
        and status = 'pending_payment') >= c_max_pending then
    raise exception 'TOO_MANY_PENDING';
  end if;

  case p_payment_mode
    when 'subscription' then
      select * into v_sub from public.customer_subscriptions
      where barbershop_id = p_barbershop_id and customer_id = v_uid and status = 'active'
        and (current_period_end is null or p_starts_at < current_period_end)
      for update;
      if not found then raise exception 'NO_ACTIVE_SUBSCRIPTION'; end if;

      select * into v_plan from public.subscription_plans where id = v_sub.plan_id;
      if not exists (select 1 from public.plan_services
                     where plan_id = v_plan.id and service_id = p_service_id) then
        raise exception 'SERVICE_NOT_IN_PLAN';
      end if;
      if v_plan.uses_per_cycle is not null and v_sub.uses_in_period >= v_plan.uses_per_cycle then
        raise exception 'PLAN_LIMIT_REACHED';
      end if;

      update public.customer_subscriptions set uses_in_period = uses_in_period + 1 where id = v_sub.id;
      v_pstatus := 'paid';   -- coberto pela assinatura

    when 'online' then
      if not v_shop.online_payments_enabled then raise exception 'ONLINE_PAYMENTS_DISABLED'; end if;
      v_status := 'pending_payment';
      v_hold   := now() + make_interval(mins => c_hold_minutes);

    when 'on_site' then
      if v_shop.require_deposit and v_shop.online_payments_enabled then   -- sinal só com recebimento ativo
        v_status  := 'pending_payment';
        v_hold    := now() + make_interval(mins => c_hold_minutes);
        v_deposit := case v_shop.deposit_type
                       when 'percent' then ceil(v_svc.price_cents * v_shop.deposit_value / 100.0)::int
                       else least(v_shop.deposit_value, v_svc.price_cents) end;
      elsif not v_shop.allow_pay_on_site then
        raise exception 'PAY_ON_SITE_DISABLED';
      end if;
  end case;

  begin
    insert into public.appointments (
      barbershop_id, barber_id, service_id, customer_id, starts_at, ends_at,
      status, payment_mode, payment_status, price_cents, deposit_cents,
      customer_subscription_id, hold_expires_at, notes)
    values (
      p_barbershop_id, p_barber_id, p_service_id, v_uid, p_starts_at, v_end,
      v_status, p_payment_mode, v_pstatus, v_svc.price_cents, v_deposit,
      v_sub.id, v_hold, left(p_notes, 500))
    returning * into v_row;
  exception when exclusion_violation then
    raise exception 'SLOT_TAKEN';
  end;

  return v_row;
end $$;

-- Holds expirados: marca o motivo (permite reativar se o Pix cair depois)
create or replace function private.expire_pending_holds()
returns int language plpgsql security definer set search_path = '' as $$
declare v_rows int;
begin
  update public.appointments set status = 'cancelled', cancel_reason = 'hold_expired'
  where status = 'pending_payment' and hold_expires_at is not null and hold_expires_at < now();
  get diagnostics v_rows = row_count;
  return v_rows;
end $$;

-- ---------------------------------------------------------------------
-- 5. Transições disparadas pelo webhook (somente service_role)
-- ---------------------------------------------------------------------

-- Cobrança gerada pela assinatura (PAYMENT_CREATED) ou 1ª cobrança após criar a assinatura
create or replace function public.asaas_upsert_subscription_payment(
  p_asaas_subscription_id text, p_asaas_payment_id text, p_amount_cents int,
  p_due_date date, p_invoice_url text, p_billing_type text, p_fee_percent numeric
) returns uuid language plpgsql security definer set search_path = '' as $$
declare s public.customer_subscriptions; v_id uuid;
begin
  select * into s from public.customer_subscriptions where asaas_subscription_id = p_asaas_subscription_id;
  if not found then return null; end if;

  insert into public.payments (barbershop_id, customer_id, customer_subscription_id, kind, method, billing_type,
                               amount_cents, fee_percent, asaas_payment_id, invoice_url, due_date)
  values (s.barbershop_id, s.customer_id, s.id, 'subscription',
          case p_billing_type when 'PIX' then 'pix' when 'CREDIT_CARD' then 'credit_card' when 'BOLETO' then 'boleto' end::public.payment_method,
          p_billing_type, p_amount_cents, p_fee_percent, p_asaas_payment_id, p_invoice_url, p_due_date)
  on conflict (asaas_payment_id) do update
    set invoice_url = excluded.invoice_url, due_date = excluded.due_date,
        fee_percent = coalesce(excluded.fee_percent, public.payments.fee_percent)
  returning id into v_id;
  return v_id;
end $$;

-- PAYMENT_CONFIRMED / PAYMENT_RECEIVED (idempotente)
-- Retorno: noop | unknown_payment | appointment_paid | refund_needed | subscription_paid
create or replace function public.asaas_payment_paid(
  p_asaas_payment_id text, p_paid_at timestamptz, p_net_cents int default null, p_billing_type text default null
) returns text language plpgsql security definer set search_path = '' as $$
declare
  p public.payments;
  a public.appointments;
  v_tz text;
  v_start timestamptz;
begin
  select * into p from public.payments where asaas_payment_id = p_asaas_payment_id for update;
  if not found then return 'unknown_payment'; end if;
  if p.status in ('confirmed', 'received') then return 'noop'; end if;

  update public.payments
  set status = 'received', paid_at = coalesce(p_paid_at, now()),
      net_value_cents = coalesce(p_net_cents, net_value_cents),
      billing_type = coalesce(p_billing_type, billing_type),
      method = coalesce(method, case p_billing_type when 'PIX' then 'pix' when 'CREDIT_CARD' then 'credit_card'
                                                    when 'BOLETO' then 'boleto' end::public.payment_method)
  where id = p.id;

  -- Agendamento (avulso ou sinal)
  if p.appointment_id is not null then
    select * into a from public.appointments where id = p.appointment_id for update;

    if a.status = 'cancelled' then
      if a.cancel_reason is distinct from 'hold_expired' then return 'refund_needed'; end if;
      begin   -- Pix caiu depois do hold: reativa se o horário ainda estiver livre
        update public.appointments set status = 'confirmed', cancelled_at = null, cancel_reason = null
        where id = a.id;
      exception when exclusion_violation then
        return 'refund_needed';
      end;
    end if;

    update public.appointments
    set status = case when status = 'pending_payment' then 'confirmed' else status end,
        payment_status = case when p.kind = 'deposit' then 'deposit_paid' else 'paid' end::public.appt_payment_status
    where id = a.id;
    return 'appointment_paid';
  end if;

  -- Assinatura: ativa e abre o período (zera usos a cada novo ciclo)
  if p.customer_subscription_id is not null then
    select b.timezone into v_tz from public.barbershops b where b.id = p.barbershop_id;
    v_start := coalesce(p.due_date, (now() at time zone v_tz)::date)::timestamp at time zone v_tz;
    update public.customer_subscriptions
    set status = 'active',
        uses_in_period = case when current_period_start is distinct from v_start then 0 else uses_in_period end,
        current_period_start = v_start,
        current_period_end = v_start + interval '1 month'
    where id = p.customer_subscription_id
      and status <> 'cancelled';
    return 'subscription_paid';
  end if;

  return 'noop';
end $$;

-- PAYMENT_OVERDUE / PAYMENT_REFUNDED / PAYMENT_DELETED
create or replace function public.asaas_payment_event(p_asaas_payment_id text, p_event text)
returns text language plpgsql security definer set search_path = '' as $$
declare p public.payments;
begin
  select * into p from public.payments where asaas_payment_id = p_asaas_payment_id for update;
  if not found then return 'unknown_payment'; end if;

  case p_event
    when 'PAYMENT_OVERDUE' then
      update public.payments set status = 'overdue' where id = p.id and status = 'pending';
      if p.customer_subscription_id is not null then
        update public.customer_subscriptions set status = 'past_due'
        where id = p.customer_subscription_id and status = 'active';
      end if;
    when 'PAYMENT_REFUNDED' then
      update public.payments set status = 'refunded', refunded_at = now() where id = p.id;
      if p.appointment_id is not null then
        update public.appointments set payment_status = 'refunded' where id = p.appointment_id;
      end if;
    when 'PAYMENT_DELETED' then
      update public.payments set status = 'cancelled' where id = p.id and status in ('pending', 'overdue');
    else return 'ignored';
  end case;
  return 'ok';
end $$;

-- SUBSCRIPTION_DELETED / SUBSCRIPTION_INACTIVATED
create or replace function public.asaas_subscription_ended(p_asaas_subscription_id text)
returns text language plpgsql security definer set search_path = '' as $$
begin
  -- mantém o benefício até o fim do período pago (book_appointment checa current_period_end)
  update public.customer_subscriptions
  set cancelled_at = coalesce(cancelled_at, now()),
      status = case when status = 'active' and current_period_end > now() then 'active' else 'cancelled' end::public.subscription_status
  where asaas_subscription_id = p_asaas_subscription_id;
  return 'ok';
end $$;

-- Encerra assinaturas canceladas cujo período pago acabou (pg_cron diário)
create or replace function private.close_ended_subscriptions()
returns int language plpgsql security definer set search_path = '' as $$
declare v int;
begin
  update public.customer_subscriptions set status = 'cancelled'
  where cancelled_at is not null and status = 'active' and current_period_end <= now();
  get diagnostics v = row_count;
  return v;
end $$;

-- Onboarding: grava a subconta Asaas da barbearia e libera recebimento online
create or replace function public.store_asaas_subaccount(
  p_barbershop_id uuid, p_account_id text, p_wallet_id text, p_api_key text, p_cpf_cnpj text
) returns void language plpgsql security definer set search_path = '' as $$
begin
  update public.barbershop_billing_accounts
  set asaas_account_id = p_account_id, asaas_wallet_id = p_wallet_id, cpf_cnpj = p_cpf_cnpj,
      onboarding_status = 'pending_documents'
  where barbershop_id = p_barbershop_id;
  insert into private.asaas_subaccount_keys (barbershop_id, api_key) values (p_barbershop_id, p_api_key)
  on conflict (barbershop_id) do update set api_key = excluded.api_key;
  update public.barbershops set online_payments_enabled = true where id = p_barbershop_id;
end $$;

-- ---------------------------------------------------------------------
-- 6. Grants
-- ---------------------------------------------------------------------
revoke execute on function public.platform_fee_for(uuid, public.payment_kind) from public, anon, authenticated;
revoke execute on function public.asaas_upsert_subscription_payment(text, text, int, date, text, text, numeric) from public, anon, authenticated;
revoke execute on function public.asaas_payment_paid(text, timestamptz, int, text) from public, anon, authenticated;
revoke execute on function public.asaas_payment_event(text, text) from public, anon, authenticated;
revoke execute on function public.asaas_subscription_ended(text) from public, anon, authenticated;
revoke execute on function public.store_asaas_subaccount(uuid, text, text, text, text) from public, anon, authenticated;
grant execute on function public.store_asaas_subaccount(uuid, text, text, text, text) to service_role;
grant execute on function public.platform_fee_for(uuid, public.payment_kind) to service_role;
grant execute on function public.asaas_upsert_subscription_payment(text, text, int, date, text, text, numeric) to service_role;
grant execute on function public.asaas_payment_paid(text, timestamptz, int, text) to service_role;
grant execute on function public.asaas_payment_event(text, text) to service_role;
grant execute on function public.asaas_subscription_ended(text) to service_role;
revoke execute on function public.shop_fee_info(uuid) from public, anon;
grant  execute on function public.shop_fee_info(uuid) to authenticated, service_role;
revoke execute on all functions in schema private from public, anon, authenticated;
grant execute on function private.is_platform_admin(), private.is_shop_member(uuid), private.is_shop_admin(uuid),
  private.is_shop_owner(uuid), private.can_manage_barber(uuid), private.shop_of_barber(uuid),
  private.shop_of_plan(uuid), private.is_backend()
  to anon, authenticated, service_role;
grant execute on all functions in schema private to service_role;

-- pg_cron (substitui o job 'close-saas-billing', que deixa de existir):
-- select cron.unschedule('close-saas-billing');
-- select cron.schedule('close-ended-subscriptions', '20 3 * * *', $$ select private.close_ended_subscriptions(); $$);
-- =====================================================================
-- SaaS Barbearia · Fase 4b · Modelo de cobrança definido pelo Lucas
--  • % por faixa de clientes ativos: SÓ nas assinaturas do clube (split)
--  • Avulso e sinal: sem taxa
--  • Mensalidade fixa de R$ 199,90 para o uso avulso: 30 dias grátis desde o
--    cadastro, depois cobrança mensal. Atraso: 3 dias -> aviso no painel;
--    7 dias -> a barbearia para de receber novos agendamentos online.
--  • Quando o clube é liberado (>= 50 ativos, definitivo) a mensalidade deixa de
--    existir: o backend cancela a assinatura no Asaas e vale só a % do clube.
-- =====================================================================

update public.platform_settings set fee_on_single_payments = false;
alter table public.platform_settings alter column fee_on_single_payments set default false;
alter table public.platform_settings
  add column platform_monthly_fee_cents int not null default 19990,
  add column trial_days                 int not null default 30,
  add column warn_days                  int not null default 3,   -- atraso que liga o aviso no painel
  add column grace_days                 int not null default 7;   -- atraso que pausa novos agendamentos

alter table public.barbershops add column trial_ends_at timestamptz;
update public.barbershops set trial_ends_at = created_at + interval '30 days' where trial_ends_at is null;
alter table public.barbershops alter column trial_ends_at set default (now() + interval '30 days');
alter table public.barbershops alter column trial_ends_at set not null;

create type public.platform_billing_status as enum ('none', 'pending', 'active', 'overdue', 'cancelled');

alter table public.barbershop_billing_accounts
  add column platform_subscription_id text unique,               -- assinatura Asaas da mensalidade
  add column platform_billing_status  public.platform_billing_status not null default 'none',
  add column platform_paid_until      timestamptz;

-- Situação da mensalidade: ok | warning (>= 3 dias de atraso) | blocked (>= 7) | exempt (clube liberado)
-- "Vencimento" = fim do teste grátis ou fim do último período pago, o que for maior.
create or replace function private.platform_billing_state(p_shop uuid)
returns text language sql stable security definer set search_path = '' as $$
  select coalesce((
    select case
      when b.subscriptions_unlocked_at is not null then 'exempt'
      when now() >= greatest(b.trial_ends_at, coalesce(a.platform_paid_until, b.trial_ends_at)) + make_interval(days => s.grace_days) then 'blocked'
      when now() >= greatest(b.trial_ends_at, coalesce(a.platform_paid_until, b.trial_ends_at)) + make_interval(days => s.warn_days) then 'warning'
      else 'ok' end
    from public.barbershops b
    join public.barbershop_billing_accounts a on a.barbershop_id = b.id
    cross join public.platform_settings s
    where b.id = p_shop), 'blocked');
$$;

create or replace function public.platform_billing_state(p_barbershop_id uuid)
returns text language sql stable security definer set search_path = '' as $$
  select private.platform_billing_state(p_barbershop_id);
$$;

-- Acesso ao sistema = qualquer estado exceto blocked
create or replace function private.platform_access(p_shop uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select private.platform_billing_state(p_shop) <> 'blocked';
$$;

create or replace function public.platform_access(p_barbershop_id uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select private.platform_access(p_barbershop_id);
$$;

-- Sem acesso: não entram novos agendamentos (cliente ou equipe)
create or replace function private.enforce_platform_access()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if not private.platform_access(new.barbershop_id) then
    raise exception 'SHOP_BILLING_INACTIVE: mensalidade TaperPass pendente' using errcode = 'P0001';
  end if;
  return new;
end $$;
create trigger trg_appointments_platform_access before insert on public.appointments
  for each row execute function private.enforce_platform_access();

-- Clube vendável = desbloqueado (>= 50 ativos) + recebimento online + acesso ao sistema
create or replace function private.club_selling(p_shop uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce((
    select b.subscriptions_unlocked_at is not null and b.online_payments_enabled and private.platform_access(b.id)
    from public.barbershops b
    where b.id = p_shop), false);
$$;

-- Leitura pública (vitrine decide se mostra "Assinar")
create or replace function public.club_selling(p_barbershop_id uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select private.club_selling(p_barbershop_id);
$$;

-- Novas assinaturas de clientes exigem clube vendável (vale até para service_role)
create or replace function private.enforce_club_selling()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if not private.club_selling(new.barbershop_id) then
    raise exception 'CLUB_INACTIVE: clube indisponível nesta barbearia' using errcode = 'P0001';
  end if;
  return new;
end $$;
create trigger trg_customer_subs_club_active before insert on public.customer_subscriptions
  for each row execute function private.enforce_club_selling();

-- Webhook: cobranças da mensalidade TaperPass (kind = saas_fee)
create or replace function public.asaas_upsert_platform_fee_payment(
  p_asaas_subscription_id text, p_asaas_payment_id text, p_amount_cents int,
  p_due_date date, p_invoice_url text, p_billing_type text
) returns uuid language plpgsql security definer set search_path = '' as $$
declare v_shop uuid; v_id uuid;
begin
  select barbershop_id into v_shop from public.barbershop_billing_accounts where platform_subscription_id = p_asaas_subscription_id;
  if v_shop is null then return null; end if;
  insert into public.payments (barbershop_id, kind, billing_type, amount_cents, fee_percent, asaas_payment_id, invoice_url, due_date)
  values (v_shop, 'saas_fee', p_billing_type, p_amount_cents, 100, p_asaas_payment_id, p_invoice_url, p_due_date)
  on conflict (asaas_payment_id) do update set invoice_url = excluded.invoice_url, due_date = excluded.due_date
  returning id into v_id;
  return v_id;
end $$;

-- Reaproveita o fluxo de pago/atraso/fim: estende as funções da Fase 4
create or replace function private.platform_fee_paid(p_payment public.payments)
returns void language plpgsql security definer set search_path = '' as $$
declare v_tz text; v_start timestamptz;
begin
  select timezone into v_tz from public.barbershops where id = p_payment.barbershop_id;
  v_start := coalesce(p_payment.due_date, (now() at time zone v_tz)::date)::timestamp at time zone v_tz;
  update public.barbershop_billing_accounts
  set platform_billing_status = 'active',
      platform_paid_until = greatest(coalesce(platform_paid_until, v_start), v_start + interval '1 month')
  where barbershop_id = p_payment.barbershop_id;
end $$;

create or replace function public.asaas_payment_paid(
  p_asaas_payment_id text, p_paid_at timestamptz, p_net_cents int default null, p_billing_type text default null
) returns text language plpgsql security definer set search_path = '' as $$
declare
  p public.payments;
  a public.appointments;
  v_tz text;
  v_start timestamptz;
begin
  select * into p from public.payments where asaas_payment_id = p_asaas_payment_id for update;
  if not found then return 'unknown_payment'; end if;
  if p.status in ('confirmed', 'received') then return 'noop'; end if;

  update public.payments
  set status = 'received', paid_at = coalesce(p_paid_at, now()),
      net_value_cents = coalesce(p_net_cents, net_value_cents),
      billing_type = coalesce(p_billing_type, billing_type),
      method = coalesce(method, case p_billing_type when 'PIX' then 'pix' when 'CREDIT_CARD' then 'credit_card'
                                                    when 'BOLETO' then 'boleto' end::public.payment_method)
  where id = p.id;

  if p.kind = 'saas_fee' then
    perform private.platform_fee_paid(p);
    return 'platform_fee_paid';
  end if;

  if p.appointment_id is not null then
    select * into a from public.appointments where id = p.appointment_id for update;
    if a.status = 'cancelled' then
      if a.cancel_reason is distinct from 'hold_expired' then return 'refund_needed'; end if;
      begin
        update public.appointments set status = 'confirmed', cancelled_at = null, cancel_reason = null
        where id = a.id;
      exception when exclusion_violation then
        return 'refund_needed';
      end;
    end if;
    update public.appointments
    set status = case when status = 'pending_payment' then 'confirmed' else status end,
        payment_status = case when p.kind = 'deposit' then 'deposit_paid' else 'paid' end::public.appt_payment_status
    where id = a.id;
    return 'appointment_paid';
  end if;

  if p.customer_subscription_id is not null then
    select b.timezone into v_tz from public.barbershops b where b.id = p.barbershop_id;
    v_start := coalesce(p.due_date, (now() at time zone v_tz)::date)::timestamp at time zone v_tz;
    update public.customer_subscriptions
    set status = 'active',
        uses_in_period = case when current_period_start is distinct from v_start then 0 else uses_in_period end,
        current_period_start = v_start,
        current_period_end = v_start + interval '1 month'
    where id = p.customer_subscription_id and status <> 'cancelled';
    return 'subscription_paid';
  end if;
  return 'noop';
end $$;

create or replace function public.asaas_payment_event(p_asaas_payment_id text, p_event text)
returns text language plpgsql security definer set search_path = '' as $$
declare p public.payments;
begin
  select * into p from public.payments where asaas_payment_id = p_asaas_payment_id for update;
  if not found then return 'unknown_payment'; end if;
  case p_event
    when 'PAYMENT_OVERDUE' then
      update public.payments set status = 'overdue' where id = p.id and status = 'pending';
      if p.customer_subscription_id is not null then
        update public.customer_subscriptions set status = 'past_due'
        where id = p.customer_subscription_id and status = 'active';
      end if;
      if p.kind = 'saas_fee' then   -- mensalidade atrasada (acesso segue até paid_until + tolerância)
        update public.barbershop_billing_accounts set platform_billing_status = 'overdue'
        where barbershop_id = p.barbershop_id and platform_billing_status = 'active';
      end if;
    when 'PAYMENT_REFUNDED' then
      update public.payments set status = 'refunded', refunded_at = now() where id = p.id;
      if p.appointment_id is not null then
        update public.appointments set payment_status = 'refunded' where id = p.appointment_id;
      end if;
    when 'PAYMENT_DELETED' then
      update public.payments set status = 'cancelled' where id = p.id and status in ('pending', 'overdue');
    else return 'ignored';
  end case;
  return 'ok';
end $$;

create or replace function public.asaas_subscription_ended(p_asaas_subscription_id text)
returns text language plpgsql security definer set search_path = '' as $$
begin
  update public.customer_subscriptions
  set cancelled_at = coalesce(cancelled_at, now()),
      status = case when status = 'active' and current_period_end > now() then 'active' else 'cancelled' end::public.subscription_status
  where asaas_subscription_id = p_asaas_subscription_id;
  update public.barbershop_billing_accounts set platform_billing_status = 'cancelled'
  where platform_subscription_id = p_asaas_subscription_id;
  return 'ok';
end $$;

-- Mensalidades que devem ser canceladas no Asaas porque o clube foi liberado
create or replace function public.platform_subscriptions_to_cancel()
returns table (barbershop_id uuid, platform_subscription_id text)
language sql stable security definer set search_path = '' as $$
  select a.barbershop_id, a.platform_subscription_id
  from public.barbershop_billing_accounts a
  join public.barbershops b on b.id = a.barbershop_id
  where b.subscriptions_unlocked_at is not null
    and a.platform_subscription_id is not null
    and a.platform_billing_status in ('pending', 'active', 'overdue');
$$;

-- Backend grava a assinatura da mensalidade criada no Asaas
create or replace function public.store_platform_subscription(p_barbershop_id uuid, p_asaas_customer_id text, p_asaas_subscription_id text)
returns void language sql security definer set search_path = '' as $$
  update public.barbershop_billing_accounts
  set asaas_customer_id = p_asaas_customer_id, platform_subscription_id = p_asaas_subscription_id, platform_billing_status = 'pending'
  where barbershop_id = p_barbershop_id;
$$;

-- shop_fee_info com dados da mensalidade
create or replace function public.shop_fee_info(p_barbershop_id uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if not (private.is_shop_member(p_barbershop_id) or private.is_platform_admin()) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  return jsonb_build_object(
    'active_customers', private.active_customers_count(p_barbershop_id),
    'fee_percent', private.fee_percent(p_barbershop_id),
    'fee_on_single_payments', (select fee_on_single_payments from public.platform_settings),
    'platform_monthly_fee_cents', (select platform_monthly_fee_cents from public.platform_settings),
    'trial_ends_at', (select trial_ends_at from public.barbershops where id = p_barbershop_id),
    'platform_access', private.platform_access(p_barbershop_id),
    'platform_billing_state', private.platform_billing_state(p_barbershop_id),
    'online_payments_enabled', (select online_payments_enabled from public.barbershops where id = p_barbershop_id),
    'platform_billing_status', (select platform_billing_status from public.barbershop_billing_accounts where barbershop_id = p_barbershop_id),
    'platform_paid_until', (select platform_paid_until from public.barbershop_billing_accounts where barbershop_id = p_barbershop_id),
    'tiers', (select jsonb_agg(jsonb_build_object('name', name, 'min', min_active, 'max', max_active, 'fee_percent', fee_percent)
                               order by min_active) from public.saas_pricing_tiers)
  );
end $$;

revoke execute on function public.asaas_upsert_platform_fee_payment(text, text, int, date, text, text) from public, anon, authenticated;
revoke execute on function public.store_platform_subscription(uuid, text, text) from public, anon, authenticated;
revoke execute on function public.platform_subscriptions_to_cancel() from public, anon, authenticated;
grant execute on function public.platform_subscriptions_to_cancel() to service_role;
revoke execute on function public.asaas_payment_paid(text, timestamptz, int, text) from public, anon, authenticated;
revoke execute on function public.asaas_payment_event(text, text) from public, anon, authenticated;
revoke execute on function public.asaas_subscription_ended(text) from public, anon, authenticated;
grant execute on function public.asaas_upsert_platform_fee_payment(text, text, int, date, text, text) to service_role;
grant execute on function public.store_platform_subscription(uuid, text, text) to service_role;
grant execute on function public.asaas_payment_paid(text, timestamptz, int, text) to service_role;
grant execute on function public.asaas_payment_event(text, text) to service_role;
grant execute on function public.asaas_subscription_ended(text) to service_role;
grant execute on function public.club_selling(uuid) to anon, authenticated, service_role;
grant execute on function public.platform_access(uuid) to anon, authenticated, service_role;
grant execute on function public.platform_billing_state(uuid) to anon, authenticated, service_role;
revoke execute on all functions in schema private from public, anon, authenticated;
grant execute on function private.is_platform_admin(), private.is_shop_member(uuid), private.is_shop_admin(uuid),
  private.is_shop_owner(uuid), private.can_manage_barber(uuid), private.shop_of_barber(uuid),
  private.shop_of_plan(uuid), private.is_backend()
  to anon, authenticated, service_role;
grant execute on all functions in schema private to service_role;
-- =====================================================================
-- SaaS Barbearia · Super Admin (dono da plataforma TaperPass)
-- Hierarquia: Super Admin (profiles.is_platform_admin)
--           > Admin (membros da barbearia: dono / gerente / barbeiro)
--           > Cliente (qualquer usuário logado)
-- =====================================================================

alter table public.profiles
  add column username          extensions.citext unique check (username ~ '^[a-z0-9._-]{3,30}$'),
  add column must_set_password boolean not null default false;
-- (update dessas colunas e de is_platform_admin continua proibido para o usuário: grants por coluna da Fase 1)

-- Super Admin enxerga e opera qualquer barbearia
create or replace function private.is_shop_member(p_shop uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.barbershop_members m
                 where m.barbershop_id = p_shop and m.user_id = auth.uid())
      or private.is_platform_admin();
$$;

create or replace function private.is_shop_admin(p_shop uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.barbershop_members m
                 where m.barbershop_id = p_shop and m.user_id = auth.uid() and m.role in ('owner', 'manager'))
      or private.is_platform_admin();
$$;

create or replace function private.is_shop_owner(p_shop uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.barbershop_members m
                 where m.barbershop_id = p_shop and m.user_id = auth.uid() and m.role = 'owner')
      or private.is_platform_admin();
$$;

-- Visão geral da plataforma (só Super Admin)
create or replace function public.admin_overview()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v jsonb;
begin
  if not private.is_platform_admin() then raise exception 'forbidden' using errcode = '42501'; end if;

  with shops as (
    select b.id, b.name, b.slug, b.created_at, b.is_active, b.trial_ends_at,
           b.subscriptions_unlocked_at is not null as club_unlocked, b.online_payments_enabled,
           a.platform_billing_status, a.platform_paid_until,
           private.platform_billing_state(b.id) as billing_state,
           private.active_customers_count(b.id) as active_customers,
           private.fee_percent(b.id) as fee_percent,
           (select p.email from public.profiles p where p.id = b.owner_id) as owner_email,
           (select count(*) from public.customer_subscriptions cs where cs.barbershop_id = b.id and cs.status = 'active') as subscribers
    from public.barbershops b
    left join public.barbershop_billing_accounts a on a.barbershop_id = b.id
  )
  select jsonb_build_object(
    'totals', jsonb_build_object(
      'shops', (select count(*) from shops),
      'active_shops', (select count(*) from shops where is_active),
      'in_trial', (select count(*) from shops where not club_unlocked and trial_ends_at > now()),
      'paying_monthly', (select count(*) from shops where platform_billing_status = 'active' and not club_unlocked),
      'blocked', (select count(*) from shops where billing_state = 'blocked'),
      'club_unlocked', (select count(*) from shops where club_unlocked),
      'subscribers', (select coalesce(sum(subscribers), 0) from shops),
      -- receita TaperPass recebida nos últimos 30 dias
      'monthly_fees_30d_cents', (select coalesce(sum(amount_cents), 0) from public.payments
                                 where kind = 'saas_fee' and status in ('received', 'confirmed') and paid_at > now() - interval '30 days'),
      'club_fees_30d_cents', (select coalesce(round(sum(coalesce(net_value_cents, amount_cents) * fee_percent / 100)), 0) from public.payments
                              where kind = 'subscription' and status in ('received', 'confirmed') and paid_at > now() - interval '30 days')
    ),
    'shops', coalesce((select jsonb_agg(to_jsonb(s) order by s.created_at desc) from shops s), '[]'::jsonb)
  ) into v;
  return v;
end $$;

create or replace function public.admin_set_shop_active(p_barbershop_id uuid, p_active boolean)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not private.is_platform_admin() then raise exception 'forbidden' using errcode = '42501'; end if;
  update public.barbershops set is_active = p_active where id = p_barbershop_id;
end $$;

revoke execute on function public.admin_overview() from public, anon;
revoke execute on function public.admin_set_shop_active(uuid, boolean) from public, anon;
grant execute on function public.admin_overview() to authenticated;
grant execute on function public.admin_set_shop_active(uuid, boolean) to authenticated;
revoke execute on all functions in schema private from public, anon, authenticated;
grant execute on function private.is_platform_admin(), private.is_shop_member(uuid), private.is_shop_admin(uuid),
  private.is_shop_owner(uuid), private.can_manage_barber(uuid), private.shop_of_barber(uuid),
  private.shop_of_plan(uuid), private.is_backend()
  to anon, authenticated, service_role;
grant execute on all functions in schema private to service_role;
-- =====================================================================
-- TaperPass · Painel de gestão do Super Admin
--  - plano manual por barbearia (auto / avulso / clube / cortesia)
--  - taxa manual (substitui a tabela de faixas)
--  - desconto na mensalidade avulsa
--  - teste grátis estendido, observações internas
--  - métricas por barbearia (ativos, inativos, faturamento, ganho TaperPass)
--  - histórico de alterações do Super Admin
-- =====================================================================

drop function if exists public.admin_overview();  -- substituída pela versão com período

create type public.shop_plan_mode as enum ('auto', 'avulso', 'clube', 'cortesia');

alter table public.barbershops
  add column plan_mode public.shop_plan_mode not null default 'auto';
-- (dono não altera: barbershops usa grant de update por coluna e esta coluna não entra)

alter table public.barbershop_billing_accounts
  add column fee_override_percent     numeric(5,2) check (fee_override_percent between 0 and 100),
  add column monthly_discount_percent numeric(5,2) not null default 0
             check (monthly_discount_percent between 0 and 90),   -- 100% = use o plano Cortesia
  add column admin_notes              text;

create table public.platform_admin_log (
  id            bigint generated always as identity primary key,
  admin_id      uuid references public.profiles(id) on delete set null,
  barbershop_id uuid references public.barbershops(id) on delete cascade,
  action        text not null,
  details       jsonb not null default '{}',
  created_at    timestamptz not null default now()
);
create index on public.platform_admin_log (barbershop_id, created_at desc);
alter table public.platform_admin_log enable row level security;
create policy "admin_log_read" on public.platform_admin_log for select to authenticated
  using (private.is_platform_admin());
grant select on public.platform_admin_log to authenticated;

-- ---------- regras ----------

-- Taxa: manual (se houver) senão a faixa por clientes ativos
create or replace function private.fee_percent(p_shop uuid)
returns numeric language sql stable security definer set search_path = '' as $$
  select coalesce(
    (select a.fee_override_percent from public.barbershop_billing_accounts a where a.barbershop_id = p_shop),
    (select t.fee_percent from public.saas_pricing_tiers t
      where private.active_customers_count(p_shop) between t.min_active and coalesce(t.max_active, 2147483647)
      order by t.min_active desc limit 1),
    0);
$$;

-- Mensalidade efetiva (com desconto)
create or replace function private.platform_fee_cents(p_shop uuid)
returns int language sql stable security definer set search_path = '' as $$
  select round(s.platform_monthly_fee_cents * (1 - coalesce(a.monthly_discount_percent, 0) / 100))::int
  from public.platform_settings s
  left join public.barbershop_billing_accounts a on a.barbershop_id = p_shop;
$$;

-- Plano "avulso" forçado: o clube não destrava sozinho
create or replace function private.refresh_subscription_gate(p_shop uuid)
returns boolean language plpgsql security definer set search_path = '' as $$
declare
  v_unlocked timestamptz;
  v_mode public.shop_plan_mode;
  v_threshold int;
begin
  select subscriptions_unlocked_at, plan_mode into v_unlocked, v_mode from public.barbershops where id = p_shop;
  if v_unlocked is not null then return true; end if;
  if v_mode = 'avulso' then return false; end if;

  select subscription_unlock_threshold into v_threshold from public.platform_settings;
  if private.active_customers_count(p_shop) >= v_threshold then
    update public.barbershops set subscriptions_unlocked_at = now()
    where id = p_shop and subscriptions_unlocked_at is null;
    return true;
  end if;
  return false;
end $$;

-- Cortesia = sem mensalidade (como o clube), sem bloquear por atraso
create or replace function private.platform_billing_state(p_shop uuid)
returns text language sql stable security definer set search_path = '' as $$
  select coalesce((
    select case
      when b.subscriptions_unlocked_at is not null or b.plan_mode = 'cortesia' then 'exempt'
      when now() >= greatest(b.trial_ends_at, coalesce(a.platform_paid_until, b.trial_ends_at)) + make_interval(days => s.grace_days) then 'blocked'
      when now() >= greatest(b.trial_ends_at, coalesce(a.platform_paid_until, b.trial_ends_at)) + make_interval(days => s.warn_days) then 'warning'
      else 'ok' end
    from public.barbershops b
    join public.barbershop_billing_accounts a on a.barbershop_id = b.id
    cross join public.platform_settings s
    where b.id = p_shop), 'blocked');
$$;

-- Mensalidades a cancelar no Asaas: clube liberado OU cortesia
create or replace function public.platform_subscriptions_to_cancel()
returns table (barbershop_id uuid, platform_subscription_id text)
language sql stable security definer set search_path = '' as $$
  select a.barbershop_id, a.platform_subscription_id
  from public.barbershop_billing_accounts a
  join public.barbershops b on b.id = a.barbershop_id
  where (b.subscriptions_unlocked_at is not null or b.plan_mode = 'cortesia')
    and a.platform_subscription_id is not null
    and a.platform_billing_status in ('pending', 'active', 'overdue');
$$;

-- Info de cobrança (painel da barbearia + backend): agora com taxa manual e desconto
create or replace function public.shop_fee_info(p_barbershop_id uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if not (private.is_shop_member(p_barbershop_id) or private.is_platform_admin() or private.is_backend()) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  return jsonb_build_object(
    'active_customers', private.active_customers_count(p_barbershop_id),
    'fee_percent', private.fee_percent(p_barbershop_id),
    'fee_is_manual', (select fee_override_percent is not null from public.barbershop_billing_accounts where barbershop_id = p_barbershop_id),
    'fee_on_single_payments', (select fee_on_single_payments from public.platform_settings),
    'platform_monthly_fee_cents', private.platform_fee_cents(p_barbershop_id),
    'platform_monthly_fee_full_cents', (select platform_monthly_fee_cents from public.platform_settings),
    'monthly_discount_percent', (select monthly_discount_percent from public.barbershop_billing_accounts where barbershop_id = p_barbershop_id),
    'plan_mode', (select plan_mode from public.barbershops where id = p_barbershop_id),
    'trial_ends_at', (select trial_ends_at from public.barbershops where id = p_barbershop_id),
    'platform_access', private.platform_access(p_barbershop_id),
    'platform_billing_state', private.platform_billing_state(p_barbershop_id),
    'online_payments_enabled', (select online_payments_enabled from public.barbershops where id = p_barbershop_id),
    'platform_billing_status', (select platform_billing_status from public.barbershop_billing_accounts where barbershop_id = p_barbershop_id),
    'platform_paid_until', (select platform_paid_until from public.barbershop_billing_accounts where barbershop_id = p_barbershop_id),
    'tiers', (select jsonb_agg(jsonb_build_object('name', name, 'min', min_active, 'max', max_active, 'fee_percent', fee_percent)
                               order by min_active) from public.saas_pricing_tiers)
  );
end $$;

-- ---------- métricas ----------

-- Faturamento da barbearia no período: atendimentos pagos/concluídos (exceto os cobertos
-- pela assinatura) + mensalidades do clube recebidas. Ganho TaperPass: mensalidade avulsa + % do clube.
create or replace function private.shop_period_metrics(p_shop uuid, p_from timestamptz)
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'active_customers', private.active_customers_count(p_shop),
    'total_customers', (select count(*) from public.barbershop_customers c where c.barbershop_id = p_shop),
    'appointments', (select count(*) from public.appointments a
                     where a.barbershop_id = p_shop and a.status = 'completed' and a.completed_at >= p_from),
    'services_cents', (select coalesce(sum(a.price_cents), 0) from public.appointments a
                       where a.barbershop_id = p_shop and a.status <> 'cancelled' and a.payment_mode <> 'subscription'
                         and (a.status = 'completed' or a.payment_status = 'paid')
                         and greatest(a.completed_at, a.paid_at) >= p_from),
    'club_cents', (select coalesce(sum(p.amount_cents), 0) from public.payments p
                   where p.barbershop_id = p_shop and p.kind = 'subscription'
                     and p.status in ('received', 'confirmed') and p.paid_at >= p_from),
    'monthly_fee_paid_cents', (select coalesce(sum(p.amount_cents), 0) from public.payments p
                               where p.barbershop_id = p_shop and p.kind = 'saas_fee'
                                 and p.status in ('received', 'confirmed') and p.paid_at >= p_from),
    'club_fee_paid_cents', (select coalesce(round(sum(coalesce(p.net_value_cents, p.amount_cents) * coalesce(p.fee_percent, 0) / 100)), 0)
                            from public.payments p
                            where p.barbershop_id = p_shop and p.kind = 'subscription'
                              and p.status in ('received', 'confirmed') and p.paid_at >= p_from),
    'subscribers', (select count(*) from public.customer_subscriptions cs where cs.barbershop_id = p_shop and cs.status = 'active')
  );
$$;

create or replace function public.admin_overview(p_days int default 30)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v jsonb; v_from timestamptz := now() - make_interval(days => greatest(1, least(p_days, 365)));
begin
  if not private.is_platform_admin() then raise exception 'forbidden' using errcode = '42501'; end if;

  with base as (
    select b.id, b.name, b.slug, b.created_at, b.is_active, b.trial_ends_at, b.plan_mode,
           b.subscriptions_unlocked_at is not null as club_unlocked, b.online_payments_enabled,
           a.platform_billing_status, a.platform_paid_until, a.fee_override_percent, a.monthly_discount_percent,
           private.platform_billing_state(b.id) as billing_state,
           private.fee_percent(b.id) as fee_percent,
           private.platform_fee_cents(b.id) as monthly_fee_cents,
           (select p.email from public.profiles p where p.id = b.owner_id) as owner_email,
           private.shop_period_metrics(b.id, v_from) as m
    from public.barbershops b
    left join public.barbershop_billing_accounts a on a.barbershop_id = b.id
  ), shops as (
    select base.*, (m->>'active_customers')::int as active_customers,
           (m->>'total_customers')::int - (m->>'active_customers')::int as inactive_customers,
           (m->>'subscribers')::int as subscribers,
           (m->>'services_cents')::bigint + (m->>'club_cents')::bigint as revenue_cents,
           (m->>'monthly_fee_paid_cents')::bigint + (m->>'club_fee_paid_cents')::bigint as taperpass_cents
    from base
  )
  select jsonb_build_object(
    'days', extract(day from now() - v_from)::int,
    'totals', jsonb_build_object(
      'shops', (select count(*) from shops),
      'active_shops', (select count(*) from shops where is_active),
      'in_trial', (select count(*) from shops where billing_state <> 'exempt' and trial_ends_at > now()),
      'paying_monthly', (select count(*) from shops where platform_billing_status = 'active' and billing_state <> 'exempt'),
      'warning', (select count(*) from shops where billing_state = 'warning'),
      'blocked', (select count(*) from shops where billing_state = 'blocked'),
      'club_unlocked', (select count(*) from shops where club_unlocked),
      'subscribers', (select coalesce(sum(subscribers), 0) from shops),
      'active_customers', (select coalesce(sum(active_customers), 0) from shops),
      'inactive_customers', (select coalesce(sum(inactive_customers), 0) from shops),
      'revenue_cents', (select coalesce(sum(revenue_cents), 0) from shops),
      'taperpass_cents', (select coalesce(sum(taperpass_cents), 0) from shops),
      'monthly_fees_cents', (select coalesce(sum((m->>'monthly_fee_paid_cents')::bigint), 0) from shops),
      'club_fees_cents', (select coalesce(sum((m->>'club_fee_paid_cents')::bigint), 0) from shops),
      -- receita recorrente prevista: mensalidades ativas (com desconto)
      'mrr_monthly_cents', (select coalesce(sum(monthly_fee_cents), 0) from shops
                            where platform_billing_status = 'active' and billing_state <> 'exempt' and is_active)
    ),
    'shops', coalesce((select jsonb_agg(to_jsonb(s) - 'm' order by s.revenue_cents desc, s.created_at desc) from shops s), '[]'::jsonb)
  ) into v;
  return v;
end $$;

-- Detalhe de uma barbearia (página de gestão)
create or replace function public.admin_shop_detail(p_barbershop_id uuid, p_days int default 30)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_from timestamptz := now() - make_interval(days => greatest(1, least(p_days, 365)));
begin
  if not private.is_platform_admin() then raise exception 'forbidden' using errcode = '42501'; end if;
  return (
    select jsonb_build_object(
      'shop', jsonb_build_object('id', b.id, 'name', b.name, 'slug', b.slug, 'is_active', b.is_active, 'created_at', b.created_at,
                                 'trial_ends_at', b.trial_ends_at, 'plan_mode', b.plan_mode,
                                 'club_unlocked_at', b.subscriptions_unlocked_at, 'online_payments_enabled', b.online_payments_enabled,
                                 'owner_email', (select p.email from public.profiles p where p.id = b.owner_id),
                                 'owner_name', (select p.full_name from public.profiles p where p.id = b.owner_id)),
      'billing', jsonb_build_object('state', private.platform_billing_state(b.id), 'status', a.platform_billing_status,
                                    'paid_until', a.platform_paid_until, 'has_subscription', a.platform_subscription_id is not null,
                                    'fee_percent', private.fee_percent(b.id), 'fee_override_percent', a.fee_override_percent,
                                    'monthly_discount_percent', a.monthly_discount_percent,
                                    'monthly_fee_cents', private.platform_fee_cents(b.id),
                                    'monthly_fee_full_cents', (select platform_monthly_fee_cents from public.platform_settings),
                                    'notes', a.admin_notes),
      'metrics', private.shop_period_metrics(b.id, v_from),
      'metrics_all_time', private.shop_period_metrics(b.id, '-infinity'),
      'log', coalesce((select jsonb_agg(jsonb_build_object('at', l.created_at, 'action', l.action, 'details', l.details,
                                                            'by', (select p.username from public.profiles p where p.id = l.admin_id))
                                         order by l.created_at desc)
                       from (select * from public.platform_admin_log where barbershop_id = b.id order by created_at desc limit 30) l), '[]'::jsonb)
    )
    from public.barbershops b
    left join public.barbershop_billing_accounts a on a.barbershop_id = b.id
    where b.id = p_barbershop_id
  );
end $$;

-- ---------- ações do Super Admin (todas registradas no histórico) ----------

create or replace function private.admin_log(p_shop uuid, p_action text, p_details jsonb)
returns void language sql security definer set search_path = '' as $$
  insert into public.platform_admin_log (admin_id, barbershop_id, action, details) values (auth.uid(), p_shop, p_action, p_details);
$$;

create or replace function private.require_platform_admin()
returns void language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.is_platform_admin() then raise exception 'forbidden' using errcode = '42501'; end if;
end $$;

create or replace function public.admin_set_shop_plan(p_barbershop_id uuid, p_mode public.shop_plan_mode)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_old public.shop_plan_mode; v_was_exempt boolean;
begin
  perform private.require_platform_admin();
  select plan_mode, private.platform_billing_state(id) = 'exempt' into v_old, v_was_exempt
  from public.barbershops where id = p_barbershop_id for update;
  if not found then raise exception 'not_found'; end if;

  update public.barbershops set plan_mode = p_mode,
    subscriptions_unlocked_at = case
      when p_mode = 'clube'  then coalesce(subscriptions_unlocked_at, now())
      when p_mode = 'avulso' then null
      else subscriptions_unlocked_at end,
    -- saiu de um plano sem mensalidade: o prazo da mensalidade começa agora (não bloqueia na hora)
    trial_ends_at = case when p_mode in ('avulso', 'auto') and v_was_exempt then greatest(trial_ends_at, now()) else trial_ends_at end
  where id = p_barbershop_id;

  if p_mode = 'auto' then perform private.refresh_subscription_gate(p_barbershop_id); end if;
  perform private.admin_log(p_barbershop_id, 'plan', jsonb_build_object('from', v_old, 'to', p_mode));
  return jsonb_build_object('state', private.platform_billing_state(p_barbershop_id),
                            'club_unlocked', (select subscriptions_unlocked_at is not null from public.barbershops where id = p_barbershop_id));
end $$;

create or replace function public.admin_set_shop_fee(p_barbershop_id uuid, p_fee_percent numeric)
returns numeric language plpgsql security definer set search_path = '' as $$
declare v_old numeric;
begin
  perform private.require_platform_admin();
  if p_fee_percent is not null and (p_fee_percent < 0 or p_fee_percent > 100) then raise exception 'check'; end if;
  select fee_override_percent into v_old from public.barbershop_billing_accounts where barbershop_id = p_barbershop_id for update;
  if not found then raise exception 'not_found'; end if;
  update public.barbershop_billing_accounts set fee_override_percent = p_fee_percent where barbershop_id = p_barbershop_id;
  perform private.admin_log(p_barbershop_id, 'fee', jsonb_build_object('from', v_old, 'to', p_fee_percent));
  return private.fee_percent(p_barbershop_id);
end $$;

create or replace function public.admin_set_monthly_discount(p_barbershop_id uuid, p_discount_percent numeric)
returns int language plpgsql security definer set search_path = '' as $$
declare v_old numeric;
begin
  perform private.require_platform_admin();
  if p_discount_percent is null or p_discount_percent < 0 or p_discount_percent > 90 then raise exception 'DISCOUNT_RANGE'; end if;
  select monthly_discount_percent into v_old from public.barbershop_billing_accounts where barbershop_id = p_barbershop_id for update;
  if not found then raise exception 'not_found'; end if;
  update public.barbershop_billing_accounts set monthly_discount_percent = p_discount_percent where barbershop_id = p_barbershop_id;
  perform private.admin_log(p_barbershop_id, 'discount', jsonb_build_object('from', v_old, 'to', p_discount_percent));
  return private.platform_fee_cents(p_barbershop_id);
end $$;

create or replace function public.admin_set_trial_end(p_barbershop_id uuid, p_trial_ends_at timestamptz)
returns void language plpgsql security definer set search_path = '' as $$
declare v_old timestamptz;
begin
  perform private.require_platform_admin();
  select trial_ends_at into v_old from public.barbershops where id = p_barbershop_id for update;
  if not found then raise exception 'not_found'; end if;
  update public.barbershops set trial_ends_at = p_trial_ends_at where id = p_barbershop_id;
  perform private.admin_log(p_barbershop_id, 'trial', jsonb_build_object('from', v_old, 'to', p_trial_ends_at));
end $$;

create or replace function public.admin_set_shop_notes(p_barbershop_id uuid, p_notes text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform private.require_platform_admin();
  update public.barbershop_billing_accounts set admin_notes = nullif(trim(p_notes), '') where barbershop_id = p_barbershop_id;
end $$;

-- reescrita: agora registra no histórico
create or replace function public.admin_set_shop_active(p_barbershop_id uuid, p_active boolean)
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform private.require_platform_admin();
  update public.barbershops set is_active = p_active where id = p_barbershop_id;
  perform private.admin_log(p_barbershop_id, case when p_active then 'reactivated' else 'deactivated' end, '{}');
end $$;

-- Backend: assinaturas/cobranças do clube para reaplicar a taxa no Asaas
create or replace function public.club_charges_to_resplit(p_barbershop_id uuid)
returns table (asaas_subscription_id text, pending_payment_ids text[])
language sql stable security definer set search_path = '' as $$
  select cs.asaas_subscription_id,
         array(select p.asaas_payment_id from public.payments p
               where p.customer_subscription_id = cs.id and p.status in ('pending', 'overdue') and p.asaas_payment_id is not null)
  from public.customer_subscriptions cs
  where cs.barbershop_id = p_barbershop_id and cs.asaas_subscription_id is not null
    and cs.status in ('pending', 'active', 'past_due');
$$;

-- ---------- grants ----------
revoke execute on function public.admin_overview(int), public.admin_shop_detail(uuid, int),
  public.admin_set_shop_plan(uuid, public.shop_plan_mode), public.admin_set_shop_fee(uuid, numeric),
  public.admin_set_monthly_discount(uuid, numeric), public.admin_set_trial_end(uuid, timestamptz),
  public.admin_set_shop_notes(uuid, text), public.admin_set_shop_active(uuid, boolean) from public, anon;
grant execute on function public.admin_overview(int), public.admin_shop_detail(uuid, int),
  public.admin_set_shop_plan(uuid, public.shop_plan_mode), public.admin_set_shop_fee(uuid, numeric),
  public.admin_set_monthly_discount(uuid, numeric), public.admin_set_trial_end(uuid, timestamptz),
  public.admin_set_shop_notes(uuid, text), public.admin_set_shop_active(uuid, boolean) to authenticated;
revoke execute on function public.club_charges_to_resplit(uuid) from public, anon, authenticated;
grant execute on function public.club_charges_to_resplit(uuid) to service_role;

revoke execute on all functions in schema private from public, anon, authenticated;
grant execute on function private.is_platform_admin(), private.is_shop_member(uuid), private.is_shop_admin(uuid),
  private.is_shop_owner(uuid), private.can_manage_barber(uuid), private.shop_of_barber(uuid),
  private.shop_of_plan(uuid), private.is_backend()
  to anon, authenticated, service_role;
grant execute on all functions in schema private to service_role;
