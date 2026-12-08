-- Mensalidade por barbeiro ativo (migration 20261208000000). Rodar após as migrations.
\set ON_ERROR_STOP 0
insert into auth.users (id,email) values ('00000000-0000-0000-0000-000000000001','dono@x.com'),('00000000-0000-0000-0000-0000000000aa','lpsc@admin.taperpass.app');
update profiles set username='lpsc', is_platform_admin=true where id='00000000-0000-0000-0000-0000000000aa';
set role authenticated; select set_config('request.jwt.claims','{"sub":"00000000-0000-0000-0000-000000000001","role":"authenticated"}',false) \g /dev/null
insert into barbershops (slug,name) values ('loja-um','Loja Um') returning id \gset shop_
reset role;

\echo '--- tabela pura (esperado gestão 8990,8990,13990,19990,24280,28570 · clube 8990,8990,8990,8990,11960,14950)'
select n barbeiros, private.platform_fee_for_barbers(n,false) gestao, private.platform_fee_for_barbers(n,true) clube from generate_series(0,5) n;

\echo '--- sem barbeiro ativo paga como 1 (esperado 0 | 8990)'
select private.active_barbers_count(:'shop_id') ativos, private.platform_fee_cents(:'shop_id') mensal;
insert into barbers (barbershop_id, display_name) select :'shop_id', 'B'||g from generate_series(1,4) g;
\echo '--- 4 barbeiros, só gestão (esperado 4 | 24280)'
select private.active_barbers_count(:'shop_id') ativos, private.platform_fee_cents(:'shop_id') mensal;
update barbers set is_active=false where display_name='B4';
\echo '--- barbeiro inativo não conta (esperado 3 | 19990)'
select private.active_barbers_count(:'shop_id') ativos, private.platform_fee_cents(:'shop_id') mensal;

\echo '--- clube liberado: 3 x 29,90 = 89,70 -> piso 89,90 (esperado 8990, estado não é exempt)'
update barbershops set subscriptions_unlocked_at = now() where id=:'shop_id';
select private.platform_fee_cents(:'shop_id') mensal, private.platform_billing_state(:'shop_id') estado;
update barbers set is_active=true where display_name='B4';
insert into barbers (barbershop_id, display_name) values (:'shop_id','B5');
\echo '--- clube com 5 barbeiros (esperado 14950)'
select private.platform_fee_cents(:'shop_id') mensal;

\echo '--- clube com mensalidade vencida bloqueia como qualquer plano (esperado blocked)'
update barbershops set trial_ends_at = now() - interval '10 days' where id=:'shop_id';
select private.platform_billing_state(:'shop_id') estado;

set role authenticated; select set_config('request.jwt.claims','{"sub":"00000000-0000-0000-0000-0000000000aa","role":"authenticated"}',false) \g /dev/null
\echo '--- desconto 50% no clube (esperado 7475)'
select admin_set_monthly_discount(:'shop_id', 50) mensal;
\echo '--- cortesia continua isenta (esperado exempt | t)'
select admin_set_shop_plan(:'shop_id','cortesia') \g /dev/null
select platform_billing_state(:'shop_id') estado, platform_access(:'shop_id') acesso;
\echo '--- sai da cortesia para clube: prazo recomeça agora (esperado ok)'
select admin_set_shop_plan(:'shop_id','clube')->>'state' estado;
\echo '--- painel: shop_fee_info'
select f->>'active_barbers' barbeiros, f->>'fee_model' modelo, f->>'platform_monthly_fee_cents' mensal, f->>'platform_monthly_fee_full_cents' cheia
from (select shop_fee_info(:'shop_id') f) x;
reset role;

\echo '--- sincronização com o Asaas: valor mudou -> aparece na lista; após marcar, some (esperado 1 depois 0)'
select store_platform_subscription(:'shop_id', 'cus_1', 'sub_1');
update barbers set is_active=false where display_name='B5';
select count(*) a_sincronizar from platform_fees_to_sync();
select mark_platform_fee_synced(:'shop_id', private.platform_fee_cents(:'shop_id'));
select count(*) a_sincronizar from platform_fees_to_sync();
\echo '--- cortesia sai da sincronização e entra no cancelamento (esperado 0 | 1)'
update barbershops set plan_mode='cortesia' where id=:'shop_id';
select (select count(*) from platform_fees_to_sync()) sync, (select count(*) from platform_subscriptions_to_cancel()) cancelar;
