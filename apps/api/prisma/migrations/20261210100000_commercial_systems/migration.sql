CREATE TABLE billing_plans (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code varchar(40) NOT NULL UNIQUE,
  name varchar(100) NOT NULL,
  description text,
  price_minor bigint,
  currency varchar(3),
  interval varchar(16) NOT NULL DEFAULT 'MONTHLY',
  is_active boolean NOT NULL DEFAULT true,
  features jsonb NOT NULL DEFAULT '{}'::jsonb,
  limits jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz(6) NOT NULL DEFAULT now(),
  updated_at timestamptz(6) NOT NULL DEFAULT now(),
  CONSTRAINT billing_plans_price_nonnegative CHECK (price_minor IS NULL OR price_minor >= 0),
  CONSTRAINT billing_plans_currency_format CHECK (currency IS NULL OR currency ~ '^[A-Z]{3}$'),
  CONSTRAINT billing_plans_interval_check CHECK (interval IN ('MONTHLY','YEARLY','LIFETIME'))
);

CREATE TABLE workspace_subscriptions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  plan_id uuid NOT NULL REFERENCES billing_plans(id) ON DELETE RESTRICT,
  status varchar(24) NOT NULL DEFAULT 'INCOMPLETE',
  provider varchar(40),
  provider_customer_id varchar(180),
  provider_subscription_id varchar(180),
  current_period_start timestamptz(6),
  current_period_end timestamptz(6),
  cancel_at_period_end boolean NOT NULL DEFAULT false,
  trial_ends_at timestamptz(6),
  canceled_at timestamptz(6),
  is_current boolean NOT NULL DEFAULT true,
  created_at timestamptz(6) NOT NULL DEFAULT now(),
  updated_at timestamptz(6) NOT NULL DEFAULT now(),
  CONSTRAINT workspace_subscriptions_status_check CHECK (status IN ('TRIALING','ACTIVE','PAST_DUE','CANCELED','INCOMPLETE','EXPIRED'))
);
CREATE UNIQUE INDEX workspace_subscriptions_one_current ON workspace_subscriptions(workspace_id) WHERE is_current = true;
CREATE UNIQUE INDEX workspace_subscriptions_provider_ref ON workspace_subscriptions(provider, provider_subscription_id) WHERE provider_subscription_id IS NOT NULL;
CREATE INDEX workspace_subscriptions_workspace_history ON workspace_subscriptions(workspace_id, created_at DESC);

CREATE TABLE billing_invoices (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  subscription_id uuid REFERENCES workspace_subscriptions(id) ON DELETE SET NULL,
  provider varchar(40),
  external_invoice_id varchar(180),
  amount_due_minor bigint NOT NULL CHECK (amount_due_minor >= 0),
  amount_paid_minor bigint NOT NULL DEFAULT 0 CHECK (amount_paid_minor >= 0),
  currency varchar(3) NOT NULL,
  status varchar(24) NOT NULL DEFAULT 'OPEN',
  due_at timestamptz(6),
  paid_at timestamptz(6),
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz(6) NOT NULL DEFAULT now(),
  CONSTRAINT billing_invoices_status_check CHECK (status IN ('DRAFT','OPEN','PAID','VOID','UNCOLLECTIBLE'))
);
CREATE INDEX billing_invoices_workspace_created ON billing_invoices(workspace_id, created_at DESC);

CREATE TABLE usage_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  metric varchar(80) NOT NULL,
  quantity bigint NOT NULL CHECK (quantity > 0),
  period_start timestamptz(6) NOT NULL,
  period_end timestamptz(6) NOT NULL,
  idempotency_key varchar(180) NOT NULL UNIQUE,
  source varchar(80) NOT NULL,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz(6) NOT NULL DEFAULT now(),
  CONSTRAINT usage_events_period_check CHECK (period_end > period_start)
);
CREATE INDEX usage_events_workspace_metric_period ON usage_events(workspace_id, metric, period_start, period_end);

CREATE TABLE payment_webhook_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  provider varchar(40) NOT NULL,
  external_event_id varchar(180) NOT NULL,
  event_type varchar(120) NOT NULL,
  payload jsonb NOT NULL,
  signature_verified boolean NOT NULL DEFAULT false,
  processed_at timestamptz(6),
  processing_error text,
  created_at timestamptz(6) NOT NULL DEFAULT now(),
  UNIQUE(provider, external_event_id)
);

CREATE TABLE onboarding_states (
  workspace_id uuid PRIMARY KEY REFERENCES workspaces(id) ON DELETE CASCADE,
  completed_steps jsonb NOT NULL DEFAULT '[]'::jsonb,
  completed_at timestamptz(6),
  created_at timestamptz(6) NOT NULL DEFAULT now(),
  updated_at timestamptz(6) NOT NULL DEFAULT now()
);

CREATE TABLE workspace_notifications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  user_id uuid REFERENCES users(id) ON DELETE CASCADE,
  notification_type varchar(80) NOT NULL,
  channel varchar(24) NOT NULL DEFAULT 'IN_APP',
  status varchar(24) NOT NULL DEFAULT 'PENDING',
  subject varchar(180),
  body text NOT NULL,
  idempotency_key varchar(180) NOT NULL UNIQUE,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  sent_at timestamptz(6),
  read_at timestamptz(6),
  created_at timestamptz(6) NOT NULL DEFAULT now(),
  CONSTRAINT workspace_notifications_channel_check CHECK (channel IN ('IN_APP','EMAIL')),
  CONSTRAINT workspace_notifications_status_check CHECK (status IN ('PENDING','SENT','FAILED','READ'))
);
CREATE INDEX workspace_notifications_inbox ON workspace_notifications(workspace_id, user_id, created_at DESC);


-- Retry-safe email outbox metadata. Existing in-app notifications remain unaffected.
ALTER TABLE workspace_notifications
  ADD COLUMN IF NOT EXISTS attempt_count integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS next_attempt_at timestamptz(6) NOT NULL DEFAULT now(),
  ADD COLUMN IF NOT EXISTS last_error text;
CREATE INDEX IF NOT EXISTS workspace_notifications_email_outbox
  ON workspace_notifications(next_attempt_at, created_at)
  WHERE channel='EMAIL' AND status IN ('PENDING','FAILED');
