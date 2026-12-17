ALTER TABLE public.products ADD COLUMN IF NOT EXISTS price_cents integer CHECK (price_cents IS NULL OR price_cents > 0);
UPDATE public.products SET price_cents = CASE slug WHEN 'betrayed-program' THEN 249700 WHEN 'couple-program' THEN 499700 WHEN 'unfaithful-program' THEN 249700 END
  WHERE slug IN ('betrayed-program','couple-program','unfaithful-program') AND price_cents IS NULL;

ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS stripe_customer_id text UNIQUE;

ALTER TABLE public.program_events
  ADD COLUMN IF NOT EXISTS price_full_cents integer CHECK (price_full_cents IS NULL OR price_full_cents > 0),
  ADD COLUMN IF NOT EXISTS installment_2_cents integer CHECK (installment_2_cents IS NULL OR installment_2_cents > 0),
  ADD COLUMN IF NOT EXISTS installment_3_cents integer CHECK (installment_3_cents IS NULL OR installment_3_cents > 0),
  ADD COLUMN IF NOT EXISTS installment_interval_days integer NOT NULL DEFAULT 30 CHECK (installment_interval_days BETWEEN 1 AND 365),
  ADD COLUMN IF NOT EXISTS capacity_per_weekend integer CHECK (capacity_per_weekend IS NULL OR capacity_per_weekend > 0);

CREATE TABLE public.purchases (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  member_id uuid NOT NULL,
  kind text NOT NULL CHECK (kind IN ('session_credits','program','workshop')),
  product_identifier text NOT NULL,
  description text NOT NULL,
  quantity integer NOT NULL DEFAULT 1 CHECK (quantity > 0),
  unit_amount integer NOT NULL CHECK (unit_amount >= 0),
  amount_total integer NOT NULL CHECK (amount_total >= 0),
  amount_refunded integer NOT NULL DEFAULT 0 CHECK (amount_refunded >= 0),
  currency text NOT NULL DEFAULT 'usd',
  stripe_checkout_session_id text UNIQUE,
  stripe_payment_intent_id text,
  stripe_customer_id text,
  stripe_subscription_id text,
  installments_total integer,
  installments_paid integer NOT NULL DEFAULT 0,
  receipt_url text,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','paid','partially_refunded','refunded','failed')),
  needs_review text,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  is_test boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  paid_at timestamptz,
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX purchases_member_idx ON public.purchases(member_id, created_at DESC);
CREATE INDEX purchases_pi_idx ON public.purchases(stripe_payment_intent_id);
CREATE INDEX purchases_sub_idx ON public.purchases(stripe_subscription_id);
GRANT SELECT ON public.purchases TO authenticated;
GRANT ALL ON public.purchases TO service_role;
ALTER TABLE public.purchases ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Members read own purchases" ON public.purchases FOR SELECT TO authenticated USING (member_id = auth.uid());
CREATE POLICY "Admins read purchases" ON public.purchases FOR SELECT TO authenticated USING (public.is_org_admin(auth.uid(), org_id));

CREATE TABLE public.stripe_events (
  id text PRIMARY KEY,
  type text NOT NULL,
  livemode boolean NOT NULL DEFAULT false,
  payload jsonb NOT NULL,
  status text NOT NULL DEFAULT 'received' CHECK (status IN ('received','processed','ignored','failed')),
  error text,
  attempts integer NOT NULL DEFAULT 0,
  purchase_id uuid REFERENCES public.purchases(id) ON DELETE SET NULL,
  received_at timestamptz NOT NULL DEFAULT now(),
  processed_at timestamptz
);
CREATE INDEX stripe_events_received_idx ON public.stripe_events(received_at DESC);
GRANT SELECT ON public.stripe_events TO authenticated;
GRANT ALL ON public.stripe_events TO service_role;
ALTER TABLE public.stripe_events ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Admins read stripe events" ON public.stripe_events FOR SELECT TO authenticated
  USING (public.is_org_admin(auth.uid(), (SELECT o.id FROM public.organizations o WHERE o.slug = 'healing-broken-trust')));

ALTER TABLE public.session_credit_lots ADD COLUMN IF NOT EXISTS purchase_id uuid REFERENCES public.purchases(id) ON DELETE SET NULL;
ALTER TABLE public.event_registrations ADD COLUMN IF NOT EXISTS purchase_id uuid REFERENCES public.purchases(id) ON DELETE SET NULL;

-- Payment-free columns of program_events stay readable as before; ensure new price columns are readable too.
GRANT SELECT (price_full_cents, installment_2_cents, installment_3_cents, installment_interval_days, capacity_per_weekend) ON public.program_events TO authenticated;