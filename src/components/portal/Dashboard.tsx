import { Link } from "@tanstack/react-router";
import { LessonThumb } from "./LessonThumb";
import { useLessonThumbs } from "@/lib/lesson-media";
import { useQuery } from "@tanstack/react-query";
import { useEffect, useState, type ReactNode } from "react";
import { ArrowRight, Check, Lock, Video } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useMemberAccess } from "@/lib/access";
import { courseProgress, orderLessons, useOrg } from "@/lib/portal";
import { DISCOVERY_CALL_URL } from "@/lib/hbt";
import { AUDIENCE_EYEBROW, formatDollars, includedBullets, programPlans, type Audience } from "@/lib/programs";
import { useEvents } from "@/components/portal/Events";
import { attendanceLabel, dateBadge, formatWorkshopDate, isOpen, nextWorkshopDate, useWorkshop, WorkshopDatePicker, workshopHeadline } from "@/components/portal/WorkshopCallout";
import { daysLabel, workshopDays } from "@/lib/workshop";
import { joinState, JOIN_OPENS_MIN, type NextSession } from "@/components/portal/SessionReminder";
import { GetCreditsButton } from "@/components/portal/GetCreditsDialog";
import { EnrollNowButton } from "@/components/portal/EnrollNowButton";
import { typedSessionsLabel } from "@/lib/session-types";
import { creditGroupLabel, useCredits, useCreditsByTherapist, useStripeCheckoutEnabled } from "@/lib/credits";
import { formatInTz } from "@/lib/scheduling/time";
import {
  creditsHint, creditsWord, homeCountdown, memberState, todayLabel, upcomingEvents,
} from "@/lib/home";
import heroBg from "@/assets/home/hero.jpg";
import podcastImg from "@/assets/home/podcast.jpg";
import guideImg from "@/assets/home/guide.jpg";
import toolsImg from "@/assets/home/tools.jpg";
import resourcesImg from "@/assets/home/resources.jpg";

const GUIDES_IMG = "https://assets.cdn.filesafe.space/4LcQzJICNy5BxqBonnlY/media/6abe94d47bca8cd20c17566e.png";
const WORKSHOP_IMG = "https://assets.cdn.filesafe.space/4LcQzJICNy5BxqBonnlY/media/6ada402a55feecaeeaafb740.png";
const PROGRAMS_URL = "https://healingbrokentrust.com/programs";

const eyebrow = "text-xs font-bold uppercase tracking-[0.12em] text-gold-dark";
const card = "flex flex-col rounded-2xl border border-border bg-card p-[22px]";
const btnNavy = "inline-flex items-center justify-center gap-2 rounded-xl bg-navy px-[18px] py-3 text-[14.5px] font-bold text-on-dark transition-colors hover:bg-navy-deep focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2";
const btnLine = "inline-flex items-center justify-center gap-2 rounded-xl border-[1.5px] border-input px-[18px] py-3 text-[14.5px] font-bold text-foreground transition-colors hover:bg-row-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2";
const btnCta = "inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-xl bg-cta px-[22px] py-3.5 text-[15px] font-bold text-on-dark transition-colors hover:bg-cta-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold-light focus-visible:ring-offset-2 focus-visible:ring-offset-navy";

export function Dashboard() {
  const { org, userId, firstName } = useOrg();
  const access = useMemberAccess(org.id, userId);
  const a = access.data;
  const enrolled = memberState(a?.ownedPrograms.length ?? 0) === "enrolled";

  return (
    <div data-home={enrolled ? "enrolled" : "new"}>
      <Hero firstName={firstName} />
      <main className="mx-auto max-w-[1180px] px-[18px] pb-28 pt-[22px] md:px-8 md:pb-[72px] md:pt-8">
        <SessionBanner />
        <FreeRow />
        <WorkshopBanner />
        {a ? <Programs a={a} enrolled={enrolled} /> : <p className="mb-10 text-muted-foreground">Loading your portal…</p>}
        {a && <KeepGoing a={a} enrolled={enrolled} />}
      </main>
    </div>
  );
}

