DROP POLICY IF EXISTS "orgs public read" ON public.organizations;
CREATE POLICY "orgs signed-in read" ON public.organizations FOR SELECT TO authenticated USING (true);
REVOKE SELECT ON public.organizations FROM anon;