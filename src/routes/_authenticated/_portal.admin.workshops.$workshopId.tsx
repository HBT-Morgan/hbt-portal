import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { cloneElement, useId, useState } from "react";
import { toast } from "sonner";
import { ArrowLeft, Download, Plus } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import type { Tables } from "@/integrations/supabase/types";
import { useOrg } from "@/lib/portal";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { RichTextEditor } from "@/components/portal/RichTextEditor";
import { VenueSettings } from "@/components/portal/admin/AdminSettings";
import { formatWorkshopDate } from "@/components/portal/WorkshopCallout";
import { sanitizeLessonHtml } from "@/lib/lesson-content";
import { AUDIENCES, adminDateStatus, csvCell, endDate, FEATURED_WORKSHOP_SLUG, paidVia, registrationCloseLabel, registrationRuleNote, slugify, type AdminDateStatus, type Attendance } from "@/lib/workshops";
import { addWorkshopAttendee, cancelWorkshopDate, moveWorkshopAttendee, saveWorkshop } from "@/lib/workshops.functions";
import { WorkshopWebsiteEmbed } from "@/components/admin/WorkshopWebsiteEmbed";

export const Route = createFileRoute("/_authenticated/_portal/admin/workshops/$workshopId")({
  head: () => ({ meta: [{ title: "Edit workshop | Healing Broken Trust Admin" }, { name: "description", content: "Manage HBT workshop details, dates, registrations and website embeds." }, { property: "og:title", content: "Edit workshop | Healing Broken Trust Admin" }, { property: "og:description", content: "Manage HBT workshop details, dates, registrations and website embeds." }, { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary" }] }),
  component: WorkshopPage,
});

const TIMEZONES = ["America/Chicago", "America/New_York", "America/Denver", "America/Los_Angeles"];
const sel = "h-10 rounded-md border bg-background px-3 text-sm";
const toD = (c: number | null | undefined) => (c ? String(c / 100) : "");
const cents = (x: string) => (x.trim() ? Math.round(Number(x.replace(/[$,]/g, "")) * 100) : null);
const num = (x: string) => (x.trim() ? Math.trunc(Number(x)) : null);
const STATUS_VARIANT: Record<AdminDateStatus["key"], "default" | "secondary" | "outline" | "destructive"> = { open: "default", closed: "secondary", started: "secondary", past: "outline", cancelled: "destructive", opens_soon: "outline" };

function Field({ label, children, className = "", hint }: { label: string; children: React.ReactElement<{ id?: string }>; className?: string; hint?: string }) {
  const id = useId();
  return <div className={`space-y-1 ${className}`}><Label htmlFor={id}>{label}</Label>{cloneElement(children, { id })}{hint && <p className="text-xs text-muted-foreground">{hint}</p>}</div>;
}

function WorkshopPage() {
  const { workshopId } = Route.useParams();
  const { org } = useOrg();
  const isNew = workshopId === "new";
  const { data, refetch } = useQuery({
    queryKey: ["admin-workshop", workshopId],
    enabled: !isNew,
    queryFn: async () => {
      const [ev, url, dates, regs, links] = await Promise.all([
        supabase.from("program_events").select("id, org_id, title, kind, format, description, schedule_text, next_starts_at, location, position, published, created_at, prework_checklist, price_full_cents, installment_2_cents, installment_3_cents, installment_interval_days, capacity_per_weekend, slug, audience, formats, description_html, venue_name, venue_address, venue_map_url, venue_hotel_url, default_days, default_start_time, default_end_time, default_timezone, capacity_in_person, capacity_virtual, program_only, cover_image_url").eq("id", workshopId).single(),
        supabase.rpc("event_join_urls"),
        supabase.from("event_dates").select("*").eq("event_id", workshopId).order("starts_on"),
        supabase.from("event_registrations").select("*").eq("event_id", workshopId).order("requested_at"),
        supabase.from("product_events").select("product_id").eq("event_id", workshopId),
      ]);
      if (ev.error) throw ev.error;
      const ids = [...new Set((regs.data ?? []).map((r) => r.user_id))];
      const pids = (links.data ?? []).map((l) => l.product_id);
      const [profiles, ents] = await Promise.all([
        ids.length ? supabase.from("profiles").select("id, first_name, last_name, email").in("id", ids) : Promise.resolve({ data: [] as { id: string; first_name: string | null; last_name: string | null; email: string | null }[] }),
        ids.length && pids.length ? supabase.from("member_entitlements").select("user_id").in("user_id", ids).in("product_id", pids).eq("status", "active") : Promise.resolve({ data: [] as { user_id: string }[] }),
      ]);
      return { ev: { ...ev.data, join_url: (url.data ?? []).find((u) => u.event_id === workshopId)?.join_url ?? null }, dates: dates.data ?? [], regs: regs.data ?? [], profiles: profiles.data ?? [], viaProgram: new Set((ents.data ?? []).map((e) => e.user_id)) };
    },
  });
  if (!isNew && !data) return <p className="text-muted-foreground">Loading…</p>;
  return (
    <div className="space-y-6">
      <Link to="/admin/workshops" className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"><ArrowLeft className="h-4 w-4" /> Workshops</Link>
      <h1 className="text-3xl font-semibold">{isNew ? "Create workshop" : data!.ev.title}</h1>
      <Details key={workshopId} ev={data?.ev ?? null} orgId={org.id} onSaved={() => void refetch()} />
      {!isNew && data && <Dates orgId={org.id} ev={data.ev} dates={data.dates} regs={data.regs} profiles={data.profiles} viaProgram={data.viaProgram} onChange={() => void refetch()} />}
      {!isNew && data?.ev.slug && <WorkshopWebsiteEmbed slug={data.ev.slug} />}
      {!isNew && data?.ev.slug === FEATURED_WORKSHOP_SLUG && <VenueSettings />}
    </div>
  );
}

type Ev = Omit<Tables<"program_events">, "join_url"> & { join_url: string | null };
function Details({ ev, orgId, onSaved }: { ev: Ev | null; orgId: string; onSaved: () => void }) {
  const nav = useNavigate();
  const qc = useQueryClient();
  const save = useServerFn(saveWorkshop);
  const [busy, setBusy] = useState(false);
  const [f, setF] = useState(() => ({
    title: ev?.title ?? "", slug: ev?.slug ?? "", slugTouched: !!ev?.slug, audience: ev?.audience ?? "", description_html: ev?.description_html ?? (ev?.description ? `<p>${ev.description}</p>` : ""),
    formats: ev?.formats ?? "both", format: ev?.format ?? "", venue_name: ev?.venue_name ?? "", venue_address: ev?.venue_address ?? "", venue_map_url: ev?.venue_map_url ?? "", venue_hotel_url: ev?.venue_hotel_url ?? "",
    default_days: String(ev?.default_days ?? 2), default_start_time: (ev?.default_start_time ?? "09:00").slice(0, 5), default_end_time: (ev?.default_end_time ?? "18:00").slice(0, 5), default_timezone: ev?.default_timezone ?? "America/Chicago",
    capacity_in_person: ev?.capacity_in_person ? String(ev.capacity_in_person) : "", capacity_virtual: ev?.capacity_virtual ? String(ev.capacity_virtual) : "",
    program_only: ev?.program_only ?? false, full: toD(ev?.price_full_cents), p2: toD(ev?.installment_2_cents), p3: toD(ev?.installment_3_cents), interval: String(ev?.installment_interval_days ?? 30),
    checklist: (ev?.prework_checklist ?? []).join("\n"), join_url: ev?.join_url ?? "", cover_image_url: ev?.cover_image_url ?? "", published: ev?.published ?? false,
  }));
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => setF({ ...f, [k]: e.target.value });
  async function upload(file: File) {
    if (file.size > 8 * 1024 * 1024) { toast.error("Images up to 8 MB"); return; }
    const path = `${orgId}/workshops/${crypto.randomUUID()}.${file.name.split(".").pop()?.toLowerCase() ?? "jpg"}`;
    const { error } = await supabase.storage.from("branding").upload(path, file, { contentType: file.type });
    if (error) { toast.error(error.message); return; }
    setF({ ...f, cover_image_url: supabase.storage.from("branding").getPublicUrl(path).data.publicUrl });
  }
  async function submit() {
    const prices = [cents(f.full), cents(f.p2), cents(f.p3)];
    if (prices.some((c) => c !== null && !(c > 0))) { toast.error("Prices must be positive amounts"); return; }
    if (!f.program_only && (prices[1] || prices[2]) && !prices[0]) { toast.error("Set a full price before payment plans"); return; }
    setBusy(true);
    try {
      const r = await save({ data: {
        id: ev?.id ?? null, title: f.title, slug: f.slug || slugify(f.title), audience: (f.audience || null) as never, description_html: f.description_html ? sanitizeLessonHtml(f.description_html) : null,
        formats: f.formats as never, format: f.format || null, venue_name: f.venue_name || null, venue_address: f.venue_address || null, venue_map_url: f.venue_map_url || null, venue_hotel_url: f.venue_hotel_url || null,
        default_days: Number(f.default_days) || 2, default_start_time: f.default_start_time, default_end_time: f.default_end_time, default_timezone: f.default_timezone,
        capacity_in_person: num(f.capacity_in_person), capacity_virtual: num(f.capacity_virtual), program_only: f.program_only,
        price_full_cents: prices[0]!, installment_2_cents: prices[1]!, installment_3_cents: prices[2]!, installment_interval_days: Number(f.interval) || 30,
        prework_checklist: f.checklist.split("\n").map((l: string) => l.trim()).filter(Boolean), join_url: f.join_url || null, cover_image_url: f.cover_image_url || null, published: f.published,
      } });
      toast.success("Workshop saved");
      qc.invalidateQueries({ queryKey: ["admin-workshops"] }); qc.invalidateQueries({ queryKey: ["workshop"] }); qc.invalidateQueries({ queryKey: ["events"] });
      if (!ev) nav({ to: "/admin/workshops/$workshopId", params: { workshopId: r.id } }); else onSaved();
    } catch (e) { toast.error(e instanceof Error ? e.message : "Could not save"); } finally { setBusy(false); }
  }
  return (
    <div className="space-y-5">
      <section className="space-y-4 rounded-2xl border bg-card p-5">
        <h2 className="font-display text-xl">Details</h2>
        <div className="grid gap-4 md:grid-cols-2">
          <Field label="Name"><Input value={f.title} onChange={(e) => setF({ ...f, title: e.target.value, slug: f.slugTouched ? f.slug : slugify(e.target.value) })} /></Field>
          <Field label="Identifier (slug)"><Input value={f.slug} onChange={(e) => setF({ ...f, slug: e.target.value, slugTouched: true })} /></Field>
          <Field label="Audience"><select className={sel} value={f.audience} onChange={set("audience")}><option value="">Not set</option>{Object.entries(AUDIENCES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></Field>
          <Field label="Format options"><select className={sel} value={f.formats} onChange={set("formats")}><option value="both">In person or virtual</option><option value="in_person">In person only</option><option value="virtual">Virtual only</option></select></Field>
          <Field label="Short format line (optional, e.g. Live · Tulsa or Zoom)"><Input value={f.format} onChange={set("format")} /></Field>
          <label className="flex items-center gap-2 self-end text-sm"><Switch checked={f.published} onCheckedChange={(published) => setF({ ...f, published })} /> Published (visible to members)</label>
        </div>
        <div className="space-y-1"><p className="text-sm font-medium">Description</p><RichTextEditor value={f.description_html} onChange={(description_html) => setF({ ...f, description_html })} /></div>
        <div className="flex flex-wrap items-center gap-3">
          {f.cover_image_url && <img src={f.cover_image_url} alt="" className="h-16 w-28 rounded-md object-cover" />}
          <Label className="cursor-pointer rounded-md border px-3 py-2">{f.cover_image_url ? "Replace cover image" : "Add cover image (optional)"}<input type="file" accept="image/png,image/jpeg,image/webp" className="sr-only" onChange={(e) => e.target.files?.[0] && upload(e.target.files[0])} /></Label>
          {f.cover_image_url && <Button variant="ghost" size="sm" onClick={() => setF({ ...f, cover_image_url: "" })}>Remove</Button>}
        </div>
      </section>
      <section className="space-y-4 rounded-2xl border bg-card p-5">
        <h2 className="font-display text-xl">Venue and schedule</h2>
        <div className="grid gap-4 md:grid-cols-2">
          <Field label="Venue name"><Input value={f.venue_name} onChange={set("venue_name")} /></Field>
          <Field label="Address"><Input value={f.venue_address} onChange={set("venue_address")} /></Field>
          <Field label="Map link"><Input value={f.venue_map_url} placeholder="https://" onChange={set("venue_map_url")} /></Field>
          <Field label="Hotel block link"><Input value={f.venue_hotel_url} placeholder="https://" onChange={set("venue_hotel_url")} /></Field>
          <Field label="Virtual join link (Zoom, only registered members see it)" className="md:col-span-2"><Input value={f.join_url} placeholder="https://" onChange={set("join_url")} /></Field>
        </div>
        <div className="grid grid-cols-2 gap-4 md:grid-cols-6">
          <Field label="Default days"><Input type="number" min={1} max={7} value={f.default_days} onChange={set("default_days")} /></Field>
          <Field label="Daily start"><Input type="time" value={f.default_start_time} onChange={set("default_start_time")} /></Field>
          <Field label="Daily end"><Input type="time" value={f.default_end_time} onChange={set("default_end_time")} /></Field>
          <Field label="Time zone"><select className={sel} value={f.default_timezone} onChange={set("default_timezone")}>{TIMEZONES.map((z) => <option key={z} value={z}>{z.replace("America/", "").replace("_", " ")}</option>)}</select></Field>
          <Field label="In-person seats"><Input type="number" min={1} placeholder="No limit" value={f.capacity_in_person} onChange={set("capacity_in_person")} /></Field>
          <Field label="Virtual seats"><Input type="number" min={1} placeholder="No limit" value={f.capacity_virtual} onChange={set("capacity_virtual")} /></Field>
        </div>
        <p className="text-xs text-muted-foreground">Defaults apply to new dates. Each date can override its length, hours and seats.</p>
      </section>
      <section className="space-y-4 rounded-2xl border bg-card p-5">
        <h2 className="font-display text-xl">Price</h2>
        <label className="flex items-center gap-2 text-sm"><Checkbox checked={f.program_only} onCheckedChange={(v) => setF({ ...f, program_only: !!v })} /> Sold only through a program (no workshop checkout)</label>
        {!f.program_only && <div className="grid gap-4 md:grid-cols-4">
          <Field label="Full price ($)"><Input inputMode="decimal" value={f.full} onChange={set("full")} /></Field>
          <Field label="2-pay amount each ($)"><Input inputMode="decimal" value={f.p2} onChange={set("p2")} /></Field>
          <Field label="3-pay amount each ($)"><Input inputMode="decimal" value={f.p3} onChange={set("p3")} /></Field>
          <Field label="Days between payments"><Input type="number" min={1} max={365} value={f.interval} onChange={set("interval")} /></Field>
        </div>}
        <p className="text-xs text-muted-foreground">Leave the full price empty to show "Enrollment opens soon". Checkout also needs Stripe switched on in Payments.</p>
      </section>
      <section className="space-y-2 rounded-2xl border bg-card p-5">
        <h2 className="font-display text-xl">Before you arrive</h2>
        <p className="text-xs text-muted-foreground">Optional checklist on registered members' Home page. One item per line.</p>
        <Textarea aria-label="Before you arrive checklist" rows={4} value={f.checklist} onChange={set("checklist")} />
      </section>
      <Button onClick={submit} disabled={busy || !f.title.trim()}>{busy ? "Saving…" : "Save workshop"}</Button>
    </div>
  );
}

type DateRow = Tables<"event_dates">;
type Reg = Tables<"event_registrations">;
type Profile = { id: string; first_name: string | null; last_name: string | null; email: string | null };

function Dates({ orgId, ev, dates, regs, profiles, viaProgram, onChange }: { orgId: string; ev: Ev; dates: DateRow[]; regs: Reg[]; profiles: Profile[]; viaProgram: Set<string>; onChange: () => void }) {
  const [start, setStart] = useState("");
  const [cancelling, setCancelling] = useState<DateRow | null>(null);
  const [notify, setNotify] = useState(true);
  const [open, setOpen] = useState<string | null>(null);
  const cancel = useServerFn(cancelWorkshopDate);
  async function add() {
    if (!start) return;
    const days = ev.default_days ?? 2;
    const { error } = await supabase.from("event_dates").insert({ org_id: orgId, event_id: ev.id, starts_on: start, ends_on: endDate(start, days), days, start_time: ev.default_start_time, end_time: ev.default_end_time, timezone: ev.default_timezone, position: dates.length });
    if (error) toast.error(error.message.includes("duplicate") ? "That date already exists" : error.message); else { setStart(""); toast.success("Date added"); onChange(); }
  }
  async function doCancel() {
    if (!cancelling) return;
    try { const r = await cancel({ data: { dateId: cancelling.id, notify } }); toast.success(`Date cancelled. ${r.registrations} registration${r.registrations === 1 ? "" : "s"} marked for follow-up${notify ? `, ${r.emailed} emailed` : ""}.`); setCancelling(null); onChange(); }
    catch (e) { toast.error(e instanceof Error ? e.message : "Could not cancel"); }
  }
  const cancelCount = cancelling ? regs.filter((r) => r.event_date_id === cancelling.id).length : 0;
  return (
    <section id="dates" className="space-y-4 rounded-2xl border bg-card p-5">
      <h2 className="font-display text-xl">Dates</h2>
      <p className="rounded-lg bg-muted/60 px-3 py-2 text-xs text-muted-foreground">{registrationRuleNote(ev.default_timezone)}</p>
      <div className="flex flex-wrap items-end gap-2">
        <Field label="New date starts on"><Input type="date" value={start} onChange={(e) => setStart(e.target.value)} /></Field>
        <Button onClick={add} disabled={!start}><Plus /> Add date</Button>
        <p className="text-xs text-muted-foreground">Uses the default length ({ev.default_days} day{ev.default_days === 1 ? "" : "s"}), hours and seats; edit below.</p>
      </div>
      <div className="space-y-3">
        {dates.map((d) => {
          const rs = regs.filter((r) => r.event_date_id === d.id);
          const status = adminDateStatus(d as never);
          return (
            <div key={d.id} data-date-row={d.starts_on} className={`rounded-xl border p-4 ${d.status === "cancelled" ? "bg-muted/60" : ""}`}>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2 font-semibold">
                  <span>{formatWorkshopDate(d as never)}</span>
                  <Badge variant={STATUS_VARIANT[status.key]} data-date-status={status.key}>{status.label}</Badge>
                  <span className="text-sm font-normal text-muted-foreground">{d.days} day{d.days === 1 ? "" : "s"} · {rs.length} registered</span>
                </div>
                <div className="flex flex-wrap gap-2">
                  {d.status === "cancelled" ? null : <Button size="sm" variant="ghost" className="text-destructive" onClick={() => { setNotify(true); setCancelling(d); }}>Cancel date</Button>}
                  <Button size="sm" variant="outline" onClick={() => setOpen(open === d.id ? null : d.id)}>{open === d.id ? "Hide registrations" : `Registrations (${rs.length})`}</Button>
                </div>
              </div>
              {d.status !== "cancelled" && <DateEditor key={`${d.id}-${d.updated_at}`} d={d} ev={ev} onSaved={onChange} />}
              {open === d.id && <Registrations date={d} dates={dates} ev={ev} regs={rs} profiles={profiles} viaProgram={viaProgram} onChange={onChange} />}
            </div>
          );
        })}
        {!dates.length && <p className="text-sm text-muted-foreground">No dates yet.</p>}
      </div>
      <Dialog open={!!cancelling} onOpenChange={(o) => !o && setCancelling(null)}>
        <DialogContent>
          <DialogHeader><DialogTitle>Cancel {cancelling ? formatWorkshopDate(cancelling as never) : ""}?</DialogTitle></DialogHeader>
          <p className="text-sm text-muted-foreground">The date stays on record and disappears for members. {cancelCount ? `${cancelCount} registration${cancelCount === 1 ? "" : "s"} will be marked for follow-up so you can move each person.` : "Nobody is registered for it."}</p>
          {cancelCount > 0 && <label className="flex items-center gap-2 text-sm"><Checkbox checked={notify} onCheckedChange={(v) => setNotify(!!v)} /> Email attendees that the date has changed and we'll be in touch</label>}
          <DialogFooter><Button variant="ghost" onClick={() => setCancelling(null)}>Keep date</Button><Button variant="destructive" onClick={doCancel}>Cancel date</Button></DialogFooter>
        </DialogContent>
      </Dialog>
    </section>
  );
}

function DateEditor({ d, ev, onSaved }: { d: DateRow; ev: Ev; onSaved: () => void }) {
  const [f, setF] = useState({
    starts_on: d.starts_on, days: String(d.days), start_time: d.start_time.slice(0, 5), end_time: d.end_time.slice(0, 5), timezone: d.timezone,
    capacity_in_person: d.capacity_in_person ? String(d.capacity_in_person) : "", capacity_virtual: d.capacity_virtual ? String(d.capacity_virtual) : "",
    in_person_available: d.in_person_available, virtual_available: d.virtual_available, registration_opens_on: d.registration_opens_on ?? "", registration_closes_on: d.registration_closes_on ?? "",
    sold_out: d.sold_out || d.status === "full", note: d.note ?? "",
  });
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setF({ ...f, [k]: e.target.value });
  async function save() {
    const days = Math.max(1, Math.min(7, Number(f.days) || 1));
    const { error } = await supabase.from("event_dates").update({
      starts_on: f.starts_on, ends_on: endDate(f.starts_on, days), days, start_time: f.start_time, end_time: f.end_time, timezone: f.timezone,
      capacity_in_person: num(f.capacity_in_person), capacity_virtual: num(f.capacity_virtual), in_person_available: f.in_person_available, virtual_available: f.virtual_available,
      registration_opens_on: f.registration_opens_on || null, registration_closes_on: f.registration_closes_on || null, sold_out: f.sold_out, status: f.sold_out ? "full" : "open", note: f.note || null, updated_at: new Date().toISOString(),
    }).eq("id", d.id);
    if (error) toast.error(error.message); else { toast.success("Date saved"); onSaved(); }
  }
  return (
    <div className="mt-3 grid grid-cols-2 gap-3 md:grid-cols-6">
      <Field label="Start date"><Input type="date" value={f.starts_on} onChange={set("starts_on")} /></Field>
      <Field label="Days"><Input type="number" min={1} max={7} value={f.days} onChange={set("days")} /></Field>
      <Field label="Daily start"><Input type="time" value={f.start_time} onChange={set("start_time")} /></Field>
      <Field label="Daily end"><Input type="time" value={f.end_time} onChange={set("end_time")} /></Field>
      <Field label="Time zone"><select className={sel} value={f.timezone} onChange={set("timezone")}>{TIMEZONES.map((z) => <option key={z} value={z}>{z.replace("America/", "").replace("_", " ")}</option>)}</select></Field>
      <Field label="Note (optional)"><Input value={f.note} onChange={set("note")} /></Field>
      <Field label={`In-person seats${ev.capacity_in_person ? ` (default ${ev.capacity_in_person})` : ""}`}><Input type="number" min={1} placeholder="Default" value={f.capacity_in_person} onChange={set("capacity_in_person")} /></Field>
      <Field label={`Virtual seats${ev.capacity_virtual ? ` (default ${ev.capacity_virtual})` : ""}`}><Input type="number" min={1} placeholder="Default" value={f.capacity_virtual} onChange={set("capacity_virtual")} /></Field>
      <Field label="Registration opens"><Input type="date" value={f.registration_opens_on} onChange={set("registration_opens_on")} /></Field>
      <Field label="Close registration on (optional)" hint="Leave blank to use the default: two days before the start date."><Input type="date" value={f.registration_closes_on} onChange={set("registration_closes_on")} /></Field>
      <p className="col-span-2 text-xs text-muted-foreground md:col-span-6">{registrationCloseLabel({ starts_on: f.starts_on, registration_closes_on: f.registration_closes_on || null, timezone: f.timezone })}</p>
      <div className="col-span-2 flex flex-col justify-end gap-1 text-sm">
        {ev.formats !== "virtual" && <label className="flex items-center gap-2"><Checkbox checked={f.in_person_available} onCheckedChange={(v) => setF({ ...f, in_person_available: !!v })} /> In person available</label>}
        {ev.formats !== "in_person" && <label className="flex items-center gap-2"><Checkbox checked={f.virtual_available} onCheckedChange={(v) => setF({ ...f, virtual_available: !!v })} /> Virtual available</label>}
        <label className="flex items-center gap-2"><Checkbox checked={f.sold_out} onCheckedChange={(v) => setF({ ...f, sold_out: !!v })} /> Sold out</label>
      </div>
      <div className="col-span-2 md:col-span-6"><Button size="sm" onClick={save}>Save date</Button></div>
    </div>
  );
}

function Registrations({ date, dates, ev, regs, profiles, viaProgram, onChange }: { date: DateRow; dates: DateRow[]; ev: Ev; regs: Reg[]; profiles: Profile[]; viaProgram: Set<string>; onChange: () => void }) {
  const add = useServerFn(addWorkshopAttendee), move = useServerFn(moveWorkshopAttendee);
  const [email, setEmail] = useState("");
  const [mode, setMode] = useState<Attendance>(ev.formats === "virtual" ? "virtual" : "in_person");
  const others = dates.filter((d) => d.id !== date.id && d.status !== "cancelled");
  const who = (id: string) => profiles.find((p) => p.id === id);
  const name = (p?: Profile) => [p?.first_name, p?.last_name].filter(Boolean).join(" ") || p?.email || "Client";
  const fmt = (a: string | null) => (a === "in_person" ? "In person" : a === "virtual" ? "Virtual" : "Not chosen");
  async function patch(id: string, row: Record<string, unknown>) { const { error } = await supabase.from("event_registrations").update({ ...row, updated_at: new Date().toISOString() }).eq("id", id); if (error) toast.error(error.message); else onChange(); }
  async function addOne() {
    try { await add({ data: { dateId: date.id, email, attendance: mode, confirmed: true } }); setEmail(""); toast.success("Attendee added"); onChange(); } catch (e) { toast.error(e instanceof Error ? e.message : "Could not add"); }
  }
  async function moveOne(id: string, dateId: string) {
    if (!dateId) return;
    try { await move({ data: { registrationId: id, dateId } }); toast.success("Attendee moved"); onChange(); } catch (e) { toast.error(e instanceof Error ? e.message : "Could not move"); }
  }
  function exportCsv() {
    const rows = [["Name", "Email", "Format", "Paid via", "Status", "Attendance", "Follow-up"], ...regs.map((r) => { const p = who(r.user_id); return [name(p), p?.email ?? "", fmt(r.attendance), paidVia(r, viaProgram.has(r.user_id)), r.status, r.attended ?? "", r.needs_follow_up ? r.follow_up_note ?? "Yes" : ""]; })];
    const blob = new Blob([rows.map((r) => r.map(csvCell).join(",")).join("\n")], { type: "text/csv" });
    const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = `${ev.slug ?? "workshop"}-${date.starts_on}.csv`; a.click(); URL.revokeObjectURL(a.href);
  }
  return (
    <div className="mt-4 border-t pt-4" data-registrations>
      <div className="flex flex-wrap items-end gap-2">
        <Field label="Add attendee by email"><Input type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="client@email.com" /></Field>
        {ev.formats === "both" && <select aria-label="Attendee format" className={sel} value={mode} onChange={(e) => setMode(e.target.value as Attendance)}><option value="in_person">In person</option><option value="virtual">Virtual</option></select>}
        <Button size="sm" onClick={addOne} disabled={!email.includes("@") || date.status === "cancelled"}>Add attendee</Button>
        <Button size="sm" variant="outline" className="ml-auto" onClick={exportCsv} disabled={!regs.length}><Download /> Export CSV</Button>
      </div>
      <div className="mt-3 overflow-x-auto">
        <table className="w-full min-w-[760px] text-sm">
          <thead className="text-left text-xs uppercase tracking-wide text-muted-foreground"><tr><th className="py-2">Member</th><th>Format</th><th>Paid via</th><th>Status</th><th>Attendance</th><th>Move to</th></tr></thead>
          <tbody>
            {regs.map((r) => { const p = who(r.user_id); return (
              <tr key={r.id} className="border-t align-top" data-registration={p?.email ?? ""}>
                <td className="py-2"><p className="font-medium">{name(p)}</p><p className="text-xs text-muted-foreground">{p?.email}</p>{r.needs_follow_up && <Badge variant="destructive" className="mt-1">{r.follow_up_note ?? "Needs follow-up"}</Badge>}</td>
                <td className="py-2">{fmt(r.attendance)}</td>
                <td className="py-2">{paidVia(r, viaProgram.has(r.user_id))}</td>
                <td className="py-2"><button className="underline" onClick={() => patch(r.id, { status: r.status === "confirmed" ? "requested" : "confirmed", confirmed_at: r.status === "confirmed" ? null : new Date().toISOString() })}>{r.status === "confirmed" ? "Confirmed" : "Requested, confirm"}</button></td>
                <td className="py-2"><select aria-label="Attendance" className={`${sel} h-8`} value={r.attended ?? ""} onChange={(e) => patch(r.id, { attended: e.target.value || null })}><option value="">Not marked</option><option value="attended">Attended</option><option value="no_show">No-show</option></select></td>
                <td className="py-2"><select aria-label="Move to date" className={`${sel} h-8`} value="" onChange={(e) => moveOne(r.id, e.target.value)} disabled={!others.length}><option value="">{others.length ? "Choose date" : "No other dates"}</option>{others.map((o) => <option key={o.id} value={o.id}>{formatWorkshopDate(o as never)}</option>)}</select></td>
              </tr>); })}
            {!regs.length && <tr><td colSpan={6} className="py-3 text-muted-foreground">No registrations for this date.</td></tr>}
          </tbody>
        </table>
      </div>
    </div>
  );
}
