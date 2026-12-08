-- Projetos Supabase novos (2026) não dão mais privilégios automáticos nas tabelas do schema public.
-- Restaura o padrão (anon/authenticated/service_role) e reaplica as restrições das migrations anteriores.
grant usage on schema public to anon, authenticated, service_role;
grant all on all tables in schema public to anon, authenticated, service_role;
grant all on all sequences in schema public to anon, authenticated, service_role;
alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
alter default privileges in schema public grant all on sequences to anon, authenticated, service_role;

revoke insert, update, delete on all tables in schema public from anon;
revoke update on public.profiles from authenticated;
grant update (full_name, avatar_url, phone, cpf_cnpj) on public.profiles to authenticated;
revoke insert, update on public.barbershops from authenticated;
grant insert (slug, name, description, logo_url, cover_url, phone, address, timezone, owner_id)
  on public.barbershops to authenticated;
grant update (name, description, logo_url, cover_url, phone, address, timezone,
  slot_interval_min, booking_window_days, min_notice_min, cancellation_notice_min,
  require_deposit, deposit_type, deposit_value, allow_pay_on_site)
  on public.barbershops to authenticated;
revoke insert, update, delete on public.barbershop_billing_accounts, public.customer_subscriptions,
  public.payments, public.active_customer_snapshots,
  public.platform_settings, public.saas_pricing_tiers from authenticated;
revoke all on public.customer_asaas_links, public.asaas_webhook_events from anon, authenticated;
revoke update on public.appointments from authenticated;
grant update (starts_at, ends_at, barber_id, status, payment_status, notes) on public.appointments to authenticated;
revoke update on public.barbershop_customers from authenticated;
grant update (notes) on public.barbershop_customers to authenticated;
revoke insert, update, delete on public.platform_admin_log from authenticated;
grant select on public.platform_admin_log to authenticated;
