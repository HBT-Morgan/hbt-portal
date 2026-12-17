import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useOrg } from "@/lib/portal";
import { dollars, useStripeCheckoutEnabled } from "@/lib/credits";
import { Laptop, Users as UsersIcon, Coffee, Waves, Wifi, Wine } from "lucide-react";
import type { ReactNode } from "react";
import { Check, MapPin, Play } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { WorkshopEnroll } from "@/components/portal/WorkshopEnroll";
import { dateBadge, isOpen, useWorkshop, formatWorkshopDate, WorkshopDatePicker, nextWorkshopDate, workshopHeadline, type WorkshopDate } from "@/components/portal/WorkshopCallout";
import { daysLabel, dayNames, daySpan, hoursLabel, workshopDays, RECORDED_VERSION_COPY, SMALL_GROUPS_COPY } from "@/lib/workshop";
import { DISCOVERY_CALL_URL, WORKSHOP_BOOKING_URL, WORKSHOP_HERO_URL, WORKSHOP_HOTEL_URL } from "@/lib/hbt";

export const Route = createFileRoute("/_authenticated/_portal/workshop")({
  head: () => ({ meta: [
    { title: "Live Couples Workshop | Healing Broken Trust Portal" },
    { name: "description", content: "A structured, step-by-step weekend for couples rebuilding after betrayal, live in Tulsa or on Zoom." },
    { property: "og:title", content: "Live Couples Workshop | Healing Broken Trust Portal" },
    { property: "og:description", content: "A live couples workshop in Tulsa or on Zoom, led by Brad Robinson, LMFT." },
    { property: "og:type", content: "website" },
    { property: "og:image", content: WORKSHOP_HERO_URL },
    { name: "twitter:card", content: "summary_large_image" },
    { name: "twitter:image", content: WORKSHOP_HERO_URL },
  ] }),
  component: WorkshopPage,
});

const attendLine = (f: string | null | undefined) => f === "virtual" ? "Live on Zoom" : f === "in_person" ? "In person" : "In person or live on Zoom";
const facts = (next: WorkshopDate | null, venue: string | null) => [
  venue ?? "Stoney Creek Hotel · Broken Arrow, OK (Tulsa area)",
  next ? `${daysLabel(next)} · ${daySpan(next)} · ${hoursLabel(next)}` : "Dates and times announced soon",
  "Attend live on Zoom if you can't travel · Follow-along pre-recorded version included",
  "98% of couples say it greatly helped them",
];

const included = [
  ["The Live Workshop", `Direct instruction from Brad Robinson, LMFT, in person or on Zoom. ${RECORDED_VERSION_COPY}`, "Valued at $4,700"],
  ["Betrayed & Unfaithful MasterClasses", "Two stand-alone 6-module courses, one for each of you. Yours the moment you enroll.", "Valued at $1,350"],
  ["A Year of Weekly Small Groups", `${SMALL_GROUPS_COPY} Optional, but most find them invaluable.`, "Valued at $4,800"],
  ["Workbook, Exercises & Journal Pages", "The Couples Workshop Workbook (printed if you attend in person), conversation starters, the 104 questions for growing closer, and journal pages.", "Valued at $150"],
];

const faqs = [
  ["What happens after I enroll?", "You get immediate access to the online program and MasterClasses. Our team walks you through the member's area, reserves your seat, adds your spouse, and schedules coaching if you'd like it."],
  ["What if I can't find a babysitter?", `We know how that is. Attend live on Zoom from home. ${RECORDED_VERSION_COPY} You'll still get the workbook, MasterClasses, and small groups.`],
  ["Should we rent a car or Uber?", "Uber is available in Tulsa, but most people have a car. We recommend renting one."],
  ["How does this compare to marriage counseling?", "40% of people say marriage counseling made their marriage worse. The problem with almost all of it is that it neglects the wound and rushes to improve communication without addressing the trauma between the couple and the new negative identities infidelity creates. Betrayal is the biggest wound most people have ever experienced, it can't be glossed over, and both partners need to know how to address it. That's why most marriage counseling fails, and why we start there."],
  ["Will this work for us?", "Self-doubt is normal when a marriage is in crisis, and you've probably tried other things. Our approach is trauma-informed and blended with the best couples research, nobody else is merging those two fields. Our results speak for themselves."],
];

function WorkshopPage() {
  const workshop = useWorkshop();
  const data = workshop.data;
  const [booking, setBooking] = useState(false);
  const next = nextWorkshopDate(data?.dates);
  const stripeOn = useStripeCheckoutEnabled(useOrg().org.id);
  return (
    <main>
      <section className="relative min-h-[620px] overflow-hidden bg-navy text-on-dark">
        <img src={WORKSHOP_HERO_URL} alt="Stoney Creek Hotel in Broken Arrow, Oklahoma" className="absolute inset-0 h-full w-full object-cover" />
        <div className="absolute inset-0 bg-navy/80" />
        <div className="relative mx-auto flex min-h-[620px] max-w-6xl flex-col justify-center px-4 py-16 sm:px-6">
          <p className="text-xs font-semibold uppercase tracking-[0.2em] text-gold">The Live Couples Workshop · Tulsa or Zoom</p>
          <h1 className="mt-4 max-w-4xl font-display text-5xl leading-tight sm:text-7xl">{workshopHeadline(next)}</h1>
          <p className="mt-5 max-w-3xl text-lg leading-relaxed text-on-dark-muted">A structured, step-by-step weekend for couples who are underwater and need someone to show them which way is up, led in person by Brad Robinson, LMFT.</p>
          <ul className="mt-8 grid max-w-4xl gap-3 sm:grid-cols-2">{facts(next, data?.event.venue_name ? [data.event.venue_name, data.event.venue_address].filter(Boolean).join(" · ") : null).map((fact, i) => <li key={fact} className="flex gap-2 text-sm text-on-dark-muted">{i < 2 ? <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-gold" /> : <Check className="mt-0.5 h-4 w-4 shrink-0 text-gold" />}{fact}</li>)}</ul>
        </div>
      </section>

      <AttendYourWay />

      <section className="mx-auto max-w-6xl px-4 py-16 sm:px-6">
        <div className="rounded-2xl border bg-card p-6 shadow-sm sm:p-9">
          <p className="text-xs font-semibold uppercase tracking-[0.2em] text-gold-dark">Next Workshops</p>
          <h2 className="mt-2 font-display text-4xl">Pick Your Weekend</h2>
          <p className="mt-2 text-muted-foreground">Choose an open weekend to register.</p>
          <div className="mt-7 grid gap-4 sm:grid-cols-2">{(data?.dates ?? []).map((date) => <div key={date.id} className="flex items-center justify-between rounded-xl border p-5"><div><p className="font-display text-2xl">{formatWorkshopDate(date)}</p><p className="mt-1 text-sm text-muted-foreground">{daysLabel(date)} · {daySpan(date)} · {hoursLabel(date)}</p><p className="text-sm text-muted-foreground">{attendLine(data?.event.formats)}</p></div><span className={`rounded-full px-3 py-1 text-sm font-semibold ${isOpen(date) ? "bg-success/10 text-success" : "bg-muted text-muted-foreground"}`}>{dateBadge(date)}</span></div>)}</div>
          {data?.enrolled || (data?.registration?.status === "confirmed" && data.registration.purchase_id) ? <div className="mt-7 rounded-xl bg-accent p-5"><p className="font-semibold">{data?.enrolled ? "You're enrolled in the Couple Program." : "You're enrolled in the Live Couples Workshop."}</p><WorkshopDatePicker /></div> : data && stripeOn ? <WorkshopEnroll ev={data.event} dates={data.dates} onQuestions={() => setBooking(true)} /> : <div className="mt-7">{(data?.event.price_full_cents ?? data?.programPrice) ? <p className="font-display text-3xl">{dollars((data!.event.price_full_cents ?? data!.programPrice)!)} <span className="font-sans text-sm text-muted-foreground">per couple · or 2 &amp; 3-pay plans</span></p> : null}<div className="mt-4 flex flex-wrap gap-3">{data?.dates.some(isOpen) ? <Button asChild className="bg-cta text-on-dark hover:bg-cta-hover"><a href={data.purchaseUrl || DISCOVERY_CALL_URL} target="_blank" rel="noopener noreferrer">Enroll in the Workshop →</a></Button> : <Button disabled className="bg-cta text-on-dark">Registration closed</Button>}<Button variant="outline" onClick={() => setBooking(true)}>Have questions? Book a free call →</Button></div></div>}
        </div>
      </section>

      <Stats next={next} />
      <CopySection eyebrow="Why This Works" title="The Couples Who Find Their Way Here Are Tired of Trying">
        <p>They've done therapy. They've read the books. Some have been separated for months; others haven't spoken a full sentence without arguing in weeks. What no one has shown them is what actually works in the aftershocks of infidelity, or how to navigate it without getting lost in it.</p>
        <p>The betrayed partner shows up shattered. The other shows up ashamed, confused, or quietly defensive. For the betrayed, this is often the first time their pain is taken seriously, not explained away, just seen for what it is. For the unfaithful partner, it's the first time they're shown how to take responsibility that heals, how to become steady and present without drowning in shame.</p>
        <p>That's where this program begins. With structure. Not just advice, but a step-by-step process. When you stop throwing couples into the deep end and start giving them the right tools, they begin to rise. They stop reacting. They start understanding their internal alarm system, why a simple question can feel like an attack, why conversations spiral or stall.</p>
        <p>Together, they begin to talk differently. Not longer. Not louder. With clarity, honesty, and containment. And slowly they see what most never do: the affair wasn't the end of the story. It was the breaking point that made space for a breakthrough.</p>
      </CopySection>

      <section className="bg-card py-16"><div className="mx-auto max-w-6xl px-4 sm:px-6"><p className="eyebrow">Who It's For</p><h2 className="mt-2 font-display text-4xl">For Committed Couples, and Reluctant Ones</h2><div className="mt-8 grid gap-8 md:grid-cols-2"><Checklist title="You'll get the most from this if…" items={["Trust was broken by an affair, emotional betrayal, or secrecy", "You both want to heal but every conversation reopens the wound", "You've tried counseling and left without a plan", "One of you is unsure, reluctant partners are welcome", "You're ready to do structured work together, not just talk"]} /><Checklist title="What you'll walk away with" items={["Language for what's happening between you, and why", "A way to stop re-triggering each other, on both sides", "Tools to talk with clarity and containment instead of spiraling", "A clear roadmap and realistic homework for when you get home", "A weekly group so progress doesn't stall after the weekend"]} /></div></div></section>

      <section className="mx-auto max-w-6xl px-4 py-16 sm:px-6"><p className="eyebrow">What's Included</p><h2 className="mt-2 font-display text-4xl">Everything You Need Before, During &amp; After</h2><p className="mt-3 max-w-2xl text-muted-foreground">Enrollment unlocks the online program immediately, so you can start healing before the live weekend.</p><div className="mt-8 grid gap-5 md:grid-cols-2">{included.map(([title, text, value], i) => <div key={title} className="rounded-2xl border bg-card p-6"><span className="font-display text-3xl text-gold-dark">0{i + 1}</span><h3 className="mt-3 font-display text-2xl">{title}</h3><p className="mt-2 text-sm leading-relaxed text-muted-foreground">{text}</p><p className="mt-4 text-sm font-semibold text-primary">{value}</p></div>)}</div></section>

      <Venue next={next} ev={data?.event ?? null} />

      <section className="mx-auto max-w-6xl px-4 py-16 sm:px-6"><p className="eyebrow">Meet Your Hosts</p><h2 className="mt-2 font-display text-4xl">Brad &amp; Morgan Robinson</h2><p className="mt-5 max-w-4xl text-lg leading-relaxed text-muted-foreground">Brad is a Licensed Marriage and Family Therapist and TEDx speaker who has personally walked thousands of couples through the aftermath of infidelity. Morgan is a trauma-informed coach with a master's in counseling and the producer behind a podcast with over 4 million downloads. They founded Healing Broken Trust in 2011 because couples needed more than therapy alone, they needed a complete, step-by-step path. Brad leads every workshop in person.</p><div className="mt-6 flex flex-wrap gap-2">{["Licensed MFT", "TEDx Speaker", "Trauma-Informed", "Since 2011", "9,000+ Couples"].map((x) => <span key={x} className="rounded-full border px-3 py-1.5 text-sm">{x}</span>)}</div></section>

      <section className="bg-card py-16"><div className="mx-auto max-w-6xl px-4 sm:px-6"><p className="eyebrow">From the Workshop</p><h2 className="mt-2 font-display text-4xl">Couples Who Almost Didn't Come</h2><div className="mt-8 grid gap-6 md:grid-cols-2"><VideoEmbed title="Ken & Gretchen" src="https://player.vimeo.com/video/811012350" /><VideoEmbed title="Myles & Jenna" src="https://player.vimeo.com/video/873895788?h=6842b57d9c" /></div><div className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">{["We've had the best conversations we've ever had since coming.", "If we didn't go we wouldn't be together today.", "At the workshop you feel so safe.", "Finally we're on the right path."].map((q) => <blockquote key={q} className="rounded-xl border bg-background p-5"><p className="font-display text-xl">“{q}”</p><footer className="mt-4 text-xs font-semibold uppercase tracking-wider text-muted-foreground">Workshop Couple</footer></blockquote>)}</div></div></section>

      <section className="mx-auto max-w-3xl px-4 py-16 sm:px-6"><p className="eyebrow">FAQ</p><h2 className="mt-2 font-display text-4xl">Before You Enroll</h2><div className="mt-7 divide-y border-y">{faqs.map(([q, a]) => <details key={q} className="group py-5"><summary className="cursor-pointer list-none pr-8 font-semibold">{q}</summary><p className="mt-3 text-sm leading-relaxed text-muted-foreground">{a}</p></details>)}</div></section>

      <Dialog open={booking} onOpenChange={setBooking}><DialogContent className="max-w-3xl"><DialogHeader><DialogTitle>Book a free call</DialogTitle></DialogHeader>{booking && <iframe title="Book a free discovery call" src={WORKSHOP_BOOKING_URL} className="h-[70vh] w-full rounded-lg border" loading="lazy" />}</DialogContent></Dialog>
    </main>
  );
}

function CopySection({ eyebrow, title, children }: { eyebrow: string; title: string; children: ReactNode }) { return <section className="mx-auto max-w-4xl px-4 py-16 sm:px-6"><p className="eyebrow">{eyebrow}</p><h2 className="mt-2 font-display text-4xl">{title}</h2><div className="mt-7 space-y-5 text-base leading-relaxed text-muted-foreground">{children}</div></section>; }
function Checklist({ title, items }: { title: string; items: string[] }) { return <div><h3 className="font-display text-2xl">{title}</h3><ul className="mt-5 space-y-3">{items.map((x) => <li key={x} className="flex gap-3 text-sm text-muted-foreground"><Check className="mt-0.5 h-4 w-4 shrink-0 text-terracotta" />{x}</li>)}</ul></div>; }
function VideoEmbed({ title, src }: { title: string; src: string }) { const [play, setPlay] = useState(false); return <div><div className="aspect-video overflow-hidden rounded-xl bg-navy">{play ? <iframe title={title} src={src} className="h-full w-full" allow="autoplay; fullscreen; picture-in-picture" allowFullScreen loading="lazy" /> : <button onClick={() => setPlay(true)} className="flex h-full w-full flex-col items-center justify-center text-on-dark" aria-label={`Play ${title}`}><span className="flex h-14 w-14 items-center justify-center rounded-full bg-terracotta"><Play className="h-6 w-6 fill-current" /></span><span className="mt-3 font-semibold">Play {title}</span></button>}</div></div>; }
function Stats({ next }: { next: WorkshopDate | null }) { const ref = useRef<HTMLDivElement>(null); const [shown, setShown] = useState(false); useEffect(() => { const node = ref.current; if (!node) return; const obs = new IntersectionObserver(([entry]) => { if (entry?.isIntersecting) setShown(true); }, { threshold: .25 }); obs.observe(node); return () => obs.disconnect(); }, []); const stats = [["4 → 8", "average relationship rating after the weekend (out of 10)"], ["98%", "of couples say the workshop greatly helped them"], ["100%", "said they'd recommend it at the end of the workshop"], [next ? `${workshopDays(next)} Days` : "Live", "with Brad, in Tulsa or on Zoom"]]; return <section ref={ref} className="bg-accent"><div className="mx-auto grid max-w-6xl divide-y px-4 py-10 sm:grid-cols-2 sm:divide-x sm:divide-y-0 sm:px-6 lg:grid-cols-4">{stats.map(([n, l]) => <div key={n} className="px-5 py-5 text-center"><p className="font-display text-4xl text-primary">{shown ? n : "-"}</p><p className="mt-2 text-sm text-muted-foreground">{l}</p></div>)}</div></section>; }
type GalleryItem = { caption: string; url: string };
const amenityIcon = [Coffee, Waves, Wifi, Wine];

function AttendYourWay() {
  const cards = [
    { icon: UsersIcon, title: "In person", place: "Stoney Creek Hotel, Broken Arrow, OK", text: "Join Brad in the room in the Tulsa area." },
    { icon: Laptop, title: "Live on Zoom", place: "From home", text: "Take part live from wherever you are." },
  ];
  return (
    <section className="mx-auto max-w-6xl px-4 pt-16 sm:px-6">
      <p className="eyebrow">Attend Your Way</p>
      <h2 className="mt-2 font-display text-4xl">In person or virtual, every workshop, both ways</h2>
      <div className="mt-8 grid gap-5 md:grid-cols-2">
        {cards.map((c) => (
          <div key={c.title} className="rounded-2xl border bg-card p-6">
            <c.icon className="h-7 w-7 text-terracotta" />
            <h3 className="mt-3 font-display text-2xl">{c.title}</h3>
            <p className="text-sm font-semibold text-primary">{c.place}</p>
            <p className="mt-2 text-sm text-muted-foreground">{c.text}</p>
            <p className="mt-4 text-sm text-muted-foreground">Includes the follow-along, pre-recorded version, workbook, MasterClasses and small groups.</p>
          </div>
        ))}
      </div>
    </section>
  );
}

function Venue({ next, ev }: { next: WorkshopDate | null; ev: { venue_name: string | null; venue_address: string | null; venue_map_url: string | null; venue_hotel_url: string | null } | null }) {
  const { org } = useOrg();
  const { data: v } = useQuery({ queryKey: ["workshop-venue", org.id], queryFn: async () => (await supabase.from("workshop_venue").select("*").eq("org_id", org.id).maybeSingle()).data });
  const name = ev?.venue_name || v?.name || "Stoney Creek Hotel";
  const address = ev?.venue_address || v?.address || "200 W Albany St, Broken Arrow, OK 74012";
  const booking = ev?.venue_hotel_url || v?.booking_url || WORKSHOP_HOTEL_URL;
  const mapUrl = ev?.venue_map_url || v?.map_url;
  const gallery = (Array.isArray(v?.gallery) ? v!.gallery : []) as GalleryItem[];
  const amenities = v?.amenities?.length ? v.amenities : ["Free hot breakfast", "Indoor/outdoor pool", "Free Wi-Fi", "In-house bar"];
  return (
    <section className="bg-navy py-16 text-on-dark">
      <div className="mx-auto max-w-6xl px-4 sm:px-6">
        <p className="text-xs font-semibold uppercase tracking-[0.2em] text-gold">Weekend Details</p>
        <h2 className="mt-2 font-display text-4xl">Book a Room at {name.replace(/ Hotel$/, "")}</h2>
        <div className="mt-6 grid gap-10 md:grid-cols-2">
          <div>
            <p className="text-on-dark-muted">{name}<br />{address}</p>
            {mapUrl && <a href={mapUrl} target="_blank" rel="noopener noreferrer" className="mt-2 inline-flex items-center gap-1 text-sm text-gold underline"><MapPin className="h-4 w-4" />Open in Maps</a>}
            <ul className="mt-5 grid grid-cols-2 gap-3 text-sm text-on-dark-muted">{amenities.map((a, i) => { const I = amenityIcon[i % 4]!; return <li key={a} className="flex items-center gap-2"><I className="h-4 w-4 text-gold" />{a}</li>; })}</ul>
            <Button asChild className="mt-6 bg-cta text-on-dark hover:bg-cta-hover"><a href={booking} target="_blank" rel="noopener noreferrer">Book a Room at {name.replace(/ Hotel$/, "")}</a></Button>
          </div>
          <div>
            <ul className="space-y-3 text-on-dark-muted">{next ? <><li><strong className="text-on-dark">Day before</strong> · arrive in the afternoon</li>{dayNames(next).map((n) => <li key={n}><strong className="text-on-dark">{n}</strong> · {hoursLabel(next)}</li>)}</> : <li>Schedule announced soon</li>}</ul>
            <p className="mt-6 border-l-2 border-gold pl-4 text-sm text-on-dark-muted">{v?.note || "Lodging and meals are not included."} Can't travel? Attend live via Zoom. The follow-along, pre-recorded version is included either way.</p>
          </div>
        </div>
        {gallery.length > 0 && (
          <div className="mt-10 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {gallery.map((g) => (
              <figure key={g.url} className="overflow-hidden rounded-2xl bg-navy-deep">
                <img src={g.url} alt={g.caption} loading="lazy" className="aspect-[3/2] w-full object-cover" />
                <figcaption className="px-3 py-2 text-sm text-on-dark-muted">{g.caption}</figcaption>
              </figure>
            ))}
          </div>
        )}
      </div>
    </section>
  );
}
