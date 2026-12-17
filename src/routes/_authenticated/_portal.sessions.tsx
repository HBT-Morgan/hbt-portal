import { PreferredTherapist } from "@/components/portal/PreferredTherapist";
import { SessionWaitlist } from "@/components/portal/SessionWaitlist";
import { createFileRoute } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useState } from "react";
import { toast } from "sonner";
import { CalendarDays } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useOrg } from "@/lib/portal";
import { bookingState, lengthLabel, SOON_MESSAGE, TEAM_MESSAGE } from "@/lib/session-types";
import { creditGroupLabel, creditsLabel, useCredits, useCreditsByTherapist } from "@/lib/credits";
import { GetCreditsButton } from "@/components/portal/GetCreditsDialog";
import { bookSession, cancelSession, rescheduleSession } from "@/lib/scheduling/sessions.functions";
import { formatInTz } from "@/lib/scheduling/time";
import { SlotPicker, localTz } from "@/components/portal/SlotPicker";
import { TestBadge } from "@/components/portal/Events";
import { Button } from "@/components/ui/button";

export const Route = createFileRoute("/_authenticated/_portal/sessions")({
  head: () => ({
    meta: [
      { title: "1 on 1 Sessions | Healing Broken Trust Portal" },
      { name: "description", content: "Book and manage your private therapy sessions." },
      { property: "og:title", content: "1 on 1 Sessions | Healing Broken Trust Portal" },
      { property: "og:description", content: "Book and manage your private therapy sessions." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: Sessions,
});

const STATUS: Record<string, string> = { booked: "Booked", confirmed: "Confirmed", completed: "Completed", no_show: "Missed", cancelled: "Cancelled" };
const H24 = 24 * 3600e3;

function Sessions() {
  const { org, userId } = useOrg();
  const qc = useQueryClient();
  const credits = useCredits(org.id);
  const groups = useCreditsByTherapist(org.id).data ?? [];
  const tz = localTz();
  const [step, setStep] = useState<null | { therapistId?: string; typeId?: string | null; slot?: string; rescheduleId?: string }>(null);
  const [busy, setBusy] = useState(false);
  const book = useServerFn(bookSession);
  const resched = useServerFn(rescheduleSession);
  const cancel = useServerFn(cancelSession);

  const { data } = useQuery({
    queryKey: ["my-sessions", org.id, userId],
    queryFn: async () => {
      const [th, ss] = await Promise.all([
        supabase.from("therapists").select("id, display_name, is_mock, session_minutes, ghl_calendar_id").eq("org_id", org.id).eq("active", true).order("display_name"),
        supabase.from("sessions").select("id, starts_at, ends_at, status, therapist_id, therapist_session_type_id, schedule_task_id, is_test").eq("member_user_id", userId).order("starts_at", { ascending: false }),
      ]);
      const { data: std } = await supabase.from("therapist_session_types").select("id, therapist_id, name, minutes, ghl_calendar_id").eq("org_id", org.id).eq("is_standard", true).eq("active", true);
      return { therapists: th.data ?? [], sessions: ss.data ?? [], standard: std ?? [] };
    },
  });
  const refresh = () => { qc.invalidateQueries({ queryKey: ["my-sessions"] }); qc.invalidateQueries({ queryKey: ["next-session"] }); qc.invalidateQueries({ queryKey: ["credits"] }); qc.invalidateQueries({ queryKey: ["purchasable-therapists"] }); qc.invalidateQueries({ queryKey: ["slots"] }); };
  const tName = (id: string | null) => data?.therapists.find((t) => t.id === id);
  // What the member can book: each typed balance, plus any therapist's Standard session for older any-therapist sessions.
  const options = (() => {
    if (!data) return [];
    const out: { key: string; therapistId: string; typeId: string | null; label: string; minutes: number; state: "book" | "team" | "soon"; mock: boolean }[] = [];
    for (const g of groups) {
      if (g.therapist_id && g.session_type_id) {
        const th = tName(g.therapist_id); if (!th) continue;
        out.push({ key: g.session_type_id, therapistId: th.id, typeId: g.session_type_id, label: `${g.type_name} with ${th.display_name}`, minutes: g.minutes ?? th.session_minutes, state: bookingState(g), mock: th.is_mock });
      }
    }
    const any = groups.some((g) => !g.session_type_id);
    if (any) for (const st of data.standard) {
      const th = tName(st.therapist_id); if (!th || out.some((o) => o.key === st.id)) continue;
      if (groups.some((g) => !g.session_type_id && (g.therapist_id === null || g.therapist_id === th.id)))
        out.push({ key: st.id, therapistId: th.id, typeId: st.id, label: `${st.name} with ${th.display_name}`, minutes: st.minutes, state: st.ghl_calendar_id || th.ghl_calendar_id || th.is_mock ? "book" : "soon", mock: th.is_mock });
    }
    return out;
  })();
  const picked = options.find((o) => o.therapistId === step?.therapistId && o.typeId === (step?.typeId ?? o.typeId));
  const now = Date.now();
  const upcoming = (data?.sessions ?? []).filter((s) => ["booked", "confirmed"].includes(s.status) && new Date(s.starts_at).getTime() > now).reverse();
  const past = (data?.sessions ?? []).filter((s) => !upcoming.includes(s));

  async function confirm() {
    if (!step?.slot || (!step.rescheduleId && !step.therapistId)) return;
    setBusy(true);
    const r = step.rescheduleId
      ? await resched({ data: { sessionId: step.rescheduleId, startsAt: step.slot } })
      : await book({ data: { therapistId: step.therapistId ?? "", sessionTypeId: step.typeId ?? null, startsAt: step.slot } });
    setBusy(false);
    if (!r.ok) { toast.error(r.error); refresh(); return; }
    toast.success(step.rescheduleId ? "Session moved" : "Session booked");
    setStep(null);
    refresh();
  }

  async function doCancel(id: string) {
    if (!window.confirm("Cancel this session? It will be returned to your balance.")) return;
    const r = await cancel({ data: { sessionId: id } });
    if (!r.ok) { toast.error(r.error); return; }
    toast.success(r.data.refunded ? "Cancelled. The session is back in your balance." : "Cancelled");
    refresh();
  }

  const when = (iso: string) => formatInTz(iso, tz, { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
  const therapist = step?.therapistId ? tName(step.therapistId) : undefined;

  return (
    <main className="mx-auto max-w-3xl px-4 py-8 sm:px-6 sm:py-12">
      <h1 className="text-3xl font-semibold sm:text-4xl">1 on 1 Sessions</h1>
      <p className="mt-2 text-muted-foreground">Private sessions with an HBT therapist. Times are shown in your time zone ({tz.replace(/_/g, " ")}).</p>

      {data && (
        <section className="mt-6 flex flex-wrap items-center justify-between gap-4 rounded-2xl border bg-card p-5">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">Your balance</p>
            <p className="font-display text-4xl">{creditsLabel(credits.credits)}</p>
            {groups.length > 0 ? <ul className="mt-1 text-sm text-foreground/85">{groups.map((g) => <li key={`${g.therapist_id ?? "any"}:${g.session_type_id ?? ""}`}>{creditGroupLabel(g)}</li>)}</ul> : null}
            <p className="text-xs text-muted-foreground">Sessions bought with a therapist are booked with that therapist.</p>
          </div>
          <div className="flex flex-wrap gap-2">
            {credits.sessions > 0 && !step && <Button onClick={() => setStep({})}><CalendarDays className="h-4 w-4" /> Book a session</Button>}
            <GetCreditsButton variant={credits.sessions > 0 ? "outline" : "default"} />
          </div>
        </section>
      )}

      {step && data && (
        <section className="mt-6 rounded-2xl border bg-card p-5">
          <div className="flex items-center justify-between">
            <h2 className="text-xl font-semibold">{step.rescheduleId ? "Pick a new time" : "Book a session"}</h2>
            <Button variant="ghost" size="sm" onClick={() => setStep(null)}>Close</Button>
          </div>
          {!step.therapistId ? (
            <div className="mt-4 space-y-2">
              <p className="text-sm font-semibold">Choose a session</p>
              {options.map((o) => (
                <button key={o.key} type="button" onClick={() => setStep({ ...step, therapistId: o.therapistId, typeId: o.typeId })} className="flex w-full items-center justify-between rounded-xl border px-4 py-3 text-left transition hover:bg-row-hover">
                  <span className="flex items-center gap-2 font-semibold">{o.label} {o.mock && <TestBadge />}</span>
                  <span className="text-sm text-muted-foreground">{lengthLabel(o.minutes)}</span>
                </button>
              ))}
              {options.length === 0 && <p className="text-sm text-muted-foreground">No therapists are taking bookings yet.</p>}
            </div>
          ) : !step.rescheduleId && picked && picked.state !== "book" ? (
            <div className="mt-4 rounded-xl bg-row-active p-4 text-sm">
              <p className="font-semibold">{picked.label}</p>
              <p className="mt-1">{picked.state === "team" ? TEAM_MESSAGE : SOON_MESSAGE}</p>
              <button type="button" className="mt-2 text-primary underline" onClick={() => setStep({})}>Back</button>
            </div>
          ) : (
            <div className="mt-4 space-y-5">
              <p className="flex items-center gap-2 text-sm">With <span className="font-semibold">{therapist?.display_name}</span> {therapist?.is_mock && <TestBadge />}
                {picked && <span className="text-muted-foreground">· {picked.label.split(" with ")[0]}</span>}{!step.rescheduleId && <button type="button" className="ml-auto text-primary underline" onClick={() => setStep({})}>Change</button>}
              </p>
              <SlotPicker therapistId={step.therapistId} sessionTypeId={step.typeId ?? null} onPick={(slot) => setStep({ ...step, slot })} />
              {step.slot && (
                <div className="rounded-xl bg-row-active p-4">
                  <p className="text-sm">{when(step.slot)} · {lengthLabel(picked?.minutes ?? therapist?.session_minutes ?? 60)}</p>
                  <p className="mt-1 text-xs text-muted-foreground">{step.rescheduleId ? "Your session stays booked, just at the new time." : `Uses 1 of your sessions. You can cancel or reschedule up to 24 hours before.`}</p>
                  <Button className="mt-3 w-full sm:w-auto" disabled={busy} onClick={confirm}>{busy ? "Saving…" : step.rescheduleId ? "Confirm new time" : "Confirm booking"}</Button>
                </div>
              )}
            </div>
          )}
        </section>
      )}

      <div className="mt-6"><PreferredTherapist /></div><SessionWaitlist />
      <section className="mt-10">
        <h2 className="text-xl font-semibold">Upcoming</h2>
        <div className="mt-3 space-y-3">
          {upcoming.length === 0 && <p className="text-sm text-muted-foreground">No upcoming sessions.</p>}
          {upcoming.map((s) => {
            const t = tName(s.therapist_id);
            const locked = new Date(s.starts_at).getTime() - now < H24;
            return (
              <div key={s.id} className="rounded-xl border bg-card p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <p className="font-semibold">{when(s.starts_at)}</p>
                    <p className="flex items-center gap-2 text-sm text-muted-foreground">{t?.display_name ?? "Therapist"} {(t?.is_mock || s.is_test) && <TestBadge />}</p>
                  </div>
                  {!locked && s.therapist_id && !s.schedule_task_id && (
                    <div className="flex gap-2">
                      <Button size="sm" variant="outline" onClick={() => setStep({ therapistId: s.therapist_id ?? "", typeId: s.therapist_session_type_id, rescheduleId: s.id })}>Reschedule</Button>
                      <Button size="sm" variant="ghost" className="text-destructive" onClick={() => doCancel(s.id)}>Cancel</Button>
                    </div>
                  )}
                </div>
                {locked && <p className="mt-2 text-xs text-muted-foreground">This session starts within 24 hours, so it can't be changed or refunded online. Please contact the HBT team if something has come up.</p>}
              </div>
            );
          })}
        </div>
      </section>

      <section className="mt-10">
        <h2 className="text-xl font-semibold">Past</h2>
        <div className="mt-3 divide-y rounded-xl border bg-card">
          {past.length === 0 && <p className="p-4 text-sm text-muted-foreground">No past sessions yet.</p>}
          {past.map((s) => (
            <div key={s.id} className="flex items-center justify-between gap-2 p-4 text-sm">
              <span>{when(s.starts_at)} <span className="text-muted-foreground">· {tName(s.therapist_id)?.display_name ?? "Therapist"}</span> {s.is_test && <TestBadge />}</span>
              <span className="text-muted-foreground">{STATUS[s.status] ?? s.status}</span>
            </div>
          ))}
        </div>
      </section>
    </main>
  );
}
