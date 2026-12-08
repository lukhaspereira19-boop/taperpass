-- =====================================================================
-- TaperPass · Mensalidade por barbeiro ativo (regra do Lucas, 08/12/2026)
--
--  Só agendamento e gestão (clube não liberado):
--    1 barbeiro R$ 89,90 · 2 barbeiros R$ 139,90 · 3 barbeiros R$ 199,90
--    acima de 3: R$ 199,90 + R$ 42,90 por barbeiro adicional
--  Clube liberado (a partir de 50 clientes ativos):
--    R$ 29,90 por barbeiro, com piso de R$ 89,90/mês
--    + % de split por faixa sobre as assinaturas do clube (sem mudança)
--
--  Continua valendo: 30 dias grátis, aviso com 3 dias de atraso, pausa da
--  agenda online com 7, desconto do Super Admin (até 90%) e plano Cortesia
--  (única situação sem mensalidade). Barbeiro ativo = barbers.is_active;
--  barbearia sem barbeiro ativo paga como 1 barbeiro.
-- =====================================================================

alter table public.platform_settings
  add column fee_1_barber_cents        int not null default 8990,
  add column fee_2_barbers_cents       int not null default 13990,
  add column fee_3_barbers_cents       int not null default 19990,
  add column fee_extra_barber_cents    int not null default 4290,   -- cada barbeiro acima de 3
  add column club_fee_per_barber_cents int not null default 2990,
  add column club_fee_min_cents        int not null default 8990;
comment on column public.platform_settings.platform_monthly_fee_cents is
  'Obsoleto desde 20261208000000: a mensalidade agora é por barbeiro ativo (colunas fee_*).';

-- Valor da mensalidade que foi enviado ao Asaas (para o cron saber quando atualizar)
-- (vazio = ainda não sincronizado: o cron atualiza as mensalidades já existentes para o preço novo)
alter table public.barbershop_billing_accounts add column platform_fee_synced_cents int;

-- ---------- regras ----------

create or replace function private.active_barbers_count(p_shop uuid)
returns int language sql stable security definer set search_path = '' as $$
  select count(*)::int from public.barbers where barbershop_id = p_shop and is_active;
$$;

-- Tabela pura (sem desconto), reaproveitada pelo painel para mostrar exemplos
create or replace function private.platform_fee_for_barbers(p_barbers int, p_club boolean)
returns int language sql stable security definer set search_path = '' as $$
  select case
    when p_club then greatest(s.club_fee_min_cents, greatest(p_barbers, 1) * s.club_fee_per_barber_cents)
    when greatest(p_barbers, 1) = 1 then s.fee_1_barber_cents
    when p_barbers = 2 then s.fee_2_barbers_cents
    else s.fee_3_barbers_cents + (p_barbers - 3) * s.fee_extra_barber_cents
  end
  from public.platform_settings s;
$$;

-- Mensalidade cheia da barbearia hoje (sem desconto)
create or replace function private.platform_fee_full_cents(p_shop uuid)
returns int language sql stable security definer set search_path = '' as $$
  select private.platform_fee_for_barbers(private.active_barbers_count(b.id), b.subscriptions_unlocked_at is not null)
  from public.barbershops b where b.id = p_shop;
$$;

-- Mensalidade efetiva (com desconto do Super Admin)
create or replace function private.platform_fee_cents(p_shop uuid)
returns int language sql stable security definer set search_path = '' as $$
  select round(private.platform_fee_full_cents(p_shop) * (1 - coalesce(a.monthly_discount_percent, 0) / 100))::int
  from public.barbershops b
  left join public.barbershop_billing_accounts a on a.barbershop_id = b.id
  where b.id = p_shop;
$$;

-- Barbearias que tinham o clube liberado não pagavam mensalidade: o prazo começa agora
-- (não bloqueiam na hora; aviso em 3 dias e pausa em 7 se não ativarem a mensalidade)
update public.barbershops b set trial_ends_at = greatest(b.trial_ends_at, now())
from public.barbershop_billing_accounts a
where a.barbershop_id = b.id and b.subscriptions_unlocked_at is not null and b.plan_mode <> 'cortesia'
  and (a.platform_paid_until is null or a.platform_paid_until < now());

-- Só a Cortesia fica isenta
create or replace function private.platform_billing_state(p_shop uuid)
returns text language sql stable security definer set search_path = '' as $$
  select coalesce((
    select case
      when b.plan_mode = 'cortesia' then 'exempt'
      when now() >= greatest(b.trial_ends_at, coalesce(a.platform_paid_until, b.trial_ends_at)) + make_interval(days => s.grace_days) then 'blocked'
      when now() >= greatest(b.trial_ends_at, coalesce(a.platform_paid_until, b.trial_ends_at)) + make_interval(days => s.warn_days) then 'warning'
      else 'ok' end
    from public.barbershops b
    join public.barbershop_billing_accounts a on a.barbershop_id = b.id
    cross join public.platform_settings s
    where b.id = p_shop), 'blocked');
$$;

-- Mensalidades a cancelar no Asaas: só Cortesia
create or replace function public.platform_subscriptions_to_cancel()
returns table (barbershop_id uuid, platform_subscription_id text)
language sql stable security definer set search_path = '' as $$
  select a.barbershop_id, a.platform_subscription_id
  from public.barbershop_billing_accounts a
  join public.barbershops b on b.id = a.barbershop_id
  where b.plan_mode = 'cortesia'
    and a.platform_subscription_id is not null
    and a.platform_billing_status in ('pending', 'active', 'overdue');
$$;

-- Mensalidades cujo valor mudou (barbeiros, clube liberado, desconto) e precisam ir para o Asaas
create or replace function public.platform_fees_to_sync()
returns table (barbershop_id uuid)
language sql stable security definer set search_path = '' as $$
  select a.barbershop_id
  from public.barbershop_billing_accounts a
  join public.barbershops b on b.id = a.barbershop_id
  where b.plan_mode <> 'cortesia'
    and a.platform_subscription_id is not null
    and a.platform_billing_status in ('pending', 'active', 'overdue')
    and a.platform_fee_synced_cents is distinct from private.platform_fee_cents(b.id);
$$;

create or replace function public.mark_platform_fee_synced(p_barbershop_id uuid, p_cents int)
returns void language sql security definer set search_path = '' as $$
  update public.barbershop_billing_accounts set platform_fee_synced_cents = p_cents where barbershop_id = p_barbershop_id;
$$;

-- Backend grava a assinatura da mensalidade criada no Asaas (agora com o valor enviado)
create or replace function public.store_platform_subscription(p_barbershop_id uuid, p_asaas_customer_id text, p_asaas_subscription_id text)
returns void language sql security definer set search_path = '' as $$
  update public.barbershop_billing_accounts
  set asaas_customer_id = p_asaas_customer_id, platform_subscription_id = p_asaas_subscription_id, platform_billing_status = 'pending',
      platform_fee_synced_cents = private.platform_fee_cents(p_barbershop_id)
  where barbershop_id = p_barbershop_id;
$$;

-- Saiu da Cortesia: o prazo da mensalidade começa agora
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
    trial_ends_at = case when p_mode <> 'cortesia' and v_was_exempt then greatest(trial_ends_at, now()) else trial_ends_at end
  where id = p_barbershop_id;

  if p_mode = 'auto' then perform private.refresh_subscription_gate(p_barbershop_id); end if;
  perform private.admin_log(p_barbershop_id, 'plan', jsonb_build_object('from', v_old, 'to', p_mode));
  return jsonb_build_object('state', private.platform_billing_state(p_barbershop_id),
                            'club_unlocked', (select subscriptions_unlocked_at is not null from public.barbershops where id = p_barbershop_id));
end $$;

-- Info de cobrança (painel da barbearia + backend)
create or replace function public.shop_fee_info(p_barbershop_id uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_club boolean;
begin
  if not (private.is_shop_member(p_barbershop_id) or private.is_platform_admin() or private.is_backend()) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  select subscriptions_unlocked_at is not null into v_club from public.barbershops where id = p_barbershop_id;
  return jsonb_build_object(
    'active_customers', private.active_customers_count(p_barbershop_id),
    'active_barbers', private.active_barbers_count(p_barbershop_id),
    'fee_model', case when v_club then 'clube' else 'gestao' end,
    'fee_percent', private.fee_percent(p_barbershop_id),
    'fee_is_manual', (select fee_override_percent is not null from public.barbershop_billing_accounts where barbershop_id = p_barbershop_id),
    'fee_on_single_payments', (select fee_on_single_payments from public.platform_settings),
    'platform_monthly_fee_cents', private.platform_fee_cents(p_barbershop_id),
    'platform_monthly_fee_full_cents', private.platform_fee_full_cents(p_barbershop_id),
    'pricing', (select jsonb_build_object(
                  'fee_1_barber_cents', fee_1_barber_cents, 'fee_2_barbers_cents', fee_2_barbers_cents,
                  'fee_3_barbers_cents', fee_3_barbers_cents, 'fee_extra_barber_cents', fee_extra_barber_cents,
                  'club_fee_per_barber_cents', club_fee_per_barber_cents, 'club_fee_min_cents', club_fee_min_cents,
                  'club_unlock_threshold', subscription_unlock_threshold, 'trial_days', trial_days)
                from public.platform_settings),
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

-- ---------- Super Admin: mesmas consultas, agora com barbeiros ativos ----------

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
           private.active_barbers_count(b.id) as active_barbers,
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
      'active_barbers', (select coalesce(sum(active_barbers), 0) from shops),
      'active_customers', (select coalesce(sum(active_customers), 0) from shops),
      'inactive_customers', (select coalesce(sum(inactive_customers), 0) from shops),
      'revenue_cents', (select coalesce(sum(revenue_cents), 0) from shops),
      'taperpass_cents', (select coalesce(sum(taperpass_cents), 0) from shops),
      'monthly_fees_cents', (select coalesce(sum((m->>'monthly_fee_paid_cents')::bigint), 0) from shops),
      'club_fees_cents', (select coalesce(sum((m->>'club_fee_paid_cents')::bigint), 0) from shops),
      'mrr_monthly_cents', (select coalesce(sum(monthly_fee_cents), 0) from shops
                            where platform_billing_status = 'active' and billing_state <> 'exempt' and is_active)
    ),
    'shops', coalesce((select jsonb_agg(to_jsonb(s) - 'm' order by s.revenue_cents desc, s.created_at desc) from shops s), '[]'::jsonb)
  ) into v;
  return v;
end $$;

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
                                    'active_barbers', private.active_barbers_count(b.id),
                                    'fee_model', case when b.subscriptions_unlocked_at is not null then 'clube' else 'gestao' end,
                                    'monthly_fee_cents', private.platform_fee_cents(b.id),
                                    'monthly_fee_full_cents', private.platform_fee_full_cents(b.id),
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

-- ---------- grants ----------
revoke execute on function public.platform_fees_to_sync(), public.mark_platform_fee_synced(uuid, int) from public, anon, authenticated;
grant execute on function public.platform_fees_to_sync(), public.mark_platform_fee_synced(uuid, int) to service_role;
revoke execute on function public.store_platform_subscription(uuid, text, text) from public, anon, authenticated;
grant execute on function public.store_platform_subscription(uuid, text, text) to service_role;

revoke execute on all functions in schema private from public, anon, authenticated;
grant execute on function private.is_platform_admin(), private.is_shop_member(uuid), private.is_shop_admin(uuid),
  private.is_shop_owner(uuid), private.can_manage_barber(uuid), private.shop_of_barber(uuid),
  private.shop_of_plan(uuid), private.is_backend()
  to anon, authenticated, service_role;
grant execute on all functions in schema private to service_role;
