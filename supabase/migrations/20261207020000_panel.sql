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
