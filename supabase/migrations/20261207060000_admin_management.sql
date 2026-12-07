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
