import { createFileRoute, Link } from "@tanstack/react-router";
import { HBT_LOGO_URL, PORTAL_NAME } from "@/lib/hbt";
import { SiteFooter } from "@/components/portal/SiteFooter";

export const Route = createFileRoute("/security")({
  head: () => ({
    meta: [
      { title: "Privacy & Security | Healing Broken Trust Portal" },
      { name: "description", content: "How the Healing Broken Trust Portal protects your account, sessions and Healing Guide conversations." },
      { property: "og:title", content: "Privacy & Security | Healing Broken Trust Portal" },
      { property: "og:description", content: "How the Healing Broken Trust Portal protects your account, sessions and Healing Guide conversations." },
      { property: "og:type", content: "article" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: SecurityPage,
});

const sections: { title: string; points: string[] }[] = [
  { title: "Encryption", points: [
    "Every connection to the portal uses HTTPS with modern TLS encryption, and browsers are told to never connect without it.",
    "Your data is stored encrypted at rest by our hosting provider.",
  ] },
  { title: "Signing in", points: [
    "Passwords must be at least 12 characters, and passwords known from public data breaches are rejected.",
    "After repeated failed attempts, sign-in for that email is paused for a while, and the delay grows with each further failure.",
    "Two-factor authentication with an authenticator app is required for the HBT team and our therapists, and available to every member under Profile → Security.",
    "You're signed out automatically after a period of inactivity (24 hours for staff, 30 minutes for members by default), with a warning first. Staff sessions last up to 7 days by default, then require full sign-in and two-factor verification again. Member sessions retain their 12-hour limit. HBT can shorten these limits. A valid verified session refreshes without asking for another code; signing in again requires verification.",
    "Changing your password signs you out of every other device. You can also choose \"Sign out of all devices\" at any time.",
  ] },
  { title: "Who can see what", points: [
    "Access is based on your role. Members see only their own account. Therapists see only their own sessions, with just the client's name, session time and type, and contact email.",
    "Therapists can't see your purchases, MasterClass progress or Healing Guide.",
    "The portal stores only scheduling details for sessions: who, when, which therapist, and the status. We never store clinical notes or reasons for a session.",
    "Important actions (sign-ins, staff viewing a client record, session and session-balance changes, exports and settings changes) are written to an audit log that can't be edited or deleted.",
  ] },
  { title: "Healing Guide", points: [
    "Your conversations are private to you. The HBT team and therapists can't read them; admins see only total usage counts.",
    "Please don't share medical or identifying details about yourself or others. Before a message is sent to the AI service, obvious identifiers like email addresses, phone numbers and SSN-like numbers are replaced with placeholders.",
    "Conversations are deleted automatically after the retention period HBT sets (90 days by default). You can delete all of your history yourself at any time under Profile → Privacy.",
    "Each Healing Guide source has an access tier: public, all members, or specific programs. Answers only use material you have access to, and paid program material is never quoted to members who don't own it or to website visitors.",
    "Healing Guide is an AI guide, not a therapist. In a crisis, call or text 988.",
  ] },
  { title: "Your data rights", points: [
    "Download your data (your profile, access, sessions, session balance and progress) as JSON or CSV from Profile → Privacy.",
    "Request account deletion from Profile → Privacy. The HBT team confirms the request, then we delete your profile, photo and Healing Guide history. Session records needed for therapist pay are kept without your name.",
    "Payments happen on HBT's checkout, not in this portal.",
  ] },
];

function SecurityPage() {
  return (
    <>
      <main className="bg-background px-6 py-12">
        <article className="mx-auto max-w-2xl">
          <Link to="/"><img src={HBT_LOGO_URL} alt={PORTAL_NAME} className="h-12 object-contain" /></Link>
          <p className="mt-8 text-[11px] font-semibold uppercase tracking-[0.22em] text-gold-dark">Privacy &amp; Security</p>
          <h1 className="mt-2 text-4xl">How we protect you</h1>
          <p className="mt-3 text-muted-foreground">What you share in this portal is personal. Here, in plain language, is exactly how we keep it safe.</p>
          {sections.map((s) => (
            <section key={s.title} className="mt-8 rounded-2xl border bg-card p-6">
              <h2 className="text-2xl">{s.title}</h2>
              <ul className="mt-3 list-disc space-y-2 pl-5 text-sm leading-relaxed text-muted-foreground">{s.points.map((p) => <li key={p}>{p}</li>)}</ul>
            </section>
          ))}
          <p className="mt-8 text-sm text-muted-foreground">Questions about your privacy? Use "Get Help" in the portal or book a call with the HBT team.</p>
        </article>
      </main>
      <SiteFooter signedIn={false} />
    </>
  );
}
