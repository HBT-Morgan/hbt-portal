import { createFileRoute } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import type { Database } from "@/integrations/supabase/types";
import { useOrg } from "@/lib/portal";
import { listGhlDirectory, syncSessionTypeCalendars } from "@/lib/ghl/ghl.functions";

/** Shows one toast per calendar outcome; errors say exactly what's missing. */
function reportCalendars(r: { results: { name: string; action: string; error: string | null }[] }) {
  for (const x of r.results) {
    if (x.error) toast.error(`${x.name}: ${x.error}`, { duration: 12000 });
    else if (x.action === "created") toast.success(`Created a GoHighLevel calendar for ${x.name}`);
    else if (x.action === "disabled") toast.success(`Turned off the GoHighLevel calendar for ${x.name}`);
  }
}
import { invitePartner, setPartnerActive } from "@/lib/security.functions";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import type { WeeklyHours } from "@/lib/scheduling/time";
import { TestBadge } from "@/components/portal/Events";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { DEFAULT_BUNDLE_SIZES } from "@/lib/therapist-pricing";
import { lengthLabel, typeOptions, type SessionType } from "@/lib/session-types";
import { dollars } from "@/lib/credits";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";

export const Route = createFileRoute("/_authenticated/_portal/admin/therapists")({
  head: () => ({ meta: [{ title: "Therapists | Admin" }, { name: "description", content: "Therapists, logins, calendars, availability and pay split." }, { property: "og:title", content: "Therapists | Admin" }, { property: "og:description", content: "Therapists, logins, calendars, availability and pay split." }, { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary" }] }),
  component: TherapistsAdmin,
});

type Therapist = Database["public"]["Tables"]["therapists"]["Row"];
const DAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const TZS = ["America/New_York", "America/Chicago", "America/Denver", "America/Los_Angeles", "America/Phoenix", "Europe/London", "Australia/Sydney"];
const NONE = "__none";

function TherapistsAdmin() {
  const { org } = useOrg();
  const qc = useQueryClient();
  const [editing, setEditing] = useState<string | null>(null);
  const [typesFor, setTypesFor] = useState<string | null>(null);
  const dirFn = useServerFn(listGhlDirectory);
  const dir = useQuery({ queryKey: ["ghl-directory"], queryFn: () => dirFn() });
  const key = ["admin-therapists", org.id];
  const { data } = useQuery({
    queryKey: key,
    queryFn: async () => {
      const [t, m, r, o, st] = await Promise.all([
        supabase.from("therapists").select("*").eq("org_id", org.id).order("display_name"),
        supabase.from("org_members").select("user_id").eq("org_id", org.id),
        supabase.from("therapist_rates").select("*").eq("org_id", org.id).order("effective_from", { ascending: false }),
        supabase.from("therapist_overrides").select("*").eq("org_id", org.id).order("date"),
        supabase.from("payroll_settings").select("default_therapist_pct").eq("org_id", org.id).maybeSingle(),
      ]);
      const ids = (m.data ?? []).map((x) => x.user_id);
      const { data: people } = ids.length ? await supabase.from("profiles").select("id, email, first_name, last_name").in("id", ids) : { data: [] };
      return { therapists: t.data ?? [], people: people ?? [], rates: r.data ?? [], overrides: o.data ?? [], defaultPct: Number(st.data?.default_therapist_pct ?? 60) };
    },
  });
  const done = () => { qc.invalidateQueries({ queryKey: key }); qc.invalidateQueries({ queryKey: ["slots"] }); };

  return (
    <div>
      <div className="flex items-center justify-between">
        <h1 className="text-3xl font-semibold">Therapists</h1>
        <div className="flex gap-2"><InviteButton onDone={done} /><Button variant="outline" onClick={() => setEditing("new")}>Add therapist record</Button></div>
      </div>
      <p className="mt-2 text-sm text-muted-foreground">Therapists without a linked GHL calendar use the portal's own calendar (bookings stay in the portal). Link a GHL calendar to book real GHL appointments.</p>
      {!dir.data?.connected && <p className="mt-2 text-xs text-muted-foreground">GoHighLevel isn't connected, so calendar and user lists are empty.</p>}
      {editing === "new" && data && <Editor people={data.people} dir={dir.data} rates={[]} overrides={[]} defaultPct={data.defaultPct} onDone={() => { setEditing(null); done(); }} />}
      <div className="mt-6 space-y-3">
        {data?.therapists.map((t) => {
          const pct = data.rates.find((r) => r.therapist_id === t.id)?.therapist_pct;
          return (
            <div key={t.id} className="rounded-xl border bg-card p-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <p className="flex items-center gap-2 font-semibold">{t.display_name} {t.is_mock && <TestBadge />} {!t.active && <span className="text-xs text-muted-foreground">(inactive)</span>}</p>
                  <p className="text-sm text-muted-foreground">
                    {[t.ghl_calendar_id ? "GHL calendar" : "Portal calendar (simulated)", `${t.session_minutes} min + ${t.buffer_minutes} min buffer`, t.timezone.replace(/_/g, " "), `${Number(pct ?? data.defaultPct)}% split`, `Therapist login: ${INVITE_LABEL[t.invite_status] ?? t.invite_status}`].join(" · ")}
                  </p>
                </div>
                <div className="flex flex-wrap gap-2">{!t.is_mock && t.invite_status === "not_invited" && <InviteButton therapist={t} onDone={done} />}{t.user_id && <ActiveToggle t={t} onDone={done} />}<Button size="sm" variant="outline" onClick={() => setTypesFor(typesFor === t.id ? null : t.id)}>Session types</Button><Button size="sm" variant="outline" onClick={() => setEditing(editing === t.id ? null : t.id)}>Edit</Button></div>
              </div>
              {typesFor === t.id && <SessionTypesPanel therapist={t} calendars={dir.data?.calendars ?? []} />}
              {editing === t.id && (
                <Editor t={t} people={data.people} dir={dir.data} defaultPct={data.defaultPct}
                  rates={data.rates.filter((r) => r.therapist_id === t.id)} overrides={data.overrides.filter((o) => o.therapist_id === t.id)}
                  onDone={() => { setEditing(null); done(); }} />
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}

type Dir = Awaited<ReturnType<typeof listGhlDirectory>> | undefined;

function Editor({ t, people, dir, rates, overrides, defaultPct, onDone }: {
  t?: Therapist; people: { id: string; email: string; first_name: string | null; last_name: string | null }[]; dir: Dir;
  rates: Database["public"]["Tables"]["therapist_rates"]["Row"][]; overrides: Database["public"]["Tables"]["therapist_overrides"]["Row"][]; defaultPct: number; onDone: () => void;
}) {
  const { org } = useOrg();
  const syncCals = useServerFn(syncSessionTypeCalendars);
  const weekly = (t?.weekly_hours ?? {}) as WeeklyHours;
  const [f, setF] = useState({
    display_name: t?.display_name ?? "", email: t?.email ?? "", user_id: t?.user_id ?? NONE, ghl_user_id: t?.ghl_user_id ?? NONE, ghl_calendar_id: t?.ghl_calendar_id ?? NONE,
    active: t?.active ?? true, timezone: t?.timezone ?? "America/New_York", session_minutes: t?.session_minutes ?? 60, buffer_minutes: t?.buffer_minutes ?? 15,
    min_notice_hours: t?.min_notice_hours ?? 24, max_days_out: t?.max_days_out ?? 60,
  });
  const [rate, setRate] = useState({ title: t?.title ?? "", photo_url: t?.photo_url ?? "" });
  const [days, setDays] = useState(DAYS.map((_, i) => { const w = weekly[String(i + 1)]?.[0]; return { on: !!w, start: w?.[0] ?? "09:00", end: w?.[1] ?? "17:00" }; }));
  const [pct, setPct] = useState(String(rates[0]?.therapist_pct ?? defaultPct));
  const [pctFrom, setPctFrom] = useState(new Date().toISOString().slice(0, 10));
  const [ov, setOv] = useState({ date: "", off: true, start: "09:00", end: "17:00" });
  const [busy, setBusy] = useState(false);
  const [meeting, setMeeting] = useState<string | null>(null);
  useEffect(() => { if (!t) { setMeeting(""); return; } supabase.from("therapist_links").select("meeting_url").eq("therapist_id", t.id).maybeSingle().then(({ data }) => setMeeting(data?.meeting_url ?? "")); }, [t?.id]);

  async function save() {
    if (meeting && !/^https:\/\//.test(meeting.trim())) { toast.error("Meeting link must start with https://"); return; }
    if (!f.display_name.trim()) { toast.error("Name is required"); return; }
    if (rate.photo_url && !/^https:\/\//.test(rate.photo_url.trim())) { toast.error("Photo link must start with https://"); return; }
    setBusy(true);
    const weekly_hours: WeeklyHours = {};
    days.forEach((d, i) => { if (d.on && d.start < d.end) weekly_hours[String(i + 1)] = [[d.start, d.end]]; });
    const row = {
      ...f, org_id: org.id, email: f.email || null, weekly_hours,
      user_id: f.user_id === NONE ? null : f.user_id, ghl_user_id: f.ghl_user_id === NONE ? null : f.ghl_user_id, ghl_calendar_id: f.ghl_calendar_id === NONE ? null : f.ghl_calendar_id,
      session_minutes: Number(f.session_minutes), buffer_minutes: Number(f.buffer_minutes), min_notice_hours: Number(f.min_notice_hours), max_days_out: Number(f.max_days_out), updated_at: new Date().toISOString(),
      title: rate.title.trim() || null, photo_url: rate.photo_url.trim() || null,
    };
    const res = t ? await supabase.from("therapists").update(row).eq("id", t.id).select("id").single() : await supabase.from("therapists").insert(row).select("id").single();
    if (res.error || !res.data) { setBusy(false); toast.error(res.error?.message.includes("unique") ? "That login or GHL user is already linked to another therapist." : res.error?.message ?? "Failed"); return; }
    if (meeting !== null) {
      const { error } = await supabase.from("therapist_links").upsert({ therapist_id: res.data.id, org_id: org.id, meeting_url: meeting.trim() || null, updated_at: new Date().toISOString() });
      if (error) toast.error(error.message);
    }
    const p = Number(pct);
    if (Number.isFinite(p) && p >= 0 && p <= 100 && p !== Number(rates[0]?.therapist_pct ?? defaultPct)) {
      const { error } = await supabase.from("therapist_rates").insert({ org_id: org.id, therapist_id: res.data.id, therapist_pct: p, effective_from: pctFrom });
      if (error) toast.error(error.message);
    }
    if (row.ghl_user_id && row.active) { try { reportCalendars(await syncCals({ data: { therapistId: res.data.id } })); } catch (e) { toast.error(e instanceof Error ? e.message : "Calendar setup failed"); } }
    setBusy(false);
    toast.success("Saved");
    onDone();
  }

  async function addOverride() {
    if (!t || !ov.date) return;
    const hours = ov.off ? [] : [[ov.start, ov.end]];
    const { error } = await supabase.from("therapist_overrides").upsert({ org_id: org.id, therapist_id: t.id, date: ov.date, hours }, { onConflict: "therapist_id,date" });
    if (error) { toast.error(error.message); return; }
    toast.success("Date saved");
    onDone();
  }

  const sel = (value: string, onChange: (v: string) => void, opts: { id: string; name: string }[], placeholder: string) => (
    <Select value={value} onValueChange={onChange}>
      <SelectTrigger><SelectValue placeholder={placeholder} /></SelectTrigger>
      <SelectContent>
        <SelectItem value={NONE}>None</SelectItem>
        {opts.map((o) => <SelectItem key={o.id} value={o.id}>{o.name}</SelectItem>)}
        {value !== NONE && !opts.some((o) => o.id === value) && <SelectItem value={value}>{value}</SelectItem>}
      </SelectContent>
    </Select>
  );

  return (
    <div className="mt-4 space-y-5 rounded-xl border bg-background p-4">
      <div className="grid gap-3 md:grid-cols-2">
        <div className="space-y-1"><Label>Display name</Label><Input value={f.display_name} onChange={(e) => setF({ ...f, display_name: e.target.value })} /></div>
        <div className="space-y-1"><Label>Email</Label><Input value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} /></div>
        <div className="space-y-1"><Label>Portal login (gives the therapist view)</Label>
          {sel(f.user_id, (user_id) => setF({ ...f, user_id }), people.map((p) => ({ id: p.id, name: [p.first_name, p.last_name].filter(Boolean).join(" ") ? `${[p.first_name, p.last_name].filter(Boolean).join(" ")} · ${p.email}` : p.email })), "Choose a client account")}
        </div>
        <label className="flex items-center gap-2 self-end text-sm"><Switch checked={f.active} onCheckedChange={(active) => setF({ ...f, active })} /> Active (takes bookings)</label>
        <div className="space-y-1"><Label>GHL user</Label>{sel(f.ghl_user_id, (ghl_user_id) => setF({ ...f, ghl_user_id }), (dir?.users ?? []).map((u) => ({ id: u.id, name: u.name || u.email || u.id })), "Not linked")}</div>
        <div className="space-y-1 sm:col-span-2"><Label>Default meeting link (used when a session has no link of its own)</Label><Input placeholder="https://…" value={meeting ?? ""} onChange={(e) => setMeeting(e.target.value)} /><p className="text-xs text-muted-foreground">Leave empty if the therapist sends links themselves, members then see “Your therapist will send the link”.</p></div>
        <div className="space-y-1"><Label>GHL calendar (empty = portal calendar)</Label>{sel(f.ghl_calendar_id, (ghl_calendar_id) => setF({ ...f, ghl_calendar_id }), dir?.calendars ?? [], "Not linked")}</div>
      </div>

      <div>
        <p className="text-sm font-semibold">Availability</p>
        <div className="mt-2 grid gap-3 sm:grid-cols-5">
          <div className="space-y-1 sm:col-span-2"><Label>Time zone</Label>
            <Select value={f.timezone} onValueChange={(timezone) => setF({ ...f, timezone })}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>{TZS.map((z) => <SelectItem key={z} value={z}>{z.replace(/_/g, " ")}</SelectItem>)}</SelectContent>
            </Select>
          </div>
          <div className="space-y-1"><Label>Session (min)</Label><Input type="number" value={f.session_minutes} onChange={(e) => setF({ ...f, session_minutes: Number(e.target.value) })} /></div>
          <div className="space-y-1"><Label>Buffer (min)</Label><Input type="number" value={f.buffer_minutes} onChange={(e) => setF({ ...f, buffer_minutes: Number(e.target.value) })} /></div>
          <div className="space-y-1"><Label>Notice (hours)</Label><Input type="number" value={f.min_notice_hours} onChange={(e) => setF({ ...f, min_notice_hours: Number(e.target.value) })} /></div>
          <div className="space-y-1"><Label>Days ahead</Label><Input type="number" value={f.max_days_out} onChange={(e) => setF({ ...f, max_days_out: Number(e.target.value) })} /></div>
        </div>
        <div className="mt-3 space-y-2">
          {days.map((d, i) => (
            <div key={DAYS[i]} className="flex items-center gap-3 text-sm">
              <label className="flex w-20 items-center gap-2"><Switch checked={d.on} onCheckedChange={(on) => setDays(days.map((x, j) => (j === i ? { ...x, on } : x)))} /> {DAYS[i]}</label>
              {d.on ? (
                <>
                  <Input type="time" className="h-8 w-32" value={d.start} onChange={(e) => setDays(days.map((x, j) => (j === i ? { ...x, start: e.target.value } : x)))} />
                  <span>to</span>
                  <Input type="time" className="h-8 w-32" value={d.end} onChange={(e) => setDays(days.map((x, j) => (j === i ? { ...x, end: e.target.value } : x)))} />
                </>
              ) : <span className="text-muted-foreground">Unavailable</span>}
            </div>
          ))}
        </div>
      </div>

      <div>
        <p className="text-sm font-semibold">Profile</p>
        <p className="text-xs text-muted-foreground">Prices, lengths and bundles are set per session type (Session types button).</p>
        <div className="mt-2 grid gap-3 sm:grid-cols-2">
          <div className="space-y-1"><Label>Title shown to members</Label><Input placeholder="e.g. Founder, Certified Coach" value={rate.title} onChange={(e) => setRate({ ...rate, title: e.target.value })} /></div>
          <div className="space-y-1"><Label>Photo link</Label><Input placeholder="https://…" value={rate.photo_url} onChange={(e) => setRate({ ...rate, photo_url: e.target.value })} /></div>
        </div>
      </div>

      <div>
        <p className="text-sm font-semibold">Pay split</p>
        <div className="mt-2 flex flex-wrap items-end gap-3">
          <div className="space-y-1"><Label>Therapist %</Label><Input type="number" step="0.01" className="w-28" value={pct} onChange={(e) => setPct(e.target.value)} /></div>
          <div className="space-y-1"><Label>Effective from</Label><Input type="date" className="w-44" value={pctFrom} onChange={(e) => setPctFrom(e.target.value)} /></div>
          <p className="pb-2 text-xs text-muted-foreground">HBT keeps the rest. Default {defaultPct}%. Completed sessions keep the split they were paid at.</p>
        </div>
        {rates.length > 0 && <p className="mt-1 text-xs text-muted-foreground">History: {rates.map((r) => `${Number(r.therapist_pct)}% from ${r.effective_from}`).join(" · ")}</p>}
      </div>

      <div className="flex gap-2">
        <Button onClick={save} disabled={busy}>Save therapist</Button>
        <Button variant="ghost" onClick={onDone}>Cancel</Button>
      </div>

      {t && (
        <div className="border-t pt-4">
          <p className="text-sm font-semibold">Date overrides &amp; time off</p>
          <div className="mt-2 flex flex-wrap items-center gap-2 text-sm">
            <Input type="date" className="h-8 w-44" value={ov.date} onChange={(e) => setOv({ ...ov, date: e.target.value })} />
            <label className="flex items-center gap-2"><Switch checked={ov.off} onCheckedChange={(off) => setOv({ ...ov, off })} /> Day off</label>
            {!ov.off && <><Input type="time" className="h-8 w-28" value={ov.start} onChange={(e) => setOv({ ...ov, start: e.target.value })} />to<Input type="time" className="h-8 w-28" value={ov.end} onChange={(e) => setOv({ ...ov, end: e.target.value })} /></>}
            <Button size="sm" variant="outline" onClick={addOverride} disabled={!ov.date}>Add</Button>
          </div>
          <div className="mt-2 space-y-1">
            {overrides.map((o) => {
              const h = o.hours as [string, string][];
              return (
                <div key={o.id} className="flex items-center gap-3 text-sm">
                  <span className="w-28">{o.date}</span>
                  <span className="text-muted-foreground">{h.length ? h.map((x) => x.join("–")).join(", ") : "Off"}</span>
                  <Button size="sm" variant="ghost" className="text-destructive" onClick={async () => { await supabase.from("therapist_overrides").delete().eq("id", o.id); onDone(); }}>Remove</Button>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}

const INVITE_LABEL: Record<string, string> = { not_invited: "not invited", invited: "invited", active: "active", deactivated: "deactivated" };

function InviteButton({ therapist, onDone }: { therapist?: Therapist; onDone: () => void }) {
  const [open, setOpen] = useState(false);
  const [name, setName] = useState(therapist?.display_name ?? "");
  const [email, setEmail] = useState(therapist?.email ?? "");
  const [busy, setBusy] = useState(false);
  const invite = useServerFn(invitePartner);
  async function go() {
    setBusy(true);
    try {
      await invite({ data: { therapistId: therapist?.id, name, email, redirectTo: window.location.origin } });
      toast.success("Invite sent. They'll get an email to set a password.");
      setOpen(false); onDone();
    } catch (e) { toast.error(e instanceof Error ? e.message : "Could not invite"); } finally { setBusy(false); }
  }
  return (
    <>
      <Button size="sm" onClick={() => setOpen(true)}>Invite therapist</Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-w-sm">
          <DialogHeader><DialogTitle>Invite therapist</DialogTitle><DialogDescription>Creates a therapist login and emails a link to set a password. Two-factor authentication is required at first sign-in.</DialogDescription></DialogHeader>
          <div className="space-y-3">
            <div className="space-y-1"><Label>Name</Label><Input value={name} onChange={(e) => setName(e.target.value)} /></div>
            <div className="space-y-1"><Label>Email</Label><Input type="email" value={email} onChange={(e) => setEmail(e.target.value)} /></div>
            <Button className="w-full" disabled={busy || !name.trim() || !email.includes("@")} onClick={go}>Send invite</Button>
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}

function ActiveToggle({ t, onDone }: { t: Therapist; onDone: () => void }) {
  const fn = useServerFn(setPartnerActive);
  const syncCals = useServerFn(syncSessionTypeCalendars);
  async function go() {
    if (t.active && !window.confirm(`Deactivate ${t.display_name}? They will be signed out and can't sign in.`)) return;
    try { await fn({ data: { therapistId: t.id, active: !t.active } }); toast.success(t.active ? "Therapist deactivated" : "Therapist reactivated"); if (!t.active && t.ghl_user_id) reportCalendars(await syncCals({ data: { therapistId: t.id } }).catch(() => ({ results: [] }))); onDone(); }
    catch (e) { toast.error(e instanceof Error ? e.message : "Failed"); }
  }
  return <Button size="sm" variant="outline" onClick={go}>{t.active ? "Deactivate" : "Reactivate"}</Button>;
}

const SLUG = (v: string) => v.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60) || "session";

/** Admin → Therapists → Session types: name, length, price, bundles, GHL calendar, booking mode, sold separately, active. */
function SessionTypesPanel({ therapist, calendars }: { therapist: Therapist; calendars: { id: string; name: string }[] }) {
  const qc = useQueryClient();
  const key = ["therapist-types", therapist.id];
  const { data } = useQuery({ queryKey: key, queryFn: async () => ((await supabase.from("therapist_session_types").select("*").eq("therapist_id", therapist.id).order("sort")).data ?? []) as SessionType[] });
  const [edit, setEdit] = useState<string | null>(null);
  return (
    <div className="mt-4 space-y-3 rounded-lg border p-3" data-session-types>
      <div className="flex items-center justify-between"><p className="font-semibold">Session types</p><Button size="sm" variant="outline" onClick={() => setEdit("new")}>Add session type</Button></div>
      {(data ?? []).map((ty) => (
        <div key={ty.id} className="rounded-md bg-background p-3 text-sm">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="flex flex-wrap items-center gap-2"><span className="font-semibold">{ty.name}</span> · {lengthLabel(ty.minutes)} · {ty.price_cents ? dollars(ty.price_cents) : "No price"}
              {!ty.price_confirmed && <span className="rounded-full bg-destructive/10 px-2 py-0.5 text-xs font-semibold text-destructive">Confirm price</span>}
              {!ty.active && <span className="text-xs text-muted-foreground">(inactive)</span>}</p>
            <div className="flex gap-1">
              {ty.booking_mode === "self_serve" && !ty.ghl_calendar_id && !(ty.is_standard && therapist.ghl_calendar_id) && <CreateCalendarButton typeId={ty.id} onDone={() => qc.invalidateQueries({ queryKey: key })} />}
              <Button size="sm" variant="ghost" onClick={() => setEdit(edit === ty.id ? null : ty.id)}>Edit</Button>
            </div>
          </div>
          <p className="text-xs text-muted-foreground">{[ty.booking_mode === "team_scheduled" ? "Team schedules" : "Member books online", ty.sold_separately ? "Sold on its own" : "Programs only", ty.ghl_calendar_id ? `Calendar: ${calendars.find((c) => c.id === ty.ghl_calendar_id)?.name ?? "linked"}` : ty.is_standard && therapist.ghl_calendar_id ? "Therapist's calendar" : "No calendar yet", ty.bundle_sizes.length ? `Bundles ${ty.bundle_sizes.join("/")} at ${Number(ty.bundle_discount_pct)}% off` : "No bundles"].join(" · ")}</p>
          {ty.ghl_calendar_error && <p className="mt-1 text-xs text-destructive">Calendar: {ty.ghl_calendar_error}</p>}
          {edit === ty.id && <TypeForm therapist={therapist} ty={ty} calendars={calendars} onDone={() => { setEdit(null); qc.invalidateQueries({ queryKey: key }); }} />}
        </div>
      ))}
      {edit === "new" && <TypeForm therapist={therapist} calendars={calendars} sort={(data?.length ?? 0) + 1} onDone={() => { setEdit(null); qc.invalidateQueries({ queryKey: key }); }} />}
    </div>
  );
}

function TypeForm({ therapist, ty, calendars, sort = 0, onDone }: { therapist: Therapist; ty?: SessionType; calendars: { id: string; name: string }[]; sort?: number; onDone: () => void }) {
  const syncCals = useServerFn(syncSessionTypeCalendars);
  const [f, setF] = useState({
    name: ty?.name ?? "", minutes: String(ty?.minutes ?? 60), price: ty?.price_cents ? String(ty.price_cents / 100) : "", price_confirmed: ty?.price_confirmed ?? true,
    sizes: ty?.bundle_sizes ?? ([] as number[]), pct: String(ty ? Number(ty.bundle_discount_pct) : 5), calendar: ty?.ghl_calendar_id ?? NONE,
    booking_mode: (ty?.booking_mode ?? "self_serve") as string, sold_separately: ty?.sold_separately ?? true, active: ty?.active ?? true,
  });
  const [busy, setBusy] = useState(false);
  const priceCents = f.price.trim() ? Math.round(Number(f.price) * 100) : null;
  async function save() {
    const minutes = Math.floor(Number(f.minutes)); const pct = Number(f.pct);
    if (!f.name.trim()) { toast.error("Name is required"); return; }
    if (!(minutes >= 15 && minutes <= 1440)) { toast.error("Length must be 15 to 1440 minutes"); return; }
    if (priceCents !== null && !(priceCents > 0)) { toast.error("Enter a valid price, or leave it empty"); return; }
    if (!(pct >= 0 && pct < 90)) { toast.error("Bundle discount must be between 0 and 89%"); return; }
    setBusy(true);
    const row = { name: f.name.trim(), minutes, price_cents: priceCents, price_confirmed: f.price_confirmed, bundle_sizes: [...f.sizes].sort((a, b) => a - b), bundle_discount_pct: pct, ghl_calendar_id: f.calendar === NONE ? null : f.calendar, booking_mode: f.booking_mode, sold_separately: f.sold_separately, active: f.active, updated_at: new Date().toISOString() };
    const res = ty ? await supabase.from("therapist_session_types").update(row).eq("id", ty.id) : await supabase.from("therapist_session_types").insert({ ...row, org_id: therapist.org_id, therapist_id: therapist.id, slug: SLUG(f.name), sort });
    if (res.error) { setBusy(false); toast.error(res.error.message.includes("unique") ? "This therapist already has a type with that name." : res.error.message); return; }
    toast.success("Session type saved");
    if (f.booking_mode === "self_serve" || ty?.ghl_calendar_auto) {
      const id = ty?.id ?? (await supabase.from("therapist_session_types").select("id").eq("therapist_id", therapist.id).eq("slug", SLUG(f.name)).maybeSingle()).data?.id;
      if (id) { try { reportCalendars(await syncCals({ data: { typeId: id } })); } catch (e) { toast.error(e instanceof Error ? e.message : "Calendar setup failed"); } }
    }
    setBusy(false); onDone();
  }
  return (
    <div className="mt-3 space-y-3 border-t pt-3">
      <div className="grid gap-3 sm:grid-cols-3">
        <div className="space-y-1"><Label>Name</Label><Input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></div>
        <div className="space-y-1"><Label>Length (minutes)</Label><Input type="number" min={15} max={1440} value={f.minutes} onChange={(e) => setF({ ...f, minutes: e.target.value })} /></div>
        <div className="space-y-1"><Label>Price ($)</Label><Input type="number" min={1} step="0.01" value={f.price} onChange={(e) => setF({ ...f, price: e.target.value })} /></div>
        <div className="space-y-1"><Label>Bundle discount (%)</Label><Input type="number" min={0} max={89} step="0.5" value={f.pct} onChange={(e) => setF({ ...f, pct: e.target.value })} /></div>
        <div className="space-y-1"><Label>GHL calendar</Label>
          <Select value={f.calendar} onValueChange={(calendar) => setF({ ...f, calendar })}><SelectTrigger><SelectValue /></SelectTrigger>
            <SelectContent><SelectItem value={NONE}>{ty?.is_standard ? "Use the therapist's calendar" : "None yet"}</SelectItem>{calendars.map((c) => <SelectItem key={c.id} value={c.id}>{c.name}</SelectItem>)}</SelectContent></Select></div>
        <div className="space-y-1"><Label>Booking</Label>
          <Select value={f.booking_mode} onValueChange={(booking_mode) => setF({ ...f, booking_mode })}><SelectTrigger><SelectValue /></SelectTrigger>
            <SelectContent><SelectItem value="self_serve">Member books online</SelectItem><SelectItem value="team_scheduled">Our team schedules</SelectItem></SelectContent></Select></div>
      </div>
      <div className="flex flex-wrap gap-4 text-sm">
        {DEFAULT_BUNDLE_SIZES.map((n) => <label key={n} className="flex items-center gap-2"><Switch checked={f.sizes.includes(n)} onCheckedChange={(on) => setF({ ...f, sizes: on ? [...f.sizes, n] : f.sizes.filter((x) => x !== n) })} /> {n}-session bundle</label>)}
      </div>
      <div className="flex flex-wrap gap-4 text-sm">
        <label className="flex items-center gap-2"><Switch checked={f.sold_separately} onCheckedChange={(v) => setF({ ...f, sold_separately: v })} /> Sold on its own</label>
        <label className="flex items-center gap-2"><Switch checked={f.active} disabled={ty?.is_standard} onCheckedChange={(v) => setF({ ...f, active: v })} /> Active</label>
        <label className="flex items-center gap-2"><Switch checked={f.price_confirmed} onCheckedChange={(v) => setF({ ...f, price_confirmed: v })} /> Price confirmed</label>
      </div>
      {priceCents && <p className="text-xs text-muted-foreground">Members see: {typeOptions({ price_cents: priceCents, bundle_sizes: f.sizes, bundle_discount_pct: Number(f.pct) }).map((o) => `${o.qty} = ${dollars(o.totalCents)}`).join(" · ")}</p>}
      <Button size="sm" disabled={busy} onClick={save}>{busy ? "Saving…" : "Save session type"}</Button>
    </div>
  );
}

function CreateCalendarButton({ typeId, onDone }: { typeId: string; onDone: () => void }) {
  const fn = useServerFn(syncSessionTypeCalendars);
  const [busy, setBusy] = useState(false);
  return <Button size="sm" variant="outline" disabled={busy} onClick={async () => { setBusy(true); try { reportCalendars(await fn({ data: { typeId } })); } catch (e) { toast.error(e instanceof Error ? e.message : "Failed"); } setBusy(false); onDone(); }}>{busy ? "Creating…" : "Create GHL calendar"}</Button>;
}
