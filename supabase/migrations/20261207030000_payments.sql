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
