-- =====================================================================
-- PayGuard AI : database schema (PostgreSQL / Supabase)
-- Run this once in the Supabase SQL editor.
-- The backend uses the service-role key and ALWAYS filters by merchant_id.
-- RLS is enabled as defence-in-depth so direct client access is limited
-- to a merchant's own rows (read-only).
-- =====================================================================

create extension if not exists "pgcrypto";

-- ---------- helpers ----------
create or replace function public.set_updated_at() returns trigger
language plpgsql as $$
begin
  new.updated_at = now();
  return new;
end $$;

-- ---------- users (merchant information) ----------
create table if not exists public.users (
  id            uuid primary key references auth.users(id) on delete cascade,
  email         text not null,
  business_name text,
  role          text not null default 'merchant' check (role in ('merchant','admin')),
  created_at    timestamptz not null default now()
);

create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into public.users (id, email, business_name)
  values (new.id, new.email, new.raw_user_meta_data->>'business_name')
  on conflict (id) do nothing;
  return new;
end $$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- ---------- transactions (PayPal payment records) ----------
create table if not exists public.transactions (
  id                uuid primary key default gen_random_uuid(),
  merchant_id       uuid not null references public.users(id) on delete cascade,
  paypal_order_id   text not null unique,
  paypal_capture_id text unique,
  amount            numeric(12,2) not null check (amount >= 0),
  currency          char(3) not null,
  status            text not null default 'CREATED'
                    check (status in ('CREATED','APPROVED','PENDING','COMPLETED','DECLINED','REFUNDED','FAILED')),
  description       text,
  payer_name        text,
  payer_email       text,
  captured_at       timestamptz,
  raw               jsonb,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now()
);
create index if not exists transactions_merchant_created_idx on public.transactions (merchant_id, created_at desc);
create index if not exists transactions_merchant_status_idx  on public.transactions (merchant_id, status);
drop trigger if exists transactions_updated_at on public.transactions;
create trigger transactions_updated_at before update on public.transactions
  for each row execute function public.set_updated_at();

-- ---------- payment_evidence (uploaded evidence metadata) ----------
create table if not exists public.payment_evidence (
  id                    uuid primary key default gen_random_uuid(),
  merchant_id           uuid not null references public.users(id) on delete cascade,
  source                text not null default 'screenshot' check (source in ('screenshot','manual')),
  storage_path          text,
  file_name             text,
  mime_type             text,
  file_size             integer,
  sha256                text,
  ocr_provider          text,
  ocr_text              text,
  ocr_confidence        numeric(5,2),
  extracted_amount      numeric(12,2),
  extracted_currency    char(3),
  extracted_reference   text,
  extracted_timestamp   timestamptz,
  claimant              text,            -- customer name / handle supplied by merchant
  order_ref             text,            -- merchant's own order id (optional)
  notes                 text,
  corrected_by_merchant boolean not null default false,
  created_at            timestamptz not null default now()
);
create index if not exists evidence_merchant_ref_idx  on public.payment_evidence (merchant_id, extracted_reference);
create index if not exists evidence_merchant_sha_idx  on public.payment_evidence (merchant_id, sha256);
create index if not exists evidence_merchant_created_idx on public.payment_evidence (merchant_id, created_at desc);

-- ---------- risk_assessments (scores, inputs, rule versions) ----------
create table if not exists public.risk_assessments (
  id            uuid primary key default gen_random_uuid(),
  merchant_id   uuid not null references public.users(id) on delete cascade,
  evidence_id   uuid not null references public.payment_evidence(id) on delete cascade,
  score         integer not null check (score between 0 and 100),
  level         text not null check (level in ('LOW','MEDIUM','HIGH')),
  factors       jsonb not null,
  inputs        jsonb not null,
  rules_version text not null,
  created_at    timestamptz not null default now()
);
create index if not exists risk_merchant_idx on public.risk_assessments (merchant_id, created_at desc);

-- ---------- investigations ----------
create table if not exists public.investigations (
  id                     uuid primary key default gen_random_uuid(),
  merchant_id            uuid not null references public.users(id) on delete cascade,
  evidence_id            uuid not null unique references public.payment_evidence(id) on delete cascade,
  status                 text not null default 'OPEN'
                         check (status in ('OPEN','UNDER_REVIEW','ON_HOLD','RESOLVED','CLOSED')),
  truth_result           text not null
                         check (truth_result in ('VERIFIED_MATCH','AMOUNT_MISMATCH','CURRENCY_MISMATCH',
                                                 'DUPLICATE_REFERENCE','NO_MATCHING_RECORD',
                                                 'INSUFFICIENT_EVIDENCE','MANUAL_REVIEW_REQUIRED')),
  truth_checks           jsonb not null default '[]'::jsonb,
  matched_transaction_id uuid references public.transactions(id) on delete set null,
  record_source          text,           -- 'database' | 'paypal_live' | null
  risk_assessment_id     uuid references public.risk_assessments(id) on delete set null,
  risk_score             integer,
  risk_level             text check (risk_level in ('LOW','MEDIUM','HIGH')),
  ai_report              jsonb,
  ai_source              text check (ai_source in ('gemini','fallback')),
  created_at             timestamptz not null default now(),
  updated_at             timestamptz not null default now()
);
create index if not exists investigations_merchant_created_idx on public.investigations (merchant_id, created_at desc);
create index if not exists investigations_merchant_status_idx  on public.investigations (merchant_id, status);
drop trigger if exists investigations_updated_at on public.investigations;
create trigger investigations_updated_at before update on public.investigations
  for each row execute function public.set_updated_at();

