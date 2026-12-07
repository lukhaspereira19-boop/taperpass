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
