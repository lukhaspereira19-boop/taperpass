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
