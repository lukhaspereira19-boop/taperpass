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