function Hero({ firstName }: { firstName: string | null }) {
  const [date, setDate] = useState("");
  useEffect(() => setDate(todayLabel()), []);
  return (
    <section className="home-hero relative overflow-hidden bg-navy text-on-dark" style={{ ["--home-hero-bg" as string]: `url(${heroBg})` }}>
      <div className="relative mx-auto grid max-w-[1180px] grid-cols-1 px-[18px] md:min-h-[250px] md:grid-cols-[minmax(0,1fr)_auto] md:items-center md:gap-6 md:px-8">
        <div className="max-w-[560px] pb-2.5 pt-7 md:py-[34px]">
          <p className="mb-2.5 h-[18px] text-xs font-bold uppercase tracking-[0.14em] text-gold-light">{date}</p>
          <h1 className="mb-2.5 font-display text-[32px] font-medium leading-[1.05] md:text-[44px]">{firstName ? `Welcome back, ${firstName}` : "Welcome back"}</h1>
          <p className="text-base text-on-dark-muted">Healing takes steps, not leaps. Here&rsquo;s today&rsquo;s.</p>
        </div>
        <div className="flex w-full items-end justify-between gap-[18px] self-end md:h-[250px] md:w-auto md:justify-start">
          <div className="self-end pb-[18px] text-left md:self-center md:pb-2 md:text-right">
            <p className="font-display text-xl font-semibold leading-tight">Brad &amp; Morgan Robinson</p>
            <p className="mt-0.5 text-[13px] text-gold-light">Your guides, LMFT &amp; MA</p>
          </div>
          <div className="flex h-[170px] w-[200px] shrink-0 items-start justify-center overflow-hidden md:h-[250px] md:w-[340px]">
            <img src={GUIDES_IMG} alt="Brad and Morgan Robinson" className="-mt-[4%] block h-auto w-full" />
          </div>
        </div>
      </div>
    </section>
  );
}

function SessionBanner() {
  const { data } = useQuery({
    queryKey: ["next-session"],
    queryFn: async () => ((await supabase.rpc("my_next_session")).data?.[0] ?? null) as NextSession | null,
    refetchInterval: 60_000,
  });
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 30_000); return () => clearInterval(t); }, []);
  if (!data) return null;
  const state = joinState(data, now);
  if (state === "ended") return null;
  const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const start = new Date(data.starts_at);
  const sameDay = start.toDateString() === new Date(now).toDateString();
  const day = sameDay ? "today" : formatInTz(data.starts_at, tz, { weekday: "long", month: "short", day: "numeric" });
  const time = formatInTz(data.starts_at, tz, { hour: "numeric", minute: "2-digit", timeZoneName: "short" });
  return (
    <section aria-label="Upcoming session" data-home-session className="mb-9 flex flex-wrap items-center gap-x-6 gap-y-4 rounded-2xl border border-navy-from bg-navy px-6 py-5 text-on-dark">
      <span className="home-pulse flex h-[46px] w-[46px] shrink-0 items-center justify-center rounded-full bg-terracotta"><Video className="h-[22px] w-[22px]" aria-hidden /></span>
      <div className="min-w-0 flex-[1_1_320px]">
        <p className="mb-1 text-xs font-bold uppercase tracking-[0.14em] text-gold-light">Upcoming session</p>
        <p className="font-display text-[22px] font-medium leading-tight">Your session with {data.therapist_name ?? "your therapist"} is {day} at {time}</p>
        <p className="mt-1 text-sm text-on-dark-muted">Starts in <strong className="tabular-nums text-on-dark">{homeCountdown(start.getTime() - now)}</strong></p>
      </div>
      {state === "open" ? (
        <a href={data.join_url!} target="_blank" rel="noopener noreferrer" className={btnCta}>Join session <ArrowRight className="h-4 w-4" aria-hidden /></a>
      ) : state === "missing" ? (
        <span className="text-sm text-on-dark-muted">Your therapist will send the link</span>
      ) : (
        <span className="rounded-xl border border-on-dark-subtle px-4 py-3 text-sm text-on-dark-muted">Join link opens {JOIN_OPENS_MIN} minutes before</span>
      )}
    </section>
  );
}

function FreeCard({ img, alt, title, sub, cta, children }: { img: string; alt: string; title: string; sub: string; cta: string; children: (cls: string, body: ReactNode) => ReactNode }) {
  const cls = "grid min-h-0 grid-cols-[104px_minmax(0,1fr)] overflow-hidden rounded-2xl border border-border bg-card text-left text-foreground transition hover:border-gold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring md:min-h-32 md:grid-cols-[150px_minmax(0,1fr)]";
  const body = (
    <>
      <img src={img} alt={alt} loading="lazy" className="block h-full w-full object-cover" />
      <span className="flex min-w-0 flex-col justify-center px-5 py-[18px]">
        <span className="mb-1 font-display text-[21px] font-semibold leading-tight">{title}</span>
        <span className="text-sm text-muted-foreground">{sub}</span>
        <span className="mt-2.5 text-[13.5px] font-bold text-terracotta">{cta} &rarr;</span>
      </span>
    </>
  );
  return <>{children(cls, body)}</>;
}

