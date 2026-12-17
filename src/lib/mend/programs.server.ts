// Builds the always-current "Programs & portal" knowledge source from real portal data only.
// Never includes event join links, member data, or anything not already shown to members.
import { indexSource } from "@/lib/mend/index.server";
import { daysLabel, daySpan, hoursLabel } from "@/lib/workshop";

export const PROGRAMS_SOURCE_TITLE = "Programs & portal";

const money = (cents: number) => `$${(cents / 100).toLocaleString("en-US", { maximumFractionDigits: 0 })}`;

export async function buildProgramsText(admin: any, orgId: string) {
  const today = new Date().toISOString().slice(0, 10);
  const [products, events, dates, courses, pricing, venue, support] = await Promise.all([
    admin.from("products").select("name, slug, description, price_text, price_cents, pay2_cents, pay3_cents, included_overrides").eq("org_id", orgId).eq("status", "live").neq("slug", "therapy-session").order("position"),
    admin.from("program_events").select("id, title, kind, format, formats, description, schedule_text, location, venue_name, venue_address, price_full_cents, installment_2_cents, installment_3_cents, program_only").eq("org_id", orgId).eq("published", true).order("position"),
    admin.from("event_dates").select("event_id, starts_on, ends_on, status, sold_out, days, start_time, end_time, timezone").eq("org_id", orgId).neq("status", "cancelled").gte("ends_on", today).order("starts_on"),
    admin.from("courses").select("title, description").eq("org_id", orgId).eq("status", "published").order("position"),
    admin.from("therapist_session_types").select("name, minutes, price_cents, price_confirmed, bundle_sizes, bundle_discount_pct, sold_separately, therapists!inner(display_name, title, active, is_mock)").eq("org_id", orgId).eq("active", true).eq("sold_separately", true).eq("price_confirmed", true).eq("therapists.active", true).eq("therapists.is_mock", false).not("price_cents", "is", null).order("sort"),
    admin.from("workshop_venue").select("name, address, amenities, note").eq("org_id", orgId).maybeSingle(),
    admin.from("support_contact").select("discovery_label, email, phone, hours").eq("org_id", orgId).maybeSingle(),
  ]);
  const out: string[] = ["# Healing Broken Trust programs and portal", "Every program starts with a free discovery call. The portal itself takes no payments; purchases happen through HBT checkout."];
  out.push("\n## Programs and purchases");
  for (const p of products.data ?? []) {
    const price = p.price_cents ? money(p.price_cents) : p.price_text;
    const plans = [p.pay2_cents && `2 payments of ${money(p.pay2_cents)}`, p.pay3_cents && `3 payments of ${money(p.pay3_cents)}`].filter(Boolean).join(" or ");
    const inc = (p.included_overrides ?? []).length ? ` Includes: ${(p.included_overrides as string[]).join("; ")}.` : "";
    out.push(`- ${p.name}${price ? ` (${price}${plans ? `, or ${plans}` : ""})` : ""}: ${p.description ?? ""}${inc}`.trim());
  }
  {
    const { typeOptions } = await import("@/lib/session-types");
    const rates = (pricing.data ?? []).map((t: any) => {
      const opts = typeOptions(t);
      const bundles = opts.filter((o) => o.qty > 1).map((o) => `${o.qty} for ${money(o.totalCents)}`).join(", ");
      return `- ${t.name} with ${t.therapists.display_name}${t.therapists.title ? ` (${t.therapists.title})` : ""}: ${t.minutes} minutes, ${money(t.price_cents)} each${bundles ? `; bundles save ${Number(t.bundle_discount_pct)}%: ${bundles}` : ""}.`;
    }).join("\n");
    out.push(`\n## 1 on 1 Sessions (/sessions)\nMembers buy sessions with a specific therapist and book them with that therapist. Each therapist has their own session length and price, and bundles get a discount. Each therapist offers one or more session types (for example a Standard session). In Buy sessions, members pick a therapist, then a session type, then 1 session or a bundle. Each session can only be booked as the session type and with the therapist it was bought for. Some session types are scheduled by the HBT team, who contact the member to set dates. Sessions bought before therapist pricing can be used for any therapist's Standard session. Use "Buy sessions" on the 1 on 1 Sessions page, then book a time with that therapist. Cancelling more than 24 hours ahead returns the session to the balance; missed sessions are forfeited.${rates ? `\n${rates}` : ""}`);
  }
  const isWs = (e: any) => e.kind === "workshop" || e.kind === "intensive";
  out.push("\n## Workshops (/workshop)");
  for (const e of (events.data ?? []).filter(isWs)) {
    const ds = (dates.data ?? []).filter((d: any) => d.event_id === e.id).map((d: any) => `${d.starts_on} to ${d.ends_on}, ${daysLabel(d)} (${daySpan(d)}, ${hoursLabel(d)} daily) (${d.sold_out || d.status === "full" ? "full" : "open"})`);
    const fmt = e.formats === "virtual" ? "virtual only (Zoom)" : e.formats === "in_person" ? "in person only" : "in person or virtual (Zoom)";
    const price = e.program_only ? " Included with a program, not sold separately." : e.price_full_cents ? ` Price ${money(e.price_full_cents)}${e.installment_2_cents ? `, or 2 payments of ${money(e.installment_2_cents)}` : ""}${e.installment_3_cents ? `, or 3 payments of ${money(e.installment_3_cents)}` : ""}.` : "";
    out.push(`- ${e.title}: attend ${fmt}.${e.venue_name ? ` Venue: ${e.venue_name}${e.venue_address ? `, ${e.venue_address}` : ""}.` : ""} ${e.description ?? ""}${price}${ds.length ? ` Upcoming dates: ${ds.join("; ")}.` : " Dates to be announced."}`.trim());
  }
  out.push("\n## Support Groups (/support-groups)");
  for (const e of (events.data ?? []).filter((x: any) => !isWs(x))) {
    const ds = (dates.data ?? []).filter((d: any) => d.event_id === e.id).map((d: any) => `${d.starts_on} to ${d.ends_on}, ${daysLabel(d)} (${daySpan(d)}, ${hoursLabel(d)} daily) (${d.status})`);
    out.push(`- ${e.title}${e.format ? ` · ${e.format}` : ""}: ${e.description ?? ""}${e.schedule_text ? ` Schedule: ${e.schedule_text}.` : ""}${ds.length ? ` Upcoming dates: ${ds.join("; ")}.` : ""}`);
  }
  if (venue.data) out.push(`\n## Live Couples Workshop venue\nAmenities: ${(venue.data.amenities ?? []).join(", ")}. Workshop length varies by date (see each date above). Enrollment includes the follow-along, pre-recorded version of the workshop members can work through at their own pace; the live event itself is not recorded. ${venue.data.note ?? "Lodging and meals are not included."}`);
  out.push("\n## MasterClass (/masterclass)");
  for (const c of courses.data ?? []) out.push(`- ${c.title}${c.description ? `: ${c.description}` : ""}`);
  out.push("\n## Free Resources (/resources)\nAll five templates are free for every HBT member: An Effective Apology, Letter to the Affair Partner, 21 Things the Unfaithful Want to Tell You, Starve the Affair So It Ends for Good, Talking to Your Children About the Affair. Members can open every template, download attached PDFs and privately save, copy or print their writing without a website claim. Website claims only record attribution. Members can take the Emotional Affair quiz at /quizzes/emotional-affair-quiz and the Affair & Communication Analyzer at /quizzes/communication-quiz. Latest and past results are private at /results/emotional-affair-quiz and /results/communication-quiz. Approved website question text, files and result copy pending upload are clearly marked placeholders.");
  out.push("\n## Free for every member\nThe Podcast Library (/podcast), Healing Guide, Guides & Tools (/guides) and Free Resources (/resources), with 5 templates and 2 quizzes.");
  out.push("\n## Creating an account\nAnyone can create a free account at /signup: first name, last name, email and a password of at least 12 characters, agree to the Terms of Service and Privacy Policy, then open the link in the confirmation email. The link lands on the member home with a welcome message. A free account includes the Podcast Library, Healing Guide, Guides & Tools and Free Resources (5 templates and 2 quizzes); programs, the workshop and 1-on-1 sessions are purchased separately. GHL emails can link to a pre-filled form with /signup?email=&first_name=&last_name=, and ?next=/podcast redirects after confirmation.");
  const s = support.data;
  out.push(`\n## Getting help\n${s?.discovery_label ?? "Book a call with our team"} from the Get Help page.${s?.email ? ` Email: ${s.email}.` : ""}${s?.phone ? ` Phone: ${s.phone}.` : ""}${s?.hours ? ` Hours: ${s.hours}.` : ""}`);
  return out.join("\n");
}

/** Rebuilds when products/events/etc. changed (or when forced). Safe to call often. */
export async function rebuildProgramsSource(admin: any, orgId: string, force = false) {
  if (!force) {
    const { data } = await admin.from("mend_settings").select("programs_dirty").eq("org_id", orgId).maybeSingle();
    if (!data?.programs_dirty) return false;
  }
  await admin.from("mend_settings").update({ programs_dirty: false }).eq("org_id", orgId);
  const content = await buildProgramsText(admin, orgId);
  let { data: source } = await admin.from("mend_sources").select("id").eq("org_id", orgId).eq("source_type", "programs").maybeSingle();
  if (!source) {
    const ins = await admin.from("mend_sources").insert({ org_id: orgId, source_type: "programs", audience: "general", access_tier: "public", title: PROGRAMS_SOURCE_TITLE, status: "queued" }).select("id").single();
    if (ins.error) throw ins.error;
    source = ins.data;
  }
  await admin.from("mend_source_bodies").upsert({ source_id: source.id, org_id: orgId, content });
  try { await indexSource(admin, orgId, source.id, content); } catch (e) { await admin.from("mend_settings").update({ programs_dirty: true }).eq("org_id", orgId); throw e; }
  return true;
}
