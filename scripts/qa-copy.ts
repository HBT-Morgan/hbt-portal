/** Copy QA: no em dash in src string literals/emails, nor in DB-seeded copy; founding year is 2011. Read-only. Run: bun scripts/qa-copy.ts */
import { createClient } from "@supabase/supabase-js";
import { readdirSync, readFileSync, statSync } from "fs";
import { join } from "path";

const results: [string, boolean, string?][] = []; const check = (n: string, ok: boolean, info?: string) => results.push([n, ok, info]);
const walk = (d: string): string[] => readdirSync(d).flatMap((f) => { const p = join(d, f); return statSync(p).isDirectory() ? walk(p) : [p]; });
const files = walk("src").filter((f) => /\.(tsx?|css|html)$/.test(f) && !f.includes("integrations/supabase") && !f.endsWith("routeTree.gen.ts"));
const dashHits = files.flatMap((f) => readFileSync(f, "utf8").split("\n").map((l, i) => [f, i + 1, l] as const).filter(([, , l]) => l.includes("\u2014")).map(([f, n]) => `${f}:${n}`));
check("no em dash anywhere in src (UI, emails, Guide prompts, widget)", dashHits.length === 0, dashHits.slice(0, 10).join(", "));
const spaced = files.flatMap((f) => readFileSync(f, "utf8").split("\n").map((l, i) => [f, i + 1, l] as const).filter(([, , l]) => /["'`>][^"'`<]*[a-z,] \u2013 [a-z][^"'`<]*["'`<]/i.test(l) && !/\{[^}]*\} \u2013 \{/.test(l)).map(([f, n]) => `${f}:${n}`));
check("no spaced en dash used as a sentence break in src copy", spaced.length === 0, spaced.join(", "));
const y2008 = files.filter((f) => readFileSync(f, "utf8").includes("2008"));
check("no 2008 founding year in src", y2008.length === 0, y2008.join(", "));
check("footer says since 2011", readFileSync("src/components/portal/SiteFooter.tsx", "utf8").includes("since 2011"));
const seed = readFileSync("scripts/hbt-episodes.json", "utf8");
check("podcast seed file has no em dash", !seed.includes("\u2014"));

const URL_ = process.env.SUPABASE_URL, SR = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (URL_ && SR) {
  const admin = createClient(URL_, SR, { auth: { persistSession: false } });
  const tables: [string, string][] = [["podcast_episodes", "title, description"], ["resource_assets", "slug, title, intro, body"], ["mend_settings", "*"], ["program_events", "title, description, schedule_text, format, location"], ["products", "name, description, price_text"], ["courses", "title, description"], ["workshop_venue", "name, note, amenities"], ["support_contact", "*"]];
  for (const [t, cols] of tables) {
    const { data, error } = await admin.from(t).select(cols);
    if (error) { check(`DB ${t} readable`, false, error.message); continue; }
    const bad = (data ?? []).filter((r) => JSON.stringify(r).includes("\u2014"));
    check(`DB-seeded ${t} copy has no em dash`, bad.length === 0, `${bad.length} row(s)`);
    check(`DB-seeded ${t} copy has no 2008`, !(data ?? []).some((r) => JSON.stringify(r).includes("since 2008")));
  }
  const { data: dates } = await admin.from("event_dates").select("starts_on, days");
  check("workshop dates through Nov 2026 are 3 days", (dates ?? []).filter((d) => d.starts_on < "2026-12-01").every((d) => d.days === 3));
  check("workshop dates from December 2026 are 2 days", (dates ?? []).filter((d) => d.starts_on >= "2026-12-01").every((d) => d.days === 2));
} else check("database env present", false, "SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY missing");

let fail = 0; for (const [n, ok, info] of results) { console.log(`${ok ? "PASS" : "FAIL"}  ${n}${!ok && info ? `: ${info}` : ""}`); if (!ok) fail++; }
console.log(`${results.length - fail}/${results.length} passed`); process.exit(fail ? 1 : 0);