function FreeRow() {
  return (
    <section className="mb-10" aria-labelledby="home-free">
      <div className="mb-3.5 flex items-baseline justify-between gap-4">
        <h2 id="home-free" className="m-0 font-display text-2xl font-medium">Free for every member</h2>
        <span className="text-xs font-bold uppercase tracking-[0.14em] text-gold-dark">Always included</span>
      </div>
      <div className="grid grid-cols-1 gap-3.5 md:grid-cols-2">
        <FreeCard img={podcastImg} alt="Headphones resting on a cream blanket" title="Podcast Library" sub="The Core 24 plus 2 bonus episodes" cta="Listen">{(c, b) => <Link to="/podcast" className={c}>{b}</Link>}</FreeCard>
        <FreeCard img={guideImg} alt="A woman reflecting by a sunlit window" title="Healing Guide" sub="Answers grounded in HBT teaching" cta="Ask a question">{(c, b) => <button type="button" className={c} onClick={() => window.dispatchEvent(new Event("hbt:open-mend"))}>{b}</button>}</FreeCard>
        <FreeCard img={toolsImg} alt="Printed guides and a notebook on a desk" title="Guides & Tools" sub="Free resources for every member" cta="Browse">{(c, b) => <Link to="/guides" className={c}>{b}</Link>}</FreeCard>
        <FreeCard img={resourcesImg} alt="Hands writing a letter at a kitchen table" title="Free Resources" sub="5 templates and 2 quizzes" cta="Open">{(c, b) => <Link to="/resources" className={c}>{b}</Link>}</FreeCard>
      </div>
    </section>
  );
}

function WorkshopBanner() {
  const { org } = useOrg();
  const w = useWorkshop().data;
  const extra = useQuery({
    queryKey: ["home-workshop-extra", org.id, w?.event.id],
    enabled: !!w?.enrolled,
    queryFn: async () => {
      const venue = await supabase.from("workshop_venue").select("name, city").eq("org_id", org.id).maybeSingle();
      return { checklist: (w!.event.prework_checklist ?? []).filter(Boolean), venue: w!.event.venue_name ? { name: w!.event.venue_name, city: venue.data?.city ?? null } : venue.data };
    },
  }).data;
  const label = <p className="mb-3 text-xs font-bold uppercase tracking-[0.14em] text-gold-light">The Live Couples Workshop &middot; Tulsa or Zoom</p>;

  if (w?.enrolled) {
    const reg = w.registration;
    const checklist = extra?.checklist ?? [];
    const venue = reg?.attendance === "in_person" && extra?.venue ? `${extra.venue.name}${extra.venue.city ? `, ${extra.venue.city}` : ""}` : null;
    return (
      <section className="mb-10" aria-label="Live Couples Workshop" data-home-workshop="enrolled">
        <div className={`grid items-center gap-7 rounded-2xl border border-navy-from bg-navy px-6 py-7 text-on-dark md:px-8 ${checklist.length ? "md:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)]" : ""}`}>
          <div>
            {label}
            <p className="mb-3 inline-flex items-center gap-2 rounded-full border border-success bg-success/25 px-3 py-1.5 text-[13px] font-bold text-on-dark"><Check className="h-3.5 w-3.5" strokeWidth={3} aria-hidden />You&rsquo;re enrolled</p>
            <h2 className="mb-2 font-display text-[30px] font-medium leading-[1.08] md:text-[34px]">{w.selected ? formatWorkshopDate(w.selected) : "Choose your weekend"}</h2>
            {w.selected && <p className="mb-5 text-[15px] text-on-dark-muted">{[attendanceLabel(reg?.attendance), venue, reg?.status === "requested" ? "Awaiting confirmation" : null].filter(Boolean).join(" · ")}</p>}
            {!w.selected && <div className="mb-5"><WorkshopDatePicker compact /></div>}
            <Link to="/workshop" className="inline-flex items-center gap-2 rounded-xl bg-card px-[22px] py-[13px] text-[15px] font-bold text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold-light">Workshop details <ArrowRight className="h-4 w-4" aria-hidden /></Link>
          </div>
          {checklist.length > 0 && (
            <div className="rounded-[14px] border border-on-dark/10 bg-on-dark/5 px-5 py-[18px]">
              <p className="mb-2.5 text-xs font-bold uppercase tracking-[0.14em] text-gold-light">Before you arrive</p>
              <ul className="flex flex-col gap-2 text-[14.5px] text-on-dark-muted">
                {checklist.map((c) => <li key={c} className="flex items-start gap-2.5"><span className="mt-[5px] h-3.5 w-3.5 shrink-0 rounded-full border-2 border-on-dark-subtle" aria-hidden />{c}</li>)}
              </ul>
            </div>
          )}
        </div>
      </section>
    );
  }
  return (
    <section className="mb-10" aria-label="Live Couples Workshop" data-home-workshop="open">
      <div className="home-ws grid items-center gap-7 rounded-2xl bg-navy px-6 py-8 text-on-dark md:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)] md:px-8" style={{ ["--home-ws-bg" as string]: `url(${WORKSHOP_IMG})` }}>
        <div>
          {label}
          <h2 className="mb-3 font-display text-[30px] font-medium leading-[1.08] md:text-4xl">{workshopHeadline(nextWorkshopDate(w?.dates))}</h2>
          <p className="mb-5 max-w-[480px] text-[15.5px] text-on-dark-muted">{nextWorkshopDate(w?.dates) ? `${workshopDays(nextWorkshopDate(w?.dates))} days with Brad & Morgan, in the room or on Zoom.` : "Live with Brad & Morgan, in the room or on Zoom."} Couples arrive at a 4 and leave at an 8.</p>
          <div className="mb-[22px] flex flex-wrap gap-2">
            {(w?.dates ?? []).slice(0, 2).map((d) => (
              <span key={d.id} className="inline-flex items-center gap-2 rounded-full border border-on-dark/20 bg-on-dark/10 px-3.5 py-2 text-[13.5px] font-semibold"><span className="h-2 w-2 rounded-full bg-gold-light" aria-hidden />{formatWorkshopDate(d)} &middot; {daysLabel(d)} &middot; {isOpen(d) ? (w?.event.formats === "virtual" ? "Virtual" : w?.event.formats === "in_person" ? "In person" : "In person or virtual") : dateBadge(d)}</span>
            ))}
            {w && w.dates.length === 0 && <span className="text-sm text-on-dark-muted">Schedule coming soon</span>}
          </div>
          <Link to="/workshop" className={btnCta}>See the workshop <ArrowRight className="h-4 w-4" aria-hidden /></Link>
        </div>
        <div className="hidden md:block" />
      </div>
    </section>
  );
}

