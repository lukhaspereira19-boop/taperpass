# TaperPass

PWA multi-tenant de agendamento + clube de assinatura para barbearias.
Next.js 14 (App Router) · TypeScript · Tailwind + shadcn/ui · Supabase (Postgres, Auth) · Asaas (Pix, cartão, assinaturas com split).

Este diretório é o **projeto completo** (Fases 1–5 consolidadas). Não precisa juntar as pastas `fase1..fase5`.

## Hierarquia de acesso

| Nível | Quem | Onde entra | Como é definido |
|---|---|---|---|
| **Super Admin** | Dono da plataforma TaperPass | `/admin/login` (usuário + senha) | `profiles.is_platform_admin = true` (só via script/service role) |
| **Admin** | Equipe da barbearia: dono, gerente, barbeiro | `/painel` (Google) | `barbershop_members.role` (`owner` / `manager` / `barber`) |
| **Cliente** | Qualquer usuário logado | `/{slug}` (Google) | padrão |

Ninguém consegue se promover: as colunas `is_platform_admin`, `username` e `must_set_password` não podem ser alteradas pela API.

## Painel de gestão (Super Admin)

**`/admin`: visão geral.** Período de 7 dias, 30 dias, 90 dias ou 12 meses.
- Totais da plataforma:
  - clientes ativos e inativos;
  - faturamento das barbearias;
  - ganho TaperPass e % ganha sobre o faturamento;
  - mensalidades ativas por mês;
  - quantas barbearias estão em atraso e quantas estão bloqueadas.
- Tabela por barbearia com busca e filtros por plano e por estado da cobrança.

**`/admin/barbearias/[id]`: gestão de uma barbearia.**
- **Plano manual:**
  - *Automático*: segue a regra.
  - *Avulso forçado*: paga a mensalidade e o clube fica travado.
  - *Clube manual*: libera o clube agora (R$ 29,90 por barbeiro, mínimo R$ 89,90, + %).
  - *Cortesia*: sem mensalidade e sem bloqueio por atraso.
- **Taxa manual** do clube, que substitui a tabela por faixa. Vazio volta para a tabela. O split já é atualizado no Asaas.
- **Desconto na mensalidade** de 0 a 90%. O valor também é atualizado no Asaas, inclusive nas cobranças em aberto.
- **Teste grátis:** estender a data.
- **Observações internas.**
- **Desativar ou reativar** a barbearia.
- **Abrir o painel** da barbearia com poderes de dono.
- **Histórico** de todas as alterações, com data e quem fez.

**Definições das métricas:**
- **Ativo:** cliente com atendimento concluído ou pago nos últimos 60 dias. **Inativo:** já foi cliente, mas não está ativo.
- **Faturamento:** atendimentos concluídos ou pagos (exceto os cobertos pela assinatura) + mensalidades do clube recebidas.
- **Ganho TaperPass:** mensalidades por barbeiro recebidas + % sobre as mensalidades do clube.

## Rodar local

```bash
npm install
cp .env.example .env.local          # preencha (veja abaixo)
npx supabase start                  # Docker; aplica supabase/migrations/*
npm run dev
```

Com o Supabase local, as chaves aparecem no `npx supabase status`.

## Criar o Super Admin (usuário `lpsc`)

1. No Supabase (produção): **Authentication → Sign In / Providers → Email** precisa estar **ativado** (o login do admin usa e-mail interno + senha). Google continua sendo o login de donos e clientes.
2. No `.env.local`, defina `ADMIN_SETUP_TOKEN` (ex.: `openssl rand -hex 24`).
3. Rode:
   ```bash
   npm run admin:create -- lpsc "Lucas"
   ```
   Cria o usuário sem senha. Internamente o e-mail é `lpsc@admin.taperpass.app`, mas na tela você só digita `lpsc`.
4. Acesse `/admin/primeiro-acesso` e informe o usuário `lpsc`, o código `ADMIN_SETUP_TOKEN` e a nova senha (mín. 10 caracteres). Você entra direto em `/admin`.
5. Depois, o login é sempre `/admin/login` com `lpsc` + sua senha. O primeiro acesso não pode ser refeito. Para redefinir a senha, rode o script de novo.

## Variáveis (.env.local)

| Variável | Uso |
|---|---|
| `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY` | cliente Supabase |
| `SUPABASE_SERVICE_ROLE_KEY` | só servidor (webhook, cron, admin) |
| `ASAAS_API_URL`, `ASAAS_API_KEY` | conta master Asaas (sandbox por padrão) |
| `ASAAS_WEBHOOK_TOKEN` | o mesmo configurado no webhook do Asaas |
| `CRON_SECRET` | protege `/api/cron/payments` (Vercel Cron) |
| `ADMIN_SETUP_TOKEN` | código do 1º acesso do Super Admin |
| `TAPERPASS_CNPJ`, `TAPERPASS_PIX_KEY` | **fictícios por enquanto**, trocar antes de produção |

## Regras de cobrança (implementadas)

Mensalidade TaperPass **por barbeiro ativo** (barbeiro com "ativo" marcado no painel; sem nenhum, conta como 1). 30 dias grátis a partir do cadastro; depois assinatura Asaas da barbearia com a TaperPass (100% TaperPass).

- **Só agendamento e gestão** (clube ainda não liberado):

  | Barbeiros ativos | Mensalidade |
  |---|---|
  | 1 | R$ 89,90 |
  | 2 | R$ 139,90 |
  | 3 | R$ 199,90 |
  | acima de 3 | R$ 199,90 + R$ 42,90 por barbeiro adicional |

- **Clube liberado** (destrava sozinho com 50 clientes ativos, ou seja, com atendimento concluído ou pago nos últimos 60 dias, e não volta a travar): R$ 29,90 por barbeiro, com mínimo de R$ 89,90/mês, **mais** a % sobre as assinaturas do clube, via split:

  | Clientes ativos | Taxa |
  |---|---|
  | 0 a 50 | grátis |
  | 51 a 100 | 5% |
  | 101 a 150 | 3,5% |
  | acima de 150 | 2,5% |

- Serviço avulso e sinal não pagam %.
- Atraso da mensalidade: 3 dias, aviso no painel; 7 dias, a barbearia para de receber agendamentos online.
- Só o plano **Cortesia** fica sem mensalidade. O desconto do Super Admin (até 90%) vale sobre o valor calculado.
- Quando o número de barbeiros ativos muda (ou o clube é liberado), o valor novo vai para o Asaas na hora (painel) e o cron confere a cada rodada (`syncPlatformFees`), inclusive cobranças em aberto.

## Testes

```bash
npm run typecheck
npm test                                  # motor de disponibilidade
npm run build
psql "$DB_URL" -f tests/sql/super_admin_e_cobranca.sql   # base de teste (cria dados)
psql "$DB_URL" -f tests/sql/gestao_super_admin.sql
psql "$DB_URL" -f tests/sql/cobranca_por_barbeiro.sql   # mensalidade por barbeiro (base limpa)
```

## Antes de ir para produção

- Trocar CNPJ e chave Pix fictícios e usar a conta Asaas de produção (`https://api.asaas.com/v3`).
- Configurar o webhook no Asaas apontando para `/api/webhooks/asaas` com o token.
- Google OAuth: adicionar o domínio em *Redirect URLs* do Supabase.
- Com o provedor Email ligado, qualquer pessoa pode criar conta por e-mail pela API. Essa conta vira um **cliente** comum, igual ao login Google. Mantenha "Confirm email" ativado.

## Publicação (teste)

- Hospedagem: Vercel (plano Hobby), deploy automático a cada push na `main`.
- Banco: Supabase (plano Free).
- Cron da Vercel roda 1x por dia (limite do plano Hobby).
- Super Admin `lpsc` criado direto no banco (SQL editor); 1º acesso em `/admin/primeiro-acesso`.
- Login Google (donos e clientes) ainda precisa ser configurado no Supabase (Google Cloud OAuth).
