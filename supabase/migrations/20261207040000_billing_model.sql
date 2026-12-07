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
