import { HBT_ORG_SLUG } from '@/lib/hbt';
export async function authorizeGuideFile(client: any, userId: string, id: string) {
  const { data: org } = await client.from('organizations').select('id').eq('slug', HBT_ORG_SLUG).single();
  if (!org) throw new Error('Forbidden');
  const [{ data: member }, { data: staff }] = await Promise.all([client.rpc('mend_has_access', { _uid: userId, _org: org.id }), client.rpc('is_org_admin', { _uid: userId, _org: org.id })]);
  if (!member && !staff) throw new Error('Forbidden');
  const { supabaseAdmin } = await import('@/integrations/supabase/client.server');
  const { data: source } = await supabaseAdmin.from('mend_sources').select('file_path,file_bucket,source_type,members_can_open,access_tier,product_identifiers,lesson_id').eq('org_id', org.id).eq('id', id).single();
  if (!source?.file_path || source.source_type !== 'file' || (!staff && !source.members_can_open)) throw new Error('Forbidden');
  if (!staff) {
    // Same tier rule as retrieval: a file is only linked to a member who may see its tier.
    const { data: owned } = await supabaseAdmin.rpc('mend_owned_products', { _uid: userId, _org: org.id });
    const { data: ok } = await supabaseAdmin.rpc('mend_source_allowed', { _tier: source.access_tier, _products: source.product_identifiers, _lesson: source.lesson_id as string, _scope: 'member', _owned: owned ?? [], _uid: userId });
    if (!ok) throw new Error('Forbidden');
  }
  const { data, error } = await supabaseAdmin.storage.from(source.file_bucket).createSignedUrl(source.file_path, 120);
  if (error || !data) throw new Error('File unavailable');
  return { url: data.signedUrl };
}