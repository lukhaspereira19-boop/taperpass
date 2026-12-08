\set ON_ERROR_STOP 0
insert into auth.users (id,email) values ('00000000-0000-0000-0000-000000000001','dono@x.com'),('00000000-0000-0000-0000-0000000000aa','lpsc@admin.taperpass.app');
insert into auth.users (id,email) select ('00000000-0000-0000-0000-1'||lpad(g::text,11,'0'))::uuid, 'c'||g||'@x.com' from generate_series(1,80) g;
update profiles set username='lpsc', is_platform_admin=true where id='00000000-0000-0000-0000-0000000000aa';
set role authenticated; select set_config('request.jwt.claims','{"sub":"00000000-0000-0000-0000-000000000001","role":"authenticated"}',false) \g /dev/null
insert into barbershops (slug,name) values ('loja-um','Loja Um') returning id \gset shop_
insert into barbers (barbershop_id, display_name) values (:'shop_id','Zé') returning id \gset barber_
insert into services (barbershop_id,name,duration_min,price_cents) values (:'shop_id','Corte',30,4000) returning id \gset svc_
\echo '--- dono não altera plano/taxa/desconto (esperado 4 erros)'
update barbershops set plan_mode='cortesia' where id=:'shop_id';
select admin_set_shop_plan(:'shop_id','cortesia');
select admin_set_shop_fee(:'shop_id', 0);
select admin_set_monthly_discount(:'shop_id', 50);
reset role;
-- 10 clientes concluídos (R$ 40 cada) nos últimos dias
insert into appointments (barbershop_id,barber_id,service_id,customer_id,starts_at,payment_mode,status)
select :'shop_id',:'barber_id',:'svc_id',('00000000-0000-0000-0000-1'||lpad(g::text,11,'0'))::uuid, now() - (g*40||' minutes')::interval - interval '1 day','on_site','completed' from generate_series(1,10) g;
-- 5 clientes antigos (inativos: há 90 dias)
insert into appointments (barbershop_id,barber_id,service_id,customer_id,starts_at,payment_mode,status)
select :'shop_id',:'barber_id',:'svc_id',('00000000-0000-0000-0000-1'||lpad(g::text,11,'0'))::uuid, now() - (g*40||' minutes')::interval - interval '90 days','on_site','completed' from generate_series(11,15) g;
update appointments set completed_at = starts_at + interval '30 min' where status='completed';

set role authenticated; select set_config('request.jwt.claims','{"sub":"00000000-0000-0000-0000-0000000000aa","role":"authenticated"}',false) \g /dev/null
\echo '--- visão geral (30 dias)'
select jsonb_pretty(admin_overview(30)->'totals');
select s->>'slug' slug, s->>'plan_mode' plano, s->>'active_customers' ativos, s->>'inactive_customers' inativos, s->>'revenue_cents' fat, s->>'fee_percent' taxa, s->>'monthly_fee_cents' mensal from jsonb_array_elements(admin_overview(30)->'shops') s;
\echo '--- desconto 25% (1 barbeiro, R$ 89,90) => 6743'
select admin_set_monthly_discount(:'shop_id', 25) mensal_com_desconto;
\echo '--- desconto 100% recusado'
select admin_set_monthly_discount(:'shop_id', 100);
\echo '--- taxa manual 1,5%'
select admin_set_shop_fee(:'shop_id', 1.5) taxa;
select platform_fee_for(:'shop_id','subscription') taxa_nas_assinaturas, platform_fee_for(:'shop_id','appointment') taxa_avulso;
\echo '--- plano clube manual (com 10 ativos)'
select admin_set_shop_plan(:'shop_id','clube');
select subscriptions_unlocked_at is not null clube_liberado, plan_mode from barbershops where id=:'shop_id';
\echo '--- plano cortesia: sem mensalidade e sem bloqueio mesmo com teste vencido'
select admin_set_shop_plan(:'shop_id','avulso');
select subscriptions_unlocked_at is null clube_travado, platform_billing_state(:'shop_id') estado from barbershops where id=:'shop_id';
reset role; update barbershops set trial_ends_at = now() - interval '20 days' where id=:'shop_id';
select platform_billing_state(:'shop_id') avulso_vencido;
set role authenticated;
select admin_set_shop_plan(:'shop_id','cortesia');
select platform_billing_state(:'shop_id') cortesia, platform_access(:'shop_id') recebe;
\echo '--- avulso forçado: clube não destrava mesmo com 60 ativos'
select admin_set_shop_plan(:'shop_id','avulso');
select trial_ends_at > now() - interval '1 minute' prazo_reiniciado, platform_billing_state(:'shop_id') estado from barbershops where id=:'shop_id';
reset role;
insert into appointments (barbershop_id,barber_id,service_id,customer_id,starts_at,payment_mode,status)
select :'shop_id',:'barber_id',:'svc_id',('00000000-0000-0000-0000-1'||lpad(g::text,11,'0'))::uuid, now() - (g*40||' minutes')::interval - interval '2 days','on_site','completed' from generate_series(20,75) g;
select subscriptions_unlocked_at is null continua_travado from barbershops where id=:'shop_id';
set role authenticated;
\echo '--- volta para automático: destrava (60+ ativos)'
select admin_set_shop_plan(:'shop_id','auto');
select subscriptions_unlocked_at is not null destravou, private_fee from barbershops, lateral (select platform_fee_for(:'shop_id','subscription') private_fee) x where id=:'shop_id';
select admin_set_shop_fee(:'shop_id', null) volta_tabela;
select admin_set_trial_end(:'shop_id', now() + interval '60 days');
select admin_set_shop_notes(:'shop_id', 'Parceiro fundador');
select jsonb_pretty(admin_shop_detail(:'shop_id', 30) - 'log' - 'metrics_all_time');
select d->>'action' acao, d->'details' detalhes, d->>'by' por from jsonb_array_elements(admin_shop_detail(:'shop_id')->'log') d;
\echo '--- dono não lê histórico (0 linhas) nem detalhe (erro)'
select set_config('request.jwt.claims','{"sub":"00000000-0000-0000-0000-000000000001","role":"authenticated"}',false) \g /dev/null
select count(*) from platform_admin_log;
select admin_shop_detail(:'shop_id');
select (shop_fee_info(:'shop_id')->>'platform_monthly_fee_cents') mensal_visto_pelo_dono, shop_fee_info(:'shop_id')->>'monthly_discount_percent' desconto;
