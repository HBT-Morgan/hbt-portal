// Loads approved Free Tools bodies + quiz result drafts. Run: python3 scripts/free-tools-content.py && bun scripts/seed-free-tools-content.ts
// Only resource_assets.body and quiz_result_content rows are written; titles, intros and file paths stay untouched.
import {createClient} from '@supabase/supabase-js';
import {readFileSync} from 'node:fs';
const admin=createClient(process.env.SUPABASE_URL!,process.env.SUPABASE_SERVICE_ROLE_KEY!,{auth:{persistSession:false}});
const c=JSON.parse(readFileSync('/tmp/ft/content.json','utf8')) as {resources:Record<string,unknown[]>;results:{quiz_slug:string;result_key:string;title:string;body:unknown[]}[]};
const org=(await admin.from('organizations').select('id').eq('slug','healing-broken-trust').single()).data!;
for(const [slug,body] of Object.entries(c.resources)){const r=await admin.from('resource_assets').update({body,updated_at:new Date().toISOString()}).eq('org_id',org.id).eq('slug',slug);if(r.error)throw r.error;}
for(const q of c.results){const r=await admin.from('quiz_result_content').upsert({org_id:org.id,...q,is_draft:true,updated_at:new Date().toISOString()});if(r.error)throw r.error;}
console.log('Free Tools content loaded');
