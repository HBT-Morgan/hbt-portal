ALTER TABLE public.organizations
  ADD COLUMN portal_name text,
  ADD COLUMN background_color text NOT NULL DEFAULT '#ffffff',
  ADD COLUMN accent_color text,
  ADD COLUMN font_family text NOT NULL DEFAULT 'Manrope',
  ADD COLUMN favicon_url text;

UPDATE public.organizations
SET portal_name = COALESCE(portal_name, name),
    accent_color = COALESCE(accent_color, primary_color, '#1f3a5f');

ALTER TABLE public.organizations
  ADD CONSTRAINT organizations_background_color_hex CHECK (background_color ~ '^#[0-9A-Fa-f]{6}$') NOT VALID,
  ADD CONSTRAINT organizations_accent_color_hex CHECK (accent_color IS NULL OR accent_color ~ '^#[0-9A-Fa-f]{6}$') NOT VALID;

ALTER TABLE public.organizations VALIDATE CONSTRAINT organizations_background_color_hex;
ALTER TABLE public.organizations VALIDATE CONSTRAINT organizations_accent_color_hex;

COMMENT ON COLUMN public.organizations.primary_color IS 'DEPRECATED: replaced by accent_color';

CREATE TABLE public.organization_domains (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  hostname text NOT NULL,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'active')),
  is_primary boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT organization_domains_hostname_normalized CHECK (hostname = lower(hostname)),
  CONSTRAINT organization_domains_hostname_format CHECK (
    hostname ~ '^(?=.{1,253}$)([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$'
  )
);

GRANT SELECT ON public.organization_domains TO authenticated;
GRANT ALL ON public.organization_domains TO service_role;

CREATE UNIQUE INDEX organization_domains_hostname_unique
  ON public.organization_domains (hostname);
CREATE UNIQUE INDEX organization_domains_one_primary_per_org
  ON public.organization_domains (organization_id)
  WHERE is_primary;

CREATE OR REPLACE FUNCTION public.normalize_organization_domain()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  NEW.hostname := lower(trim(trailing '.' from trim(NEW.hostname)));
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

CREATE TRIGGER normalize_organization_domain_before_write
BEFORE INSERT OR UPDATE ON public.organization_domains
FOR EACH ROW EXECUTE FUNCTION public.normalize_organization_domain();

ALTER TABLE public.organization_domains ENABLE ROW LEVEL SECURITY;

CREATE POLICY "domain admins read own"
ON public.organization_domains
FOR SELECT TO authenticated
USING (public.is_org_admin(auth.uid(), organization_id));

CREATE POLICY "super inserts domains"
ON public.organization_domains
FOR INSERT TO authenticated
WITH CHECK (public.is_super_admin(auth.uid()));

CREATE POLICY "super updates domains"
ON public.organization_domains
FOR UPDATE TO authenticated
USING (public.is_super_admin(auth.uid()))
WITH CHECK (public.is_super_admin(auth.uid()));

CREATE POLICY "super deletes domains"
ON public.organization_domains
FOR DELETE TO authenticated
USING (public.is_super_admin(auth.uid()));

CREATE OR REPLACE FUNCTION public.resolve_portal_hostname(_hostname text)
RETURNS TABLE (
  organization_id uuid,
  slug text,
  name text,
  portal_name text,
  logo_url text,
  favicon_url text,
  background_color text,
  accent_color text,
  font_family text,
  hostname text
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT
    o.id,
    o.slug,
    o.name,
    COALESCE(o.portal_name, o.name),
    o.logo_url,
    o.favicon_url,
    o.background_color,
    COALESCE(o.accent_color, o.primary_color, '#1f3a5f'),
    o.font_family,
    d.hostname
  FROM public.organization_domains d
  JOIN public.organizations o ON o.id = d.organization_id
  WHERE d.status = 'active'
    AND d.hostname = lower(trim(trailing '.' from split_part(trim(_hostname), ':', 1)))
  LIMIT 1
$$;

REVOKE ALL ON FUNCTION public.resolve_portal_hostname(text) FROM public;
GRANT EXECUTE ON FUNCTION public.resolve_portal_hostname(text) TO anon, authenticated, service_role;