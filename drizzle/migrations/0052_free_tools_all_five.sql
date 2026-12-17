ALTER TABLE public.free_tools_settings ALTER COLUMN allowed_origins SET DEFAULT ARRAY['https://healingbrokentrust.com','https://www.healingbrokentrust.com','https://help.healingbrokentrust.com','https://heal.healingbrokentrust.com'];

CREATE OR REPLACE FUNCTION public.grant_all_free_resources(_org uuid, _user uuid, _source text) RETURNS void
LANGUAGE sql SECURITY DEFINER SET search_path=public AS $$
  INSERT INTO public.resource_access(org_id,user_id,resource_slug,source)
  SELECT _org,_user,s,_source FROM unnest(ARRAY['apology-template','affair-partner-letter','21-things','talking-to-children','first-steps']) s
  WHERE EXISTS(SELECT 1 FROM public.profiles WHERE id=_user)
  ON CONFLICT (user_id,resource_slug) DO NOTHING
$$;
REVOKE ALL ON FUNCTION public.grant_all_free_resources(uuid,uuid,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.grant_all_free_resources(uuid,uuid,text) TO service_role;

CREATE OR REPLACE FUNCTION public.org_member_free_resources() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
BEGIN
  IF EXISTS(SELECT 1 FROM public.organizations WHERE id=NEW.org_id AND slug='healing-broken-trust') THEN
    PERFORM public.grant_all_free_resources(NEW.org_id, NEW.user_id, 'membership');
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS org_member_free_resources ON public.org_members;
CREATE TRIGGER org_member_free_resources AFTER INSERT ON public.org_members FOR EACH ROW EXECUTE FUNCTION public.org_member_free_resources();

-- Backfill: existing claim holders and every HBT member get all five.
INSERT INTO public.resource_access(org_id,user_id,resource_slug,source)
SELECT u.org_id,u.user_id,s,'backfill' FROM (
  SELECT DISTINCT org_id,user_id FROM public.resource_access
  UNION SELECT m.org_id,m.user_id FROM public.org_members m JOIN public.organizations o ON o.id=m.org_id AND o.slug='healing-broken-trust' JOIN public.profiles p ON p.id=m.user_id
) u CROSS JOIN unnest(ARRAY['apology-template','affair-partner-letter','21-things','talking-to-children','first-steps']) s
ON CONFLICT (user_id,resource_slug) DO NOTHING;
COMMENT ON TABLE public.resource_access IS 'Attribution: source free-tools = the slug actually opted in for; bundle/membership/backfill rows are the free all-five grant. Never an access gate; all HBT members may use all five.';