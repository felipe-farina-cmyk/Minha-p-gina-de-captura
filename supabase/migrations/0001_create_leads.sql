-- Tabela `leads` — armazena cada submit do formulário da landing e os dados de
-- atribuição necessários para ligar a jornada Lead → SubmitApplication → Purchase
-- na Conversions API do Meta. Estrutura derivada do uso real em api/_lib/db.js.
--
-- Como aplicar: Supabase Dashboard → SQL Editor → cole este arquivo → Run.
-- (Ou via CLI/management API.) Idempotente: pode rodar mais de uma vez.

create table if not exists public.leads (
  id                      uuid primary key default gen_random_uuid(),
  created_at              timestamptz not null default now(),

  -- Dados do lead (advogado)
  client_name             text not null,
  email                   text,
  phone                   text not null,
  especialidade           text,            -- "area" do form
  faturamento             text,            -- faixa textual escolhida no form
  is_mql                  boolean not null default false,

  -- IDs de evento (deduplicação CAPI ↔ Pixel)
  event_id                text not null,   -- evento Lead
  mql_event_id            text,            -- evento SubmitApplication (só MQL)

  -- Atribuição / Advanced Matching (reusado no Purchase)
  fbp                     text,
  fbc                     text,
  ip                      text,
  user_agent              text,
  landing_page_url        text,
  utm_source              text,
  utm_medium              text,
  utm_campaign            text,
  utm_content             text,
  utm_term                text,

  -- CRM + fechamento
  kommo_lead_id           bigint,
  purchase_event_sent_at  timestamptz,     -- carimbo de idempotência do Purchase
  deal_status             text,
  closed_value            numeric(12,2)
);

create index if not exists leads_kommo_lead_id_idx on public.leads (kommo_lead_id);
create index if not exists leads_created_at_idx     on public.leads (created_at desc);
create index if not exists leads_event_id_idx       on public.leads (event_id);

-- Segurança: só o backend (service_role, que faz bypass de RLS) acessa a tabela.
-- Habilitar RLS sem policies públicas = anon/authenticated não leem nem escrevem.
alter table public.leads enable row level security;
