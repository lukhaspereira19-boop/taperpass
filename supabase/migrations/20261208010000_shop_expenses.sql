-- =====================================================================
-- TaperPass · Despesas da barbearia (para o painel mostrar o lucro líquido)
-- =====================================================================
create table public.shop_expenses (
  id            uuid primary key default gen_random_uuid(),
  barbershop_id uuid not null references public.barbershops(id) on delete cascade,
  description   text not null check (length(description) between 1 and 80),
  category      text not null default 'outros'
                  check (category in ('aluguel', 'produtos', 'salarios', 'contas', 'marketing', 'equipamentos', 'impostos', 'outros')),
  amount_cents  int  not null check (amount_cents > 0),
  recurrence    text not null default 'monthly' check (recurrence in ('monthly', 'once')),
  starts_on     date not null default current_date,   -- 'once': data da despesa; 'monthly': mês em que começa
  ends_on       date,                                 -- 'monthly': até quando (vazio = sem fim)
  created_by    uuid default auth.uid() references public.profiles(id) on delete set null,
  created_at    timestamptz not null default now(),
  check (ends_on is null or ends_on >= starts_on)
);
create index on public.shop_expenses (barbershop_id, starts_on);

alter table public.shop_expenses enable row level security;
create policy "expenses_admin_all" on public.shop_expenses for all to authenticated
  using (private.is_shop_admin(barbershop_id)) with check (private.is_shop_admin(barbershop_id));

grant select, insert, update, delete on public.shop_expenses to authenticated;
grant all on public.shop_expenses to service_role;
