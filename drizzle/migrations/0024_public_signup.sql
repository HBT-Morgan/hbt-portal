ALTER TABLE public.security_settings ADD COLUMN allow_public_signup boolean NOT NULL DEFAULT true;

INSERT INTO public.ghl_event_mappings (org_id, event, add_tags)
SELECT id, 'portal_signup', ARRAY['portal: free signup']
FROM public.organizations
WHERE slug = 'healing-broken-trust'
ON CONFLICT (org_id, event) DO NOTHING;