ALTER TYPE public.access_source ADD VALUE IF NOT EXISTS 'stripe';
COMMENT ON COLUMN public.session_pricing.checkout_url_single IS 'DEPRECATED: session credits are bought through in-portal Stripe checkout';
COMMENT ON COLUMN public.session_pricing.checkout_url_pack IS 'DEPRECATED: session credits are bought through in-portal Stripe checkout';