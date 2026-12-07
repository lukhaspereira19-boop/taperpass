\set ON_ERROR_STOP 0
insert into auth.users (id,email) values ('00000000-0000-0000-0000-000000000001','dono@x.com'),('00000000-0000-0000-0000-000000000002','dono2@x.com'),('00000000-0000-0000-0000-0000000000aa','lpsc@admin.taperpass.app');
insert into auth.users (id,email) select ('00000000-0000-0000-0000-1'||lpad(g::text,11,'0'))::uuid, 'c'||g||'@x.com' from generate_series(1,20) g;
update profiles set username='lpsc', is_platform_admin=true, must_set_password=true where id='00000000-0000-0000-0000-0000000000aa';
\echo '--- username inválido (esperado erro check)'
update profiles set username='LP SC!' where id='00000000-0000-0000-0000-000000000002';

set role authenticated; select set_config('request.jwt.claims','{"sub":"00000000-0000-0000-0000-000000000001","role":"authenticated"}',false) \g /dev/null
insert into barbershops (slug,name) values ('loja-um','Loja Um') returning id \gset shop_
insert into barbers (barbershop_id, display_name) values (:'shop_id','Zé') returning id \gset barber_
insert into services (barbershop_id,name,duration_min,price_cents) values (:'shop_id','Corte',30,4000) returning id \gset svc_
\echo '--- dono comum: admin_overview forbidden (esperado erro)'
select admin_overview();
\echo '--- dono comum não vira super admin nem troca username (esperado 2 erros)'
update profiles set is_platform_admin=true where id='00000000-0000-0000-0000-000000000001';
update profiles set username='hack', must_set_password=false where id='00000000-0000-0000-0000-000000000001';

reset role;
select set_config('request.jwt.claims','{"sub":"00000000-0000-0000-0000-000000000002","role":"authenticated"}',false) \g /dev/null
set role authenticated;
insert into barbershops (slug,name) values ('loja-dois','Loja Dois') returning id \gset shop2_
\echo '--- dono2 não vê agenda/serviços da loja um (esperado 0)'
select count(*) servicos_loja_um from services where barbershop_id = :'shop_id' and not exists (select 1 from barbershops where id=:'shop_id' and is_active);
select count(*) membros_loja_um from barbershop_members where barbershop_id = :'shop_id';

\echo '--- SUPER ADMIN'
select set_config('request.jwt.claims','{"sub":"00000000-0000-0000-0000-0000000000aa","role":"authenticated"}',false) \g /dev/null
select jsonb_pretty(admin_overview()->'totals');
select s->>'slug' slug, s->>'billing_state' estado, s->>'fee_percent' taxa, s->>'owner_email' dono from jsonb_array_elements(admin_overview()->'shops') s;
select count(*) membros_visiveis from barbershop_members;
select jsonb_typeof(shop_dashboard(:'shop_id')) dashboard_outra_loja;
insert into services (barbershop_id,name,duration_min,price_cents) values (:'shop2_id','Barba',20,3000) returning name as admin_criou_servico;
select admin_set_shop_active(:'shop2_id', false);
select slug, is_active from barbershops order by slug;
select admin_set_shop_active(:'shop2_id', true);
\echo '--- super admin também não altera username via API (esperado erro)'
update profiles set must_set_password=false where id='00000000-0000-0000-0000-0000000000aa';
reset role;

\echo '--- COBRANÇA: 3 dias aviso, 7 dias bloqueio (loja com < 50 ativos)'
update barbershops set trial_ends_at = now() - interval '2 days' where id = :'shop_id';
select platform_billing_state(:'shop_id') dia2;
update barbershops set trial_ends_at = now() - interval '4 days' where id = :'shop_id';
select platform_billing_state(:'shop_id') dia4, platform_access(:'shop_id') recebe;
insert into appointments (barbershop_id,barber_id,service_id,customer_id,starts_at,payment_mode,status) values (:'shop_id',:'barber_id',:'svc_id','00000000-0000-0000-0000-100000000001', now()+interval '1 day','on_site','confirmed') returning status agendou_no_aviso;
update barbershops set trial_ends_at = now() - interval '8 days' where id = :'shop_id';
select platform_billing_state(:'shop_id') dia8, platform_access(:'shop_id') recebe;
\echo '--- esperado SHOP_BILLING_INACTIVE'
insert into appointments (barbershop_id,barber_id,service_id,customer_id,starts_at,payment_mode,status) values (:'shop_id',:'barber_id',:'svc_id','00000000-0000-0000-0000-100000000002', now()+interval '3 day','on_site','confirmed');
set role service_role; select set_config('request.jwt.claims','{"role":"service_role"}',false) \g /dev/null
select store_platform_subscription(:'shop_id','cus_shop','sub_tp');
select asaas_upsert_platform_fee_payment('sub_tp','pay_t1',19990,current_date,'https://inv','UNDEFINED') is not null fee_row;
select asaas_payment_paid('pay_t1', now(), 19500, 'PIX');
select asaas_payment_paid('pay_t1', now(), 19500, 'PIX') segundo_webhook_idempotente;
reset role;
select platform_billing_state(:'shop_id') apos_pagar, platform_paid_until::date - current_date dias_pagos from barbershop_billing_accounts where barbershop_id=:'shop_id';
insert into appointments (barbershop_id,barber_id,service_id,customer_id,starts_at,payment_mode,status) values (:'shop_id',:'barber_id',:'svc_id','00000000-0000-0000-0000-100000000002', now()+interval '3 day','on_site','confirmed') returning status agendou_apos_pagar;
select set_config('request.jwt.claims','{"sub":"00000000-0000-0000-0000-0000000000aa","role":"authenticated"}',false) \g /dev/null
set role authenticated;
select (admin_overview()->'totals'->>'monthly_fees_30d_cents') receita_mensalidades;
