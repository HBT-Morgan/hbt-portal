ALTER TABLE public.products
  ADD COLUMN IF NOT EXISTS audience text CHECK (audience IS NULL OR audience IN ('couples','individual','both')),
  ADD COLUMN IF NOT EXISTS audience_label text,
  ADD COLUMN IF NOT EXISTS included_overrides text[],
  ADD COLUMN IF NOT EXISTS compare_at_cents integer CHECK (compare_at_cents IS NULL OR compare_at_cents > 0),
  ADD COLUMN IF NOT EXISTS pay2_cents integer CHECK (pay2_cents IS NULL OR pay2_cents > 0),
  ADD COLUMN IF NOT EXISTS pay3_cents integer CHECK (pay3_cents IS NULL OR pay3_cents > 0),
  ADD COLUMN IF NOT EXISTS plan_interval_days integer NOT NULL DEFAULT 30 CHECK (plan_interval_days BETWEEN 7 AND 120),
  ADD COLUMN IF NOT EXISTS status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','live','hidden','archived')),
  ADD COLUMN IF NOT EXISTS most_chosen boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS image_url text,
  ADD COLUMN IF NOT EXISTS cta_type text NOT NULL DEFAULT 'both' CHECK (cta_type IN ('stripe','discovery','both'));

COMMENT ON COLUMN public.products.price_text IS 'DEPRECATED: price is formatted from price_cents';

-- Existing catalog: keep current copy, price and look.
UPDATE public.products SET status = 'live', audience = 'individual', audience_label = 'For the betrayed',
  included_overrides = ARRAY['Individual (Betrayed) Support Group','Betrayed 3 Hour Workshop (live, online only)','Betrayed MasterClass']
  WHERE slug = 'betrayed-program';
UPDATE public.products SET status = 'live', audience = 'couples', audience_label = 'For couples', most_chosen = true,
  included_overrides = ARRAY['Couples and Individual Support Groups','Live Couples Workshop (in person or virtual)','All MasterClasses']
  WHERE slug = 'couple-program';
UPDATE public.products SET status = 'live', audience = 'individual', audience_label = 'For the unfaithful',
  included_overrides = ARRAY['Individual (Unfaithful) Support Group','Unfaithful 3 Hour Workshop (live, online only)','Unfaithful MasterClass']
  WHERE slug = 'unfaithful-program';
UPDATE public.products SET status = 'hidden' WHERE slug = 'therapy-session';

CREATE UNIQUE INDEX IF NOT EXISTS products_one_most_chosen ON public.products (org_id) WHERE most_chosen;

-- Workshop inclusion options
ALTER TABLE public.product_events
  ADD COLUMN IF NOT EXISTS event_date_id uuid REFERENCES public.event_dates(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS attendance text NOT NULL DEFAULT 'either' CHECK (attendance IN ('either','in_person','virtual'));

-- Nested bundles
CREATE TABLE public.product_includes (
  product_id uuid NOT NULL REFERENCES public.products(id) ON DELETE CASCADE,
  included_product_id uuid NOT NULL REFERENCES public.products(id) ON DELETE CASCADE,
  org_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  PRIMARY KEY (product_id, included_product_id),
  CHECK (product_id <> included_product_id)
);
GRANT SELECT, INSERT, DELETE ON public.product_includes TO authenticated;
GRANT ALL ON public.product_includes TO service_role;
ALTER TABLE public.product_includes ENABLE ROW LEVEL SECURITY;
CREATE POLICY "product includes read" ON public.product_includes FOR SELECT TO authenticated
  USING (public.is_org_member(auth.uid(), org_id) OR public.is_org_admin(auth.uid(), org_id));
CREATE POLICY "product includes admin insert" ON public.product_includes FOR INSERT TO authenticated
  WITH CHECK (public.is_org_admin(auth.uid(), org_id));
CREATE POLICY "product includes admin delete" ON public.product_includes FOR DELETE TO authenticated
  USING (public.is_org_admin(auth.uid(), org_id));

CREATE OR REPLACE FUNCTION public.enforce_product_includes()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF (SELECT org_id FROM public.products WHERE id = NEW.product_id) IS DISTINCT FROM NEW.org_id
     OR (SELECT org_id FROM public.products WHERE id = NEW.included_product_id) IS DISTINCT FROM NEW.org_id THEN
    RAISE EXCEPTION 'Programs must belong to the same organization';
  END IF;
  IF EXISTS (
    WITH RECURSIVE down(id) AS (
      SELECT NEW.included_product_id
      UNION SELECT i.included_product_id FROM public.product_includes i JOIN down d ON i.product_id = d.id
    ) SELECT 1 FROM down WHERE id = NEW.product_id
  ) THEN
    RAISE EXCEPTION 'A program cannot include itself, directly or through another program';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER product_includes_guard BEFORE INSERT OR UPDATE ON public.product_includes
  FOR EACH ROW EXECUTE FUNCTION public.enforce_product_includes();

-- Entitlements granted because a parent program includes this one
ALTER TABLE public.member_entitlements
  ADD COLUMN IF NOT EXISTS granted_via uuid REFERENCES public.products(id) ON DELETE SET NULL;