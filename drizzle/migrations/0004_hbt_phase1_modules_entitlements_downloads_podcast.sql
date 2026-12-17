-- Branding: optional heading font + dark surface color
ALTER TABLE public.organizations ADD COLUMN IF NOT EXISTS heading_font_family text;
ALTER TABLE public.organizations ADD COLUMN IF NOT EXISTS surface_color text;
ALTER TABLE public.organizations ADD CONSTRAINT organizations_surface_color_hex CHECK (surface_color IS NULL OR surface_color ~ '^#[0-9a-fA-F]{6}$');

-- Per-org module flags
CREATE TABLE public.org_modules (
  org_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  module text NOT NULL CHECK (module IN ('courses','downloads','podcast','sessions')),
  enabled boolean NOT NULL DEFAULT true,
  requires_entitlement boolean NOT NULL DEFAULT false,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (org_id, module)
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.org_modules TO authenticated;
GRANT ALL ON public.org_modules TO service_role;
ALTER TABLE public.org_modules ENABLE ROW LEVEL SECURITY;

INSERT INTO public.org_modules(org_id, module, enabled) SELECT id, 'courses', true FROM public.organizations ON CONFLICT DO NOTHING;

CREATE OR REPLACE FUNCTION public.create_org_default_modules() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
begin
  insert into public.org_modules(org_id, module, enabled) values (new.id, 'courses', true) on conflict do nothing;
  return new;
end $$;
CREATE TRIGGER organizations_default_modules AFTER INSERT ON public.organizations FOR EACH ROW EXECUTE FUNCTION public.create_org_default_modules();

CREATE OR REPLACE FUNCTION public.org_module_enabled(_org uuid, _module text) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  select exists (select 1 from public.org_modules where org_id = _org and module = _module and enabled)
$$;

CREATE POLICY "modules flags read" ON public.org_modules FOR SELECT TO authenticated USING (public.is_org_member(auth.uid(), org_id) OR public.is_org_admin(auth.uid(), org_id));
CREATE POLICY "modules flags super insert" ON public.org_modules FOR INSERT TO authenticated WITH CHECK (public.is_super_admin(auth.uid()));
CREATE POLICY "modules flags super update" ON public.org_modules FOR UPDATE TO authenticated USING (public.is_super_admin(auth.uid())) WITH CHECK (public.is_super_admin(auth.uid()));
CREATE POLICY "modules flags super delete" ON public.org_modules FOR DELETE TO authenticated USING (public.is_super_admin(auth.uid()));

-- Products
CREATE TABLE public.products (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  slug text NOT NULL,
  name text NOT NULL,
  description text,
  price_text text,
  purchase_url text,
  includes_podcast boolean NOT NULL DEFAULT false,
  session_credits integer NOT NULL DEFAULT 0 CHECK (session_credits >= 0),
  position integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (org_id, slug)
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.products TO authenticated;
GRANT ALL ON public.products TO service_role;
ALTER TABLE public.products ENABLE ROW LEVEL SECURITY;
CREATE POLICY "products read" ON public.products FOR SELECT TO authenticated USING (public.is_org_member(auth.uid(), org_id) OR public.is_org_admin(auth.uid(), org_id));
CREATE POLICY "products admin insert" ON public.products FOR INSERT TO authenticated WITH CHECK (public.is_org_admin(auth.uid(), org_id));
CREATE POLICY "products admin update" ON public.products FOR UPDATE TO authenticated USING (public.is_org_admin(auth.uid(), org_id)) WITH CHECK (public.is_org_admin(auth.uid(), org_id));
CREATE POLICY "products admin delete" ON public.products FOR DELETE TO authenticated USING (public.is_org_admin(auth.uid(), org_id));

-- Download collections + files
CREATE TABLE public.download_collections (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  title text NOT NULL,
  description text,
  cover_url text,
  access text NOT NULL DEFAULT 'free' CHECK (access IN ('free','entitled')),
  show_when_locked boolean NOT NULL DEFAULT true,
  published boolean NOT NULL DEFAULT true,
  position integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.download_collections TO authenticated;
GRANT ALL ON public.download_collections TO service_role;
ALTER TABLE public.download_collections ENABLE ROW LEVEL SECURITY;

CREATE TABLE public.download_files (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  collection_id uuid NOT NULL REFERENCES public.download_collections(id) ON DELETE CASCADE,
  title text NOT NULL,
  description text,
  file_path text,
  external_url text,
  file_type text,
  position integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.download_files TO authenticated;
GRANT ALL ON public.download_files TO service_role;
ALTER TABLE public.download_files ENABLE ROW LEVEL SECURITY;

-- Product links
CREATE TABLE public.product_courses (
  product_id uuid NOT NULL REFERENCES public.products(id) ON DELETE CASCADE,
  course_id uuid NOT NULL REFERENCES public.courses(id) ON DELETE CASCADE,
  org_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  PRIMARY KEY (product_id, course_id)
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.product_courses TO authenticated;
GRANT ALL ON public.product_courses TO service_role;
ALTER TABLE public.product_courses ENABLE ROW LEVEL SECURITY;

CREATE TABLE public.product_collections (
  product_id uuid NOT NULL REFERENCES public.products(id) ON DELETE CASCADE,
  collection_id uuid NOT NULL REFERENCES public.download_collections(id) ON DELETE CASCADE,
  org_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  PRIMARY KEY (product_id, collection_id)
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.product_collections TO authenticated;
GRANT ALL ON public.product_collections TO service_role;
ALTER TABLE public.product_collections ENABLE ROW LEVEL SECURITY;

-- Entitlements
CREATE TABLE public.member_entitlements (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  user_id uuid NOT NULL,
  product_id uuid NOT NULL REFERENCES public.products(id) ON DELETE CASCADE,
  status public.access_status NOT NULL DEFAULT 'active',
  source public.access_source NOT NULL DEFAULT 'manual',
  granted_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (product_id, user_id)
);
CREATE INDEX member_entitlements_user_idx ON public.member_entitlements(user_id, status);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.member_entitlements TO authenticated;
GRANT ALL ON public.member_entitlements TO service_role;
ALTER TABLE public.member_entitlements ENABLE ROW LEVEL SECURITY;
CREATE POLICY "entitlements read" ON public.member_entitlements FOR SELECT TO authenticated USING (user_id = auth.uid() OR public.is_org_admin(auth.uid(), org_id));
CREATE POLICY "entitlements admin insert" ON public.member_entitlements FOR INSERT TO authenticated WITH CHECK (public.is_org_admin(auth.uid(), org_id) AND public.is_org_member(user_id, org_id));
CREATE POLICY "entitlements admin update" ON public.member_entitlements FOR UPDATE TO authenticated USING (public.is_org_admin(auth.uid(), org_id)) WITH CHECK (public.is_org_admin(auth.uid(), org_id));
CREATE POLICY "entitlements admin delete" ON public.member_entitlements FOR DELETE TO authenticated USING (public.is_org_admin(auth.uid(), org_id));

-- Podcast
CREATE TABLE public.podcast_episodes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  key text NOT NULL,
  number integer,
  is_bonus boolean NOT NULL DEFAULT false,
  badge text,
  label text,
  title text NOT NULL,
  description text,
  artwork_url text,
  libsyn_id text,
  spotify_url text,
  apple_url text,
  iheart_url text,
  position integer NOT NULL DEFAULT 0,
  published boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (org_id, key)
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.podcast_episodes TO authenticated;
GRANT ALL ON public.podcast_episodes TO service_role;
ALTER TABLE public.podcast_episodes ENABLE ROW LEVEL SECURITY;

-- Access functions
CREATE OR REPLACE FUNCTION public.has_course_access(_uid uuid, _course uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  select exists (select 1 from public.course_enrollments
    where user_id = _uid and course_id = _course and access_status = 'active')
  or exists (select 1 from public.product_courses pc
    join public.member_entitlements e on e.product_id = pc.product_id
    where pc.course_id = _course and e.user_id = _uid and e.status = 'active')
$$;

CREATE OR REPLACE FUNCTION public.has_collection_access(_uid uuid, _collection uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  select exists (
    select 1 from public.download_collections c
    where c.id = _collection and (
      public.is_org_admin(_uid, c.org_id)
      or (c.published and public.is_org_member(_uid, c.org_id) and public.org_module_enabled(c.org_id, 'downloads')
          and (c.access = 'free' or exists (
            select 1 from public.product_collections pc
            join public.member_entitlements e on e.product_id = pc.product_id
            where pc.collection_id = c.id and e.user_id = _uid and e.status = 'active')))))
$$;

CREATE OR REPLACE FUNCTION public.has_podcast_access(_uid uuid, _org uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  select public.is_org_admin(_uid, _org) or (
    public.is_org_member(_uid, _org)
    and exists (select 1 from public.org_modules m where m.org_id = _org and m.module = 'podcast' and m.enabled and (
      not m.requires_entitlement or exists (
        select 1 from public.member_entitlements e join public.products p on p.id = e.product_id
        where e.user_id = _uid and e.status = 'active' and p.org_id = _org and p.includes_podcast))))
$$;

-- Policies for downloads/podcast/product links
CREATE POLICY "collections read" ON public.download_collections FOR SELECT TO authenticated USING (
  public.is_org_admin(auth.uid(), org_id)
  OR (published AND public.is_org_member(auth.uid(), org_id) AND public.org_module_enabled(org_id, 'downloads')
      AND (show_when_locked OR public.has_collection_access(auth.uid(), id))));
CREATE POLICY "collections admin insert" ON public.download_collections FOR INSERT TO authenticated WITH CHECK (public.is_org_admin(auth.uid(), org_id));
CREATE POLICY "collections admin update" ON public.download_collections FOR UPDATE TO authenticated USING (public.is_org_admin(auth.uid(), org_id)) WITH CHECK (public.is_org_admin(auth.uid(), org_id));
CREATE POLICY "collections admin delete" ON public.download_collections FOR DELETE TO authenticated USING (public.is_org_admin(auth.uid(), org_id));

CREATE POLICY "files read" ON public.download_files FOR SELECT TO authenticated USING (public.is_org_admin(auth.uid(), org_id) OR public.has_collection_access(auth.uid(), collection_id));
CREATE POLICY "files admin insert" ON public.download_files FOR INSERT TO authenticated WITH CHECK (public.is_org_admin(auth.uid(), org_id));
CREATE POLICY "files admin update" ON public.download_files FOR UPDATE TO authenticated USING (public.is_org_admin(auth.uid(), org_id)) WITH CHECK (public.is_org_admin(auth.uid(), org_id));
CREATE POLICY "files admin delete" ON public.download_files FOR DELETE TO authenticated USING (public.is_org_admin(auth.uid(), org_id));

CREATE POLICY "product courses read" ON public.product_courses FOR SELECT TO authenticated USING (public.is_org_member(auth.uid(), org_id) OR public.is_org_admin(auth.uid(), org_id));
CREATE POLICY "product courses admin insert" ON public.product_courses FOR INSERT TO authenticated WITH CHECK (public.is_org_admin(auth.uid(), org_id));
CREATE POLICY "product courses admin delete" ON public.product_courses FOR DELETE TO authenticated USING (public.is_org_admin(auth.uid(), org_id));
CREATE POLICY "product collections read" ON public.product_collections FOR SELECT TO authenticated USING (public.is_org_member(auth.uid(), org_id) OR public.is_org_admin(auth.uid(), org_id));
CREATE POLICY "product collections admin insert" ON public.product_collections FOR INSERT TO authenticated WITH CHECK (public.is_org_admin(auth.uid(), org_id));
CREATE POLICY "product collections admin delete" ON public.product_collections FOR DELETE TO authenticated USING (public.is_org_admin(auth.uid(), org_id));

CREATE POLICY "episodes read" ON public.podcast_episodes FOR SELECT TO authenticated USING (public.is_org_admin(auth.uid(), org_id) OR (published AND public.has_podcast_access(auth.uid(), org_id)));
CREATE POLICY "episodes admin insert" ON public.podcast_episodes FOR INSERT TO authenticated WITH CHECK (public.is_org_admin(auth.uid(), org_id));
CREATE POLICY "episodes admin update" ON public.podcast_episodes FOR UPDATE TO authenticated USING (public.is_org_admin(auth.uid(), org_id)) WITH CHECK (public.is_org_admin(auth.uid(), org_id));
CREATE POLICY "episodes admin delete" ON public.podcast_episodes FOR DELETE TO authenticated USING (public.is_org_admin(auth.uid(), org_id));

-- Cross-tenant forgery guards
CREATE OR REPLACE FUNCTION public.enforce_product_links_org() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
begin
  if not exists (select 1 from public.products where id = new.product_id and org_id = new.org_id) then
    raise exception 'product does not belong to organization';
  end if;
  if tg_table_name = 'product_courses' then
    if not exists (select 1 from public.courses where id = new.course_id and org_id = new.org_id) then
      raise exception 'course does not belong to organization';
    end if;
  elsif tg_table_name = 'product_collections' then
    if not exists (select 1 from public.download_collections where id = new.collection_id and org_id = new.org_id) then
      raise exception 'collection does not belong to organization';
    end if;
  end if;
  return new;
end $$;
CREATE TRIGGER product_courses_org BEFORE INSERT OR UPDATE ON public.product_courses FOR EACH ROW EXECUTE FUNCTION public.enforce_product_links_org();
CREATE TRIGGER product_collections_org BEFORE INSERT OR UPDATE ON public.product_collections FOR EACH ROW EXECUTE FUNCTION public.enforce_product_links_org();
CREATE TRIGGER member_entitlements_org BEFORE INSERT OR UPDATE ON public.member_entitlements FOR EACH ROW EXECUTE FUNCTION public.enforce_product_links_org();

CREATE OR REPLACE FUNCTION public.enforce_collection_org() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
begin
  if not exists (select 1 from public.download_collections where id = new.collection_id and org_id = new.org_id) then
    raise exception 'collection does not belong to organization';
  end if;
  return new;
end $$;
CREATE TRIGGER download_files_org BEFORE INSERT OR UPDATE ON public.download_files FOR EACH ROW EXECUTE FUNCTION public.enforce_collection_org();

-- Private downloads storage ({org_id}/{collection_id}/...)
CREATE POLICY "downloads read" ON storage.objects FOR SELECT TO authenticated
  USING (bucket_id = 'downloads' AND (
    public.is_org_admin(auth.uid(), ((storage.foldername(name))[1])::uuid)
    OR public.has_collection_access(auth.uid(), ((storage.foldername(name))[2])::uuid)));
CREATE POLICY "downloads admin write" ON storage.objects FOR INSERT TO authenticated
  WITH CHECK (bucket_id = 'downloads' AND public.is_org_admin(auth.uid(), ((storage.foldername(name))[1])::uuid));
CREATE POLICY "downloads admin update" ON storage.objects FOR UPDATE TO authenticated
  USING (bucket_id = 'downloads' AND public.is_org_admin(auth.uid(), ((storage.foldername(name))[1])::uuid));
CREATE POLICY "downloads admin delete" ON storage.objects FOR DELETE TO authenticated
  USING (bucket_id = 'downloads' AND public.is_org_admin(auth.uid(), ((storage.foldername(name))[1])::uuid));