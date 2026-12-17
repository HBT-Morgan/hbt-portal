import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { cloneElement, useId, useMemo, useState } from "react";
import { toast } from "sonner";
import { Heart } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useOrg } from "@/lib/portal";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { includedBullets, parseDollars, slugifyProgram, wouldCycle, type Attendance } from "@/lib/programs";
import { inclusionsOf, isWorkshopKind, useProgramCatalog, type Catalog } from "@/components/admin/programs-data";
import { listProgramHolders, saveProgram, setProgramAccess } from "@/lib/programs.functions";

export const Route = createFileRoute("/_authenticated/_portal/admin/programs/$programId")({
  head: () => ({ meta: [{ title: "Edit program | Admin" }, { name: "description", content: "Program details, inclusions and members." }] }),
  component: ProgramPage,
});

const STABLE = ["betrayed-program", "couple-program", "unfaithful-program", "therapy-session"];
const sel = "h-9 rounded-md border border-input bg-background px-2 text-sm";

function ProgramPage() {
  const { programId } = Route.useParams();
  const { org } = useOrg();
  const { data: cat } = useProgramCatalog(org.id);
  if (!cat) return <p className="text-muted-foreground">Loading…</p>;
  const program = programId === "new" ? undefined : cat.programs.find((p) => p.id === programId);
  if (programId !== "new" && !program) return <p className="text-muted-foreground">Program not found. <Link to="/admin/programs" className="underline">Back to Programs</Link></p>;
  return (
    <div>
      <Link to="/admin/programs" className="text-sm text-muted-foreground hover:text-foreground">&larr; Programs</Link>
      <h1 className="mt-2 text-3xl font-semibold">{program?.name ?? "New program"}</h1>
      <Editor key={programId} cat={cat} id={program?.id ?? null} />
      {program && <Holders programId={program.id} archived={program.status === "archived"} />}
    </div>
  );
}

function Editor({ cat, id }: { cat: Catalog; id: string | null }) {
  const { org } = useOrg();
  const qc = useQueryClient();
  const nav = useNavigate();
  const save = useServerFn(saveProgram);
  const holdersFn = useServerFn(listProgramHolders);
  const { data: holders } = useQuery({ queryKey: ["program-holders", id], queryFn: () => holdersFn({ data: { programId: id! } }), enabled: !!id });
  const p = cat.programs.find((x) => x.id === id);
  const [f, setF] = useState({
    name: p?.name ?? "", slug: p?.slug ?? "", audience: (p?.audience ?? "") as string, audience_label: p?.audience_label ?? "", description: p?.description ?? "",
    overrides: (p?.included_overrides ?? []).join("\n"), price: p?.price_cents ? String(p.price_cents / 100) : "", compare: p?.compare_at_cents ? String(p.compare_at_cents / 100) : "",
    pay2: p?.pay2_cents ? String(p.pay2_cents / 100) : "", pay3: p?.pay3_cents ? String(p.pay3_cents / 100) : "", interval: String(p?.plan_interval_days ?? 30),
    status: p?.status ?? "draft", most_chosen: p?.most_chosen ?? false, image_url: p?.image_url ?? "", cta_type: p?.cta_type ?? "both", purchase_url: p?.purchase_url ?? "",
    includes_podcast: p?.includes_podcast ?? false, includes_all_courses: p?.includes_all_courses ?? false, session_credits: p?.session_credits ?? 0, session_credits_therapist_id: (p?.session_credits_therapist_id ?? null) as string | null,
  });
  const [courses, setCourses] = useState(cat.pc.filter((l) => l.product_id === id).map((l) => l.course_id));
  const [cols, setCols] = useState(cat.pcol.filter((l) => l.product_id === id).map((l) => l.collection_id));
  const [evs, setEvs] = useState(cat.pev.filter((l) => l.product_id === id).map((l) => ({ event_id: l.event_id, event_date_id: l.event_date_id, attendance: l.attendance as Attendance })));
  const [nested, setNested] = useState(cat.pin.filter((l) => l.product_id === id).map((l) => l.included_product_id));
  const [typed, setTyped] = useState(cat.psi.filter((l) => l.product_id === id).map((l) => ({ session_type_id: l.session_type_id, quantity: l.quantity })));
  const [newTher, setNewTher] = useState("");
  const [apply, setApply] = useState(false);
  const [busy, setBusy] = useState(false);
  const [slugTouched, setSlugTouched] = useState(!!p);

  const prevNested = cat.pin.filter((l) => l.product_id === id).map((l) => l.included_product_id);
  const added = nested.filter((x) => !prevNested.includes(x)).length + (f.session_credits > (p?.session_credits ?? 0) ? 1 : 0) + typed.filter((x) => x.quantity > (cat.psi.find((l) => l.product_id === id && l.session_type_id === x.session_type_id)?.quantity ?? 0)).length;
  const activeHolders = (holders ?? []).filter((h) => h.status === "active").length;
  const removedLive = !!p && (cat.pc.some((l) => l.product_id === id && !courses.includes(l.course_id)) || cat.pev.some((l) => l.product_id === id && !evs.some((e) => e.event_id === l.event_id)) || cat.pcol.some((l) => l.product_id === id && !cols.includes(l.collection_id)) || (p.includes_podcast && !f.includes_podcast) || (p.includes_all_courses && !f.includes_all_courses));

  const preview = useMemo(() => {
    const pid = id ?? "__new";
    const self = { ...(p ?? {}), id: pid, includes_all_courses: f.includes_all_courses, includes_podcast: f.includes_podcast, session_credits: f.session_credits, session_credits_therapist_id: f.session_credits_therapist_id };
    const tmp = {
      ...cat,
      programs: [...cat.programs.filter((x) => x.id !== pid), self],
      pc: courses.map((course_id) => ({ product_id: pid, course_id })), pcol: cols.map((collection_id) => ({ product_id: pid, collection_id })),
      pev: evs.map((e) => ({ product_id: pid, ...e })), pin: nested.map((included_product_id) => ({ product_id: pid, included_product_id })),
      psi: typed.map((x) => ({ product_id: pid, ...x })),
    };
    return includedBullets(inclusionsOf(tmp as unknown as Catalog, pid));
  }, [cat, id, f.includes_all_courses, f.includes_podcast, f.session_credits, f.session_credits_therapist_id, courses, cols, evs, nested, typed]);

  async function upload(file: File) {
    if (!/^image\/(png|jpe?g|webp)$/.test(file.type) || file.size > 5 * 1024 * 1024) { toast.error("Use a PNG, JPG or WebP under 5 MB"); return; }
    const path = `${org.id}/programs/${crypto.randomUUID()}.${file.type.split("/")[1]!.replace("jpeg", "jpg")}`;
    const { error } = await supabase.storage.from("branding").upload(path, file, { contentType: file.type });
    if (error) { toast.error(error.message); return; }
    setF({ ...f, image_url: supabase.storage.from("branding").getPublicUrl(path).data.publicUrl });
  }

  async function submit() {
    const price = parseDollars(f.price), compare = parseDollars(f.compare), pay2 = parseDollars(f.pay2), pay3 = parseDollars(f.pay3);
    if ([price, compare, pay2, pay3].some((x) => Number.isNaN(x))) { toast.error("Prices must be positive dollar amounts"); return; }
    if (!f.name.trim()) { toast.error("Name is required"); return; }
    setBusy(true);
    try {
      const r = await save({ data: {
        id, name: f.name.trim(), slug: slugifyProgram(f.slug || f.name), audience: (f.audience || null) as never, audience_label: f.audience_label.trim() || null, description: f.description.trim() || null,
        included_overrides: f.overrides.split("\n").map((s) => s.trim()).filter(Boolean), price_cents: price, compare_at_cents: compare, pay2_cents: pay2, pay3_cents: pay3,
        plan_interval_days: Math.min(120, Math.max(7, Number(f.interval) || 30)), status: f.status as never, most_chosen: f.most_chosen, image_url: f.image_url || null,
        cta_type: f.cta_type as never, purchase_url: f.purchase_url.trim() || null, includes_podcast: f.includes_podcast, includes_all_courses: f.includes_all_courses,
        session_credits: Math.max(0, Math.floor(Number(f.session_credits) || 0)), session_credits_therapist_id: f.session_credits_therapist_id, courses: f.includes_all_courses ? [] : courses, collections: cols, events: evs, includes: nested, typed_sessions: typed, applyToExisting: apply,
      } });
      toast.success(r.applied ? `Program saved and applied to ${r.applied} member${r.applied === 1 ? "" : "s"}` : "Program saved");
      qc.invalidateQueries({ queryKey: ["admin-programs", org.id] }); qc.invalidateQueries({ queryKey: ["member-access"] }); qc.invalidateQueries({ queryKey: ["program-holders", r.id] });
      if (!id) nav({ to: "/admin/programs/$programId", params: { programId: r.id } });
    } catch (e) { toast.error(e instanceof Error ? e.message : "Could not save"); } finally { setBusy(false); }
  }

  const groups = cat.events.filter((e) => !isWorkshopKind(e.kind));
  const workshops = cat.events.filter((e) => isWorkshopKind(e.kind));
  const nestable = cat.programs.filter((x) => x.id !== id && x.slug !== "therapy-session" && (!id || !wouldCycle(id, x.id, cat.pin.filter((l) => l.product_id !== id))));
  const toggleEv = (eid: string, on: boolean) => setEvs(on ? [...evs, { event_id: eid, event_date_id: null, attendance: "either" }] : evs.filter((e) => e.event_id !== eid));
  const today = new Date().toISOString().slice(0, 10);

  return (
    <div className="mt-6 space-y-6">
      <section className="space-y-3 rounded-xl border bg-card p-5">
        <h2 className="font-semibold">Details</h2>
        <div className="grid gap-3 md:grid-cols-2">
          <Field label="Name"><Input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value, slug: slugTouched ? f.slug : slugifyProgram(e.target.value) })} /></Field>
          <Field label="Identifier (GoHighLevel and Stripe)"><Input value={f.slug} disabled={!!p && STABLE.includes(p.slug)} onChange={(e) => { setSlugTouched(true); setF({ ...f, slug: e.target.value }); }} /></Field>
          <Field label="Audience">
            <select className={sel} value={f.audience} onChange={(e) => setF({ ...f, audience: e.target.value })}><option value="">Not set</option><option value="couples">Couples</option><option value="individual">Individual</option><option value="both">Both</option></select>
          </Field>
          <Field label="Card label (optional, e.g. For the betrayed)"><Input value={f.audience_label} onChange={(e) => setF({ ...f, audience_label: e.target.value })} /></Field>
          <Field label="Status">
            <select className={sel} value={f.status} onChange={(e) => setF({ ...f, status: e.target.value })}><option value="draft">Draft (not on Home)</option><option value="live">Live</option><option value="hidden">Hidden (grantable, not on Home)</option>{f.status === "archived" && <option value="archived">Archived</option>}</select>
          </Field>
          <Field label="Call to action">
            <select className={sel} value={f.cta_type} onChange={(e) => setF({ ...f, cta_type: e.target.value })}><option value="both">Stripe checkout and discovery call</option><option value="stripe">Stripe checkout only</option><option value="discovery">Book a discovery call only</option></select>
          </Field>
        </div>
        <Field label="Short description"><Textarea rows={2} value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} /></Field>
        <label className="flex items-center gap-2 text-sm"><Checkbox checked={f.most_chosen} onCheckedChange={(v) => setF({ ...f, most_chosen: !!v })} /> "Most chosen" badge (only one program can have it; turning it on here removes it from the others)</label>
        <div className="flex flex-wrap items-center gap-3 text-sm">
          {f.image_url && <img src={f.image_url} alt="" className="h-16 w-28 rounded-md object-cover" />}
          <Label className="cursor-pointer rounded-md border px-3 py-2">{f.image_url ? "Replace card image" : "Add card image (optional)"}<input type="file" accept="image/png,image/jpeg,image/webp" className="sr-only" onChange={(e) => e.target.files?.[0] && upload(e.target.files[0])} /></Label>
          {f.image_url && <Button size="sm" variant="ghost" onClick={() => setF({ ...f, image_url: "" })}>Remove image</Button>}
        </div>
      </section>

      <section className="space-y-3 rounded-xl border bg-card p-5">
        <h2 className="font-semibold">Price</h2>
        <div className="grid gap-3 sm:grid-cols-2 md:grid-cols-3">
          <Field label="Price ($)"><Input inputMode="decimal" value={f.price} placeholder="2497" onChange={(e) => setF({ ...f, price: e.target.value })} /></Field>
          <Field label="Compare at ($, optional)"><Input inputMode="decimal" value={f.compare} onChange={(e) => setF({ ...f, compare: e.target.value })} /></Field>
          <Field label="Legacy checkout link (optional)"><Input value={f.purchase_url} placeholder="https://" onChange={(e) => setF({ ...f, purchase_url: e.target.value })} /></Field>
          <Field label="2-pay amount each ($, optional)"><Input inputMode="decimal" value={f.pay2} onChange={(e) => setF({ ...f, pay2: e.target.value })} /></Field>
          <Field label="3-pay amount each ($, optional)"><Input inputMode="decimal" value={f.pay3} onChange={(e) => setF({ ...f, pay3: e.target.value })} /></Field>
          <Field label="Days between payments"><Input type="number" min={7} max={120} value={f.interval} onChange={(e) => setF({ ...f, interval: e.target.value })} /></Field>
        </div>
      </section>

      <section className="space-y-5 rounded-xl border bg-card p-5">
        <h2 className="font-semibold">What's included</h2>
        <Pick title="MasterClasses" items={cat.courses.map((c) => ({ id: c.id, label: c.title }))} value={courses} onChange={setCourses} disabled={f.includes_all_courses}
          extra={<label className="flex items-center gap-2 text-sm font-medium"><Checkbox checked={f.includes_all_courses} onCheckedChange={(v) => setF({ ...f, includes_all_courses: !!v })} /> All MasterClasses, including future ones</label>} />
        <Pick title="Support groups" items={groups.map((g) => ({ id: g.id, label: g.title }))} value={evs.map((e) => e.event_id).filter((x) => groups.some((g) => g.id === x))} onChange={(ids) => setEvs([...evs.filter((e) => !groups.some((g) => g.id === e.event_id)), ...ids.map((eid) => evs.find((e) => e.event_id === eid) ?? { event_id: eid, event_date_id: null, attendance: "either" as Attendance })])} />
        <div>
          <p className="mb-2 text-sm font-semibold">Workshops</p>
          {workshops.map((w) => {
            const cur = evs.find((e) => e.event_id === w.id);
            return (
              <div key={w.id} className="mb-2 flex flex-wrap items-center gap-2 text-sm">
                <label className="flex min-w-[220px] items-center gap-2"><Checkbox checked={!!cur} onCheckedChange={(v) => toggleEv(w.id, !!v)} /> {w.title}</label>
                {cur && <>
                  <select aria-label="Date" className={sel} value={cur.event_date_id ?? ""} onChange={(e) => setEvs(evs.map((x) => (x.event_id === w.id ? { ...x, event_date_id: e.target.value || null } : x)))}>
                    <option value="">Any upcoming date</option>
                    {cat.dates.filter((d) => d.event_id === w.id && (d.ends_on >= today || d.id === cur.event_date_id)).map((d) => <option key={d.id} value={d.id}>{d.starts_on}</option>)}
                  </select>
                  <select aria-label="Attendance" className={sel} value={cur.attendance} onChange={(e) => setEvs(evs.map((x) => (x.event_id === w.id ? { ...x, attendance: e.target.value as Attendance } : x)))}>
                    <option value="either">In person or virtual</option><option value="in_person">In person</option><option value="virtual">Virtual</option>
                  </select>
                </>}
              </div>
            );
          })}
        </div>
        <div className="space-y-2 rounded-lg border p-3">
          <p className="text-sm font-semibold">1-on-1 sessions by therapist and type</p>
          {typed.map((x) => { const t = cat.types.find((y) => y.id === x.session_type_id); const th = cat.therapists.find((y) => y.id === t?.therapist_id); return (
            <div key={x.session_type_id} className="flex flex-wrap items-center gap-2 text-sm">
              <Input type="number" min={1} max={100} aria-label="Quantity" className="w-20" value={x.quantity} onChange={(e) => setTyped(typed.map((y) => y.session_type_id === x.session_type_id ? { ...y, quantity: Math.max(1, Math.floor(Number(e.target.value) || 1)) } : y))} />
              <span>{t ? `${t.name} with ${th?.display_name ?? "therapist"} (${t.minutes} min)` : "Unknown type"}</span>
              <Button type="button" size="sm" variant="ghost" onClick={() => setTyped(typed.filter((y) => y.session_type_id !== x.session_type_id))}>Remove</Button>
            </div>); })}
          <div className="flex flex-wrap items-center gap-2 text-sm">
            <select aria-label="Therapist" className="h-9 rounded-md border bg-background px-2 text-sm" value={newTher} onChange={(e) => setNewTher(e.target.value)}>
              <option value="">Add sessions with…</option>
              {cat.therapists.filter((t) => !t.is_mock).map((t) => <option key={t.id} value={t.id}>{t.display_name}{t.active ? "" : " (inactive)"}</option>)}
            </select>
            {newTher && <select aria-label="Session type" className="h-9 rounded-md border bg-background px-2 text-sm" value="" onChange={(e) => { if (e.target.value && !typed.some((y) => y.session_type_id === e.target.value)) setTyped([...typed, { session_type_id: e.target.value, quantity: 1 }]); setNewTher(""); }}>
              <option value="">Session type…</option>
              {cat.types.filter((t) => t.therapist_id === newTher).map((t) => <option key={t.id} value={t.id}>{t.name} ({t.minutes} min){t.active ? "" : " (inactive)"}</option>)}
            </select>}
          </div>
        </div>
        <label className="flex items-center gap-2 text-sm"><span className="font-semibold">Older-style sessions (any type)</span><Input type="number" min={0} max={100} className="w-24" value={f.session_credits} onChange={(e) => setF({ ...f, session_credits: Number(e.target.value) })} /></label>
        {f.session_credits > 0 && (
          <label className="flex items-center gap-2 text-sm"><span className="font-semibold">Sessions are with</span>
            <select aria-label="Sessions are with" className="h-9 rounded-md border bg-background px-2 text-sm" value={f.session_credits_therapist_id ?? ""} onChange={(e) => setF({ ...f, session_credits_therapist_id: e.target.value || null })}>
              <option value="">Any therapist</option>
              {(cat?.therapists ?? []).filter((t) => !t.is_mock).map((t) => <option key={t.id} value={t.id}>{t.display_name}{t.active ? "" : " (inactive)"}</option>)}
            </select>
          </label>
        )}
        <Pick title="Guides & Tools collections" items={cat.collections.map((c) => ({ id: c.id, label: c.title }))} value={cols} onChange={setCols} />
        <label className="flex items-center gap-2 text-sm"><Checkbox checked={f.includes_podcast} onCheckedChange={(v) => setF({ ...f, includes_podcast: !!v })} /> <span className="font-semibold">Podcast Library</span></label>
        <p className="flex items-center gap-2 text-sm text-muted-foreground"><Heart className="h-4 w-4" aria-hidden /> Healing Guide is always included for every member.</p>
        <Pick title="Includes everything in" items={nestable.map((x) => ({ id: x.id, label: x.name }))} value={nested} onChange={setNested} />
        <div className="rounded-lg bg-background p-3">
          <p className="text-sm font-semibold">Card bullets</p>
          <p className="mb-2 text-xs text-muted-foreground">Generated from the inclusions above. To word them yourself, write one bullet per line; leave empty to use the generated list.</p>
          <ul className="mb-2 list-disc pl-5 text-sm text-muted-foreground">{preview.map((b) => <li key={b}>{b}</li>)}</ul>
          <Textarea rows={4} value={f.overrides} placeholder="Your own bullets, one per line" onChange={(e) => setF({ ...f, overrides: e.target.value })} />
        </div>
      </section>

      {p && activeHolders > 0 && (
        <div className="space-y-2 rounded-xl border border-gold bg-card p-4 text-sm">
          <p>MasterClasses, groups, workshops, Guides &amp; Tools and the podcast update for all {activeHolders} current member{activeHolders === 1 ? "" : "s"} as soon as you save.</p>
          {added > 0 && <label className="flex items-center gap-2 font-medium"><Checkbox checked={apply} onCheckedChange={(v) => setApply(!!v)} /> Apply to existing members: also give current holders the newly added programs and extra sessionits (nothing is ever taken away)</label>}
          {removedLive && <p className="text-destructive">You removed something. Current holders will lose access to it when you save.</p>}
        </div>
      )}
      <div className="flex gap-2">
        <Button onClick={submit} disabled={busy}>{busy ? "Saving…" : "Save program"}</Button>
        <Button variant="ghost" asChild><Link to="/admin/programs">Cancel</Link></Button>
      </div>
    </div>
  );
}

function Field({ label, children }: { label: string; children: React.ReactElement<{ id?: string }> }) {
  const id = useId();
  return <div className="space-y-1"><Label htmlFor={id}>{label}</Label>{cloneElement(children, { id })}</div>;
}

function Pick({ title, items, value, onChange, disabled, extra }: { title: string; items: { id: string; label: string }[]; value: string[]; onChange: (v: string[]) => void; disabled?: boolean; extra?: React.ReactNode }) {
  const [q, setQ] = useState("");
  const shown = items.filter((i) => i.label.toLowerCase().includes(q.toLowerCase()));
  return (
    <div>
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm font-semibold">{title} {value.length > 0 && <span className="font-normal text-muted-foreground">({value.length} selected)</span>}</p>
        {items.length > 6 && <Input className="h-8 w-48" placeholder="Search" value={q} onChange={(e) => setQ(e.target.value)} aria-label={`Search ${title}`} />}
      </div>
      {extra}
      {!disabled && <div className="grid gap-1 sm:grid-cols-2">{shown.map((i) => <label key={i.id} className="flex items-center gap-2 text-sm"><Checkbox checked={value.includes(i.id)} onCheckedChange={(v) => onChange(v ? [...value, i.id] : value.filter((x) => x !== i.id))} /> {i.label}</label>)}</div>}
      {items.length === 0 && <p className="text-sm text-muted-foreground">None yet.</p>}
    </div>
  );
}

function Holders({ programId, archived }: { programId: string; archived: boolean }) {
  const qc = useQueryClient();
  const holdersFn = useServerFn(listProgramHolders), access = useServerFn(setProgramAccess);
  const { data } = useQuery({ queryKey: ["program-holders", programId], queryFn: () => holdersFn({ data: { programId } }) });
  const [email, setEmail] = useState("");
  const [busy, setBusy] = useState(false);
  async function act(body: { email?: string; userId?: string; action: "grant_access" | "remove_access" }) {
    setBusy(true);
    try {
      const r = await access({ data: { programId, ...body } });
      toast.success(body.action === "grant_access" ? `Granted${r.creditDelta ? `, ${r.creditDelta} session${r.creditDelta === 1 ? "" : "s"} added` : ""}` : "Access removed");
      setEmail(""); qc.invalidateQueries({ queryKey: ["program-holders", programId] }); qc.invalidateQueries({ queryKey: ["admin-program-holders"] });
    } catch (e) { toast.error(e instanceof Error ? e.message : "Failed"); } finally { setBusy(false); }
  }
  const sourceLabel = (s: string) => (s === "stripe" ? "Stripe" : s === "ghl" ? "GoHighLevel" : "Manual");
  return (
    <section className="mt-8 rounded-xl border bg-card p-5">
      <h2 className="font-semibold">Members who hold it</h2>
      {!archived && (
        <form className="mt-3 flex flex-wrap gap-2" onSubmit={(e) => { e.preventDefault(); if (email.trim()) act({ email: email.trim(), action: "grant_access" }); }}>
          <Input type="email" className="max-w-xs" placeholder="Client email" value={email} onChange={(e) => setEmail(e.target.value)} aria-label="Client email" />
          <Button type="submit" disabled={busy || !email.trim()}>Grant to member</Button>
        </form>
      )}
      <ul className="mt-4 divide-y text-sm">
        {(data ?? []).map((h) => (
          <li key={h.userId} className="flex flex-wrap items-center justify-between gap-2 py-2">
            <span className="min-w-0"><span className="font-medium">{h.name ?? h.email ?? "Client"}</span>{h.name && h.email && <span className="ml-2 text-muted-foreground">{h.email}</span>}</span>
            <span className="flex items-center gap-2">
              <Badge variant="secondary">{sourceLabel(h.source)}{h.viaProgram ? ", via another program" : ""}</Badge>
              {h.status !== "active" ? <span className="text-xs text-muted-foreground">removed</span> : <Button size="sm" variant="ghost" disabled={busy} onClick={() => confirm("Remove this program from the client?") && act({ userId: h.userId, action: "remove_access" })}>Remove</Button>}
            </span>
          </li>
        ))}
        {data?.length === 0 && <li className="py-2 text-muted-foreground">Nobody holds this program yet.</li>}
      </ul>
    </section>
  );
}