-- ---------- investigation_actions (agent actions and merchant approvals) ----------
create table if not exists public.investigation_actions (
  id               uuid primary key default gen_random_uuid(),
  investigation_id uuid not null references public.investigations(id) on delete cascade,
  merchant_id      uuid not null references public.users(id) on delete cascade,
  actor            text not null check (actor in ('agent','merchant','system')),
  action_type      text not null,
  payload          jsonb not null default '{}'::jsonb,
  status           text not null default 'PROPOSED'
                   check (status in ('PROPOSED','APPROVED','REJECTED','EXECUTED','RECORDED')),
  decision_note    text,
  decided_at       timestamptz,
  created_at       timestamptz not null default now()
);
create index if not exists actions_investigation_idx on public.investigation_actions (investigation_id, created_at);

-- ---------- alerts ----------
create table if not exists public.alerts (
  id               uuid primary key default gen_random_uuid(),
  merchant_id      uuid not null references public.users(id) on delete cascade,
  investigation_id uuid references public.investigations(id) on delete cascade,
  type             text not null,
  severity         text not null check (severity in ('LOW','MEDIUM','HIGH')),
  title            text not null,
  message          text,
  status           text not null default 'NEW' check (status in ('NEW','UNDER_REVIEW','RESOLVED','DISMISSED')),
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  unique (investigation_id, type)
);
create index if not exists alerts_merchant_status_idx on public.alerts (merchant_id, status, created_at desc);
drop trigger if exists alerts_updated_at on public.alerts;
create trigger alerts_updated_at before update on public.alerts
  for each row execute function public.set_updated_at();

-- ---------- webhook_events (idempotent PayPal webhook processing) ----------
create table if not exists public.webhook_events (
  id              uuid primary key default gen_random_uuid(),
  paypal_event_id text not null unique,
  event_type      text not null,
  resource_id     text,
  status          text not null default 'RECEIVED' check (status in ('RECEIVED','PROCESSED','IGNORED','FAILED')),
  attempts        integer not null default 0,
  payload         jsonb not null,
  error           text,
  received_at     timestamptz not null default now(),
  processed_at    timestamptz
);

-- ---------- audit_logs ----------
create table if not exists public.audit_logs (
  id          uuid primary key default gen_random_uuid(),
  merchant_id uuid references public.users(id) on delete set null,
  actor       text not null,
  action      text not null,
  entity_type text,
  entity_id   text,
  metadata    jsonb not null default '{}'::jsonb,
  created_at  timestamptz not null default now()
);
create index if not exists audit_merchant_created_idx on public.audit_logs (merchant_id, created_at desc);

-- ---------- Row Level Security (defence in depth) ----------
alter table public.users                 enable row level security;
alter table public.transactions          enable row level security;
alter table public.payment_evidence      enable row level security;
alter table public.risk_assessments      enable row level security;
alter table public.investigations        enable row level security;
alter table public.investigation_actions enable row level security;
alter table public.alerts                enable row level security;
alter table public.webhook_events        enable row level security;  -- no policies: service role only
alter table public.audit_logs            enable row level security;

drop policy if exists "own profile"      on public.users;
create policy "own profile"      on public.users                 for select using (id = auth.uid());
drop policy if exists "own transactions" on public.transactions;
create policy "own transactions" on public.transactions          for select using (merchant_id = auth.uid());
drop policy if exists "own evidence"     on public.payment_evidence;
create policy "own evidence"     on public.payment_evidence      for select using (merchant_id = auth.uid());
drop policy if exists "own risk"         on public.risk_assessments;
create policy "own risk"         on public.risk_assessments      for select using (merchant_id = auth.uid());
drop policy if exists "own investigations" on public.investigations;
create policy "own investigations" on public.investigations      for select using (merchant_id = auth.uid());
drop policy if exists "own actions"      on public.investigation_actions;
create policy "own actions"      on public.investigation_actions for select using (merchant_id = auth.uid());
drop policy if exists "own alerts"       on public.alerts;
create policy "own alerts"       on public.alerts                for select using (merchant_id = auth.uid());
drop policy if exists "own audit"        on public.audit_logs;
create policy "own audit"        on public.audit_logs            for select using (merchant_id = auth.uid());

-- ---------- private evidence bucket ----------
insert into storage.buckets (id, name, public)
values ('payment-evidence', 'payment-evidence', false)
on conflict (id) do nothing;
-- No storage policies are created: only the backend (service role) can read/write evidence.