type Access = NonNullable<ReturnType<typeof useMemberAccess>["data"]>;

/** Course rows + progress for the member, shared by Programs and the MasterClass card. */
function useCourseRows(a: Access) {
  const { org, userId } = useOrg();
  return useQuery({
    queryKey: ["home-courses", org.id, userId, [...a.courses].join()],
    queryFn: async () => {
      const [courses, mods, lessons, progress] = await Promise.all([
        supabase.from("courses").select("id, slug, title").eq("org_id", org.id).eq("status", "published").order("position"),
        supabase.from("modules").select("id, position, course_id").eq("org_id", org.id),
        supabase.from("lessons").select("*").eq("org_id", org.id).eq("status", "published"),
        supabase.from("lesson_progress").select("*").eq("org_id", org.id).eq("user_id", userId).order("last_viewed_at", { ascending: false }),
      ]);
      const prog = progress.data ?? [];
      const rows = (courses.data ?? []).map((c) => {
        const ordered = orderLessons((mods.data ?? []).filter((m) => m.course_id === c.id), (lessons.data ?? []).filter((l) => l.course_id === c.id));
        const p = courseProgress(ordered.map((l) => l.id), prog);
        const next = ordered.find((l) => !p.done.has(l.id)) ?? ordered[0];
        return { course: c, unlocked: a.courses.has(c.id), ...p, next, nextNo: next ? ordered.indexOf(next) + 1 : 0 };
      });
      const recent = prog.find((p) => a.courses.has(p.course_id));
      const unlocked = rows.filter((r) => r.unlocked);
      const cont = (recent && unlocked.find((r) => r.course.id === recent.course_id && r.percent < 100)) ?? unlocked.find((r) => r.percent < 100) ?? unlocked[0];
      return { rows, cont };
    },
  });
}

function eyebrowFor(p: Access["products"][number]) {
  return p.audience_label || (p.audience ? AUDIENCE_EYEBROW[p.audience as Audience] : "Program");
}

/** Card bullets from the program's live inclusions (admin overrides win). */
function bulletsFor(a: Access, p: Access["products"][number], names: { courses: Map<string, string>; events: Map<string, { title: string }>; collections: Map<string, string>; typed?: Map<string, string[]> }) {
  return includedBullets({
    allCourses: p.includes_all_courses,
    courses: p.includes_all_courses ? [] : a.links.pc.filter((l) => l.product_id === p.id).map((l) => names.courses.get(l.course_id) ?? "").filter(Boolean),
    groups: a.links.pev.filter((l) => l.product_id === p.id).map((l) => names.events.get(l.event_id)?.title ?? "").filter(Boolean),
    workshops: [],
    collections: a.links.pcol.filter((l) => l.product_id === p.id).map((l) => names.collections.get(l.collection_id) ?? "").filter(Boolean),
    podcast: p.includes_podcast, credits: p.session_credits, typed: names.typed?.get(p.id) ?? [],
    nested: a.links.pin.filter((l) => l.product_id === p.id).map((l) => a.products.find((x) => x.id === l.included_product_id)?.name ?? "").filter(Boolean),
  }, p.included_overrides);
}

function useCatalogNames(orgId: string) {
  return useQuery({
    queryKey: ["home-catalog-names", orgId],
    queryFn: async () => {
      const [c, e, col, psi] = await Promise.all([
        supabase.from("courses").select("id, title").eq("org_id", orgId),
        supabase.from("program_events").select("id, title").eq("org_id", orgId),
        supabase.from("download_collections").select("id, title").eq("org_id", orgId),
        supabase.from("product_session_inclusions").select("product_id, quantity, therapist_session_types(name, minutes, therapists(display_name))").eq("org_id", orgId),
      ]);
      const typed = new Map<string, string[]>();
      for (const r of (psi.data ?? []) as any[]) {
        const t = r.therapist_session_types; if (!t) continue;
        typed.set(r.product_id, [...(typed.get(r.product_id) ?? []), typedSessionsLabel(r.quantity, t.name, t.therapists?.display_name ?? "your therapist", t.minutes)]);
      }
      return {
        courses: new Map((c.data ?? []).map((x) => [x.id, x.title.replace(/Masterclass/g, "MasterClass")])),
        events: new Map((e.data ?? []).map((x) => [x.id, { title: x.title }])),
        collections: new Map((col.data ?? []).map((x) => [x.id, x.title])),
        typed,
      };
    },
  });
}

function Programs({ a, enrolled }: { a: Access; enrolled: boolean }) {
  const rows = useCourseRows(a).data;
  const { org: dashOrg } = useOrg();
  const events = useEvents(dashOrg.id).data ?? [];
  const names = useCatalogNames(dashOrg.id).data;
  const stripeOn = useStripeCheckoutEnabled(dashOrg.id);
  const sorted = a.programs;

  if (enrolled) {
    const p = a.ownedPrograms[0]!;
    const held = a.products.filter((x) => a.owned.has(x.id));
    const heldIds = new Set(held.map((x) => x.id));
    const allCourses = held.some((x) => x.includes_all_courses);
    const courseIds = new Set(allCourses ? (rows?.rows ?? []).map((r) => r.course.id) : a.links.pc.filter((l) => heldIds.has(l.product_id)).map((l) => l.course_id));
    const courses = (rows?.rows ?? []).filter((r) => courseIds.has(r.course.id));
    const done = courses.reduce((s, r) => s + r.completed, 0), total = courses.reduce((s, r) => s + r.total, 0);
    const pct = total ? Math.round((done / total) * 100) : 0;
    const evIds = new Set(a.links.pev.filter((l) => heldIds.has(l.product_id)).map((l) => l.event_id));
    const colIds = [...new Set(a.links.pcol.filter((l) => heldIds.has(l.product_id)).map((l) => l.collection_id))];
    const credits = held.reduce((s, x) => s + x.session_credits, 0);
    const items = [
      ...events.filter((e) => evIds.has(e.id)).map((e) => ({ name: e.title, status: e.next_starts_at && new Date(e.next_starts_at) > new Date() ? new Date(e.next_starts_at).toLocaleDateString("en-US", { month: "short", day: "numeric" }) : e.schedule_text || "Schedule coming soon" })),
      ...courses.map((r) => ({ name: r.course.title.replace(/Masterclass/g, "MasterClass"), status: r.total === 0 ? "Coming soon" : r.completed ? `${r.completed} of ${r.total}` : "Not started" })),
      ...(credits > 0 ? [{ name: `${credits} 1-on-1 session${credits === 1 ? "" : "s"}`, status: "Included" }] : []),
      ...colIds.map((id) => ({ name: names?.collections.get(id) ?? "Guides & Tools", status: "Unlocked" })),
      ...(held.some((x) => x.includes_podcast) ? [{ name: "Podcast Library", status: "Unlocked" }] : []),
    ];
    const continueTo = rows?.cont?.next;
    return (
      <section id="programs" className="mb-10 scroll-mt-24" aria-labelledby="home-program" data-home-programs="enrolled">
        <h2 id="home-program" className="mb-3.5 font-display text-2xl font-medium">Your program{a.ownedPrograms.length > 1 ? "s" : ""}</h2>
        <div className="grid gap-6 rounded-2xl border border-border bg-card p-6 md:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)]">
          <div>
            <p className={`${eyebrow} mb-2`}>{eyebrowFor(p)} &middot; Active</p>
            <p className="mb-3.5 font-display text-[26px] font-semibold leading-tight">{a.ownedPrograms.map((x) => x.name).join(" + ")}</p>
            <div className="mb-1.5 flex justify-between text-[13.5px] text-muted-foreground"><span>Overall progress</span><strong className="text-foreground">{pct}%</strong></div>
            <Bar pct={pct} label="Overall program progress" />
            {continueTo && rows?.cont ? (
              <Link to="/masterclass/$courseSlug/l/$lessonId" params={{ courseSlug: rows.cont.course.slug, lessonId: continueTo.id }} className={btnNavy}>Continue program <ArrowRight className="h-4 w-4" aria-hidden /></Link>
            ) : <Link to="/masterclass" className={btnNavy}>Open MasterClass <ArrowRight className="h-4 w-4" aria-hidden /></Link>}
          </div>
          <ul className="flex flex-col gap-2.5 text-[14.5px] text-foreground/85" data-program-inclusions>
            {items.length === 0 && names && bulletsFor(a, p, names).map((i) => <li key={i} className="flex items-center gap-2.5"><Check className="h-4 w-4 shrink-0 text-success" strokeWidth={2.5} aria-hidden />{i}</li>)}
            {items.map((i) => <li key={i.name} className="flex items-center gap-2.5"><Check className="h-4 w-4 shrink-0 text-success" strokeWidth={2.5} aria-hidden /><span className="min-w-0">{i.name}</span><span className="ml-auto shrink-0 text-[12.5px] font-bold text-gold-dark">{i.status}</span></li>)}
          </ul>
        </div>
      </section>
    );
  }

  return (
    <section id="programs" className="mb-10 scroll-mt-24" aria-labelledby="home-programs" data-home-programs="new">
      <div className="mb-1.5 flex items-baseline justify-between gap-4">
        <h2 id="home-programs" className="m-0 font-display text-2xl font-medium">Programs</h2>
        <a href={PROGRAMS_URL} target="_blank" rel="noopener noreferrer" className="text-sm font-bold text-terracotta-hover hover:text-foreground">Compare all &rarr;</a>
      </div>
      <p className="mb-4 text-[15px] text-muted-foreground">Pick the path that fits your role in the healing. A free discovery call helps you choose.</p>
      <div className="grid grid-cols-1 gap-3.5 md:grid-cols-3">
        {sorted.map((p) => {
          const featured = p.most_chosen;
          const canBuy = !!p.price_cents && stripeOn && p.cta_type !== "discovery";
          const showCall = p.cta_type !== "stripe" || !canBuy;
          const plans = programPlans(p).filter((x) => x.installments > 1);
          return (
            <div key={p.id} className={`relative ${card} ${featured ? "border-2 border-gold" : ""}`} data-program={p.slug}>
              {featured && <span className="absolute -top-[11px] left-5 z-10 rounded-full bg-terracotta px-2.5 py-1 text-[11px] font-bold uppercase tracking-[0.12em] text-on-dark">Most chosen</span>}
              {p.image_url && <img src={p.image_url} alt="" loading="lazy" className="-mx-[22px] -mt-[22px] mb-4 aspect-[16/9] w-[calc(100%+44px)] max-w-none rounded-t-2xl object-cover" />}
              <div className="mb-3 flex items-start justify-between gap-2.5">
                <span className={eyebrow}>{eyebrowFor(p)}</span>
                <span className="inline-flex items-center gap-1 rounded-full bg-background px-2.5 py-1 text-xs font-bold text-muted-foreground"><Lock className="h-3 w-3" aria-hidden />Unlock</span>
              </div>
              <h3 className="mb-1 font-display text-[22px] font-semibold leading-tight">{p.name}</h3>
              {(p.price_cents || p.price_text) && (
                <p className="mb-1 text-[15px] font-bold text-foreground">
                  {p.price_cents ? formatDollars(p.price_cents) : p.price_text}
                  {p.compare_at_cents ? <span className="ml-2 text-sm font-normal text-muted-foreground line-through">{formatDollars(p.compare_at_cents)}</span> : null}
                </p>
              )}
              {plans.length > 0 && <p className="mb-1 text-[13px] text-muted-foreground">or {plans.map((x) => `${x.installments} payments of ${formatDollars(x.amount)}`).join(", ")}</p>}
              <ul className="mb-[18px] mt-2.5 flex flex-col gap-2 text-sm text-foreground/85">
                {names && bulletsFor(a, p, names).map((i) => <li key={i} className="flex gap-2"><Check className="mt-[3px] h-[15px] w-[15px] shrink-0 text-terracotta" strokeWidth={2.5} aria-hidden />{i}</li>)}
              </ul>
              <div className="mt-auto flex flex-col gap-2">
                {canBuy ? <EnrollNowButton slug={p.slug} plans={programPlans(p)} className={featured ? btnNavy : btnLine} /> : null}
                {showCall && <a href={DISCOVERY_CALL_URL} target="_blank" rel="noopener noreferrer" className={canBuy ? "text-center text-sm font-bold text-terracotta-hover hover:text-foreground" : featured ? btnNavy : btnLine}>Book a discovery call</a>}
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}

function Bar({ pct, label }: { pct: number; label: string }) {
  return <div role="progressbar" aria-label={label} aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} className="mb-[18px] h-2 overflow-hidden rounded-full bg-border"><div className="h-full rounded-full bg-terracotta" style={{ width: `${pct}%` }} /></div>;
}

function KeepGoing({ a, enrolled }: { a: Access; enrolled: boolean }) {
  const { org } = useOrg();
  const credits = useCredits(org.id);
  const groups = useCreditsByTherapist(org.id).data ?? [];
  const rows = useCourseRows(a).data;
  const events = upcomingEvents(useEvents(org.id).data ?? []);
  const cont = rows?.cont;
  const contThumbs = useLessonThumbs(enrolled && cont?.next ? [cont.next] : []);
  const hasCredits = credits.credits > 0;
  const [g, gNext] = events;
  const gDate = g?.next_starts_at && new Date(g.next_starts_at) > new Date() ? new Date(g.next_starts_at) : null;
  const whenOf = (e: typeof g) => (e?.next_starts_at && new Date(e.next_starts_at) > new Date() ? new Date(e.next_starts_at).toLocaleString("en-US", { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit", timeZoneName: "short" }) : e?.schedule_text || "Schedule coming soon");
  const gUnlocked = !!g && a.events.has(g.id);
  const gcal = g && gDate ? `https://calendar.google.com/calendar/render?action=TEMPLATE&text=${encodeURIComponent(g.title)}&dates=${gDate.toISOString().replace(/[-:]|\.\d{3}/g, "")}/${new Date(gDate.getTime() + 3600e3).toISOString().replace(/[-:]|\.\d{3}/g, "")}` : null;

  return (
    <section aria-labelledby="home-keep">
      <h2 id="home-keep" className="mb-3.5 font-display text-2xl font-medium">Keep going</h2>
      <div className="grid grid-cols-1 gap-3.5 md:grid-cols-3">
        <div className={card} data-home-card="masterclass">
          <p className={`${eyebrow} mb-2.5`}>MasterClass</p>
          {enrolled && cont ? (
            <>
              {cont.next && <LessonThumb url={contThumbs[cont.next.id]} number={cont.nextNo} title={cont.next.title} className="mb-3 w-full" />}
              <p className="mb-1 text-[13.5px] text-muted-foreground">{cont.completed ? "Continue where you left off" : "Start here"}</p>
              <p className="mb-0.5 font-display text-[21px] font-semibold leading-tight">{cont.course.title.replace(/Masterclass/g, "MasterClass")}</p>
              {cont.next ? <p className="mb-3.5 text-[14.5px] text-foreground/85">Lesson {cont.nextNo} &middot; {cont.next.title}</p> : <p className="mb-3.5 text-[14.5px] text-muted-foreground">Lessons coming soon</p>}
              <div className="mb-1.5 flex justify-between text-[13px] text-muted-foreground"><span>{cont.completed} of {cont.total} lessons</span><strong className="text-foreground">{cont.percent}%</strong></div>
              <Bar pct={cont.percent} label="MasterClass progress" />
              {cont.next ? <Link to="/masterclass/$courseSlug/l/$lessonId" params={{ courseSlug: cont.course.slug, lessonId: cont.next.id }} className={`mt-auto ${btnNavy}`}>{cont.completed ? "Resume lesson" : "Start lesson"} <ArrowRight className="h-4 w-4" aria-hidden /></Link> : <Link to="/masterclass" className={`mt-auto ${btnLine}`}>Open MasterClass</Link>}
            </>
          ) : (
            <>
              <p className="mb-1.5 font-display text-[21px] font-semibold leading-tight">Your lessons will live here</p>
              <p className="mb-4 text-[14.5px] text-muted-foreground">Short, step-by-step video lessons from Brad. Included with every program.</p>
              <p className="mb-4 flex items-center gap-2.5 rounded-xl bg-background px-3.5 py-3 text-[13.5px] text-foreground/85"><Lock className="h-4 w-4 shrink-0 text-gold-dark" aria-hidden />Included with every program</p>
              <Link to="/masterclass" className={`mt-auto ${btnLine}`}>Explore MasterClass</Link>
            </>
          )}
        </div>

        <div className={card} data-home-card="sessions">
          <p className={`${eyebrow} mb-2.5`}>1 on 1 Sessions</p>
          <p className="mb-1 flex items-baseline gap-2"><span className="font-display text-[40px] font-semibold leading-none" data-credits={credits.credits}>{credits.credits}</span><span className="text-[15px] text-muted-foreground">{creditsWord(credits.credits)}</span></p>
          {groups.length > 0 ? (
            <ul className="mb-[18px] space-y-0.5 text-[14.5px] text-foreground/85" data-credit-groups>{groups.map((g) => <li key={`${g.therapist_id ?? "any"}:${g.session_type_id ?? ""}`}>{creditGroupLabel(g)}</li>)}</ul>
          ) : <p className="mb-[18px] text-[14.5px] text-muted-foreground">{creditsHint(credits.credits)}</p>}
          <div className="mt-auto flex flex-col gap-2 md:flex-row">
            {hasCredits ? (
              <>
                <Link to="/sessions" className={`flex-1 ${btnNavy}`}>Book a session</Link>
                <GetCreditsButton variant="outline" className="h-auto flex-1 rounded-xl border-[1.5px] border-input py-3 text-[14.5px] font-bold" />
              </>
            ) : (
              <>
                <GetCreditsButton className="h-auto flex-1 rounded-xl py-3 text-[14.5px] font-bold" />
                <a href={DISCOVERY_CALL_URL} target="_blank" rel="noopener noreferrer" className={`flex-1 ${btnLine}`}>Book a free call</a>
              </>
            )}
          </div>
        </div>

        <div className={card} data-home-card="groups">
          <p className={`${eyebrow} mb-2.5`}>Support Groups &amp; Events</p>
          {g ? (
            <div className="mb-3.5 flex items-start gap-3.5">
              <div className={`w-[52px] shrink-0 rounded-xl py-[7px] text-center ${gUnlocked ? "bg-navy text-on-dark" : "bg-background text-foreground"}`} aria-hidden>
                <p className={`text-[10.5px] font-bold tracking-[0.1em] ${gUnlocked ? "text-gold-light" : "text-gold-dark"}`}>{gDate ? gDate.toLocaleDateString("en-US", { month: "short" }).toUpperCase() : "TBA"}</p>
                <p className="font-display text-2xl font-semibold leading-none">{gDate ? gDate.getDate() : "–"}</p>
              </div>
              <div><p className="mb-0.5 font-display text-xl font-semibold leading-tight">{g.title}</p><p className="text-sm text-muted-foreground">{[whenOf(g), g.format].filter(Boolean).join(" · ")}</p></div>
            </div>
          ) : <p className="mb-3.5 text-[14.5px] text-muted-foreground">Schedule coming soon</p>}
          {gUnlocked ? (
            <>
              {gNext && <p className="mb-4 text-[13.5px] text-muted-foreground">Next: {gNext.title} &middot; {whenOf(gNext)}</p>}
              {gcal ? <a href={gcal} target="_blank" rel="noopener noreferrer" className={`mt-auto ${btnLine}`}>Add to calendar</a> : <Link to="/support-groups" className={`mt-auto ${btnLine}`}>View support groups</Link>}
            </>
          ) : (
            <>
              <p className="mb-4 flex items-center gap-2.5 rounded-xl bg-background px-3.5 py-3 text-[13.5px] text-foreground/85"><Lock className="h-4 w-4 shrink-0 text-gold-dark" aria-hidden />Groups come with every program</p>
              <Link to="/support-groups" className={`mt-auto ${btnLine}`}>See how groups work</Link>
            </>
          )}
        </div>
      </div>
    </section>
  );
}
