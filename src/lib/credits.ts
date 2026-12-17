import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { typedSessionsLabel } from "@/lib/session-types";

export type Pricing = {
  list_price_cents: number;
  pack_price_cents: number;
  pack_threshold: number;
  checkout_url_single: string | null;
  checkout_url_pack: string | null;
  stripe_checkout_enabled?: boolean;
};
export const DEFAULT_PRICING: Pricing = { list_price_cents: 49900, pack_price_cents: 47000, pack_threshold: 5, checkout_url_single: null, checkout_url_pack: null };

export const dollars = (cents: number) =>
  new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", minimumFractionDigits: cents % 100 ? 2 : 0, maximumFractionDigits: 2 }).format(cents / 100);

/** Per-session price for a purchase of `qty` sessions. */
export const unitPriceFor = (p: Pricing, qty: number) => (qty >= p.pack_threshold ? p.pack_price_cents : p.list_price_cents);

/** Stripe checkout feature flag (Admin → Payments); default off = legacy GHL links. */
export function useStripeCheckoutEnabled(orgId: string) { return usePricing(orgId).data?.stripe_checkout_enabled === true; }

export function usePricing(orgId: string) {
  return useQuery({
    queryKey: ["session-pricing", orgId],
    queryFn: async (): Promise<Pricing> => {
      const { data } = await supabase.from("session_pricing").select("list_price_cents, pack_price_cents, pack_threshold, checkout_url_single, checkout_url_pack, stripe_checkout_enabled").eq("org_id", orgId).maybeSingle();
      return data ?? DEFAULT_PRICING;
    },
  });
}

/** Remaining sessions and their dollar value at the current list price. */
const CHECKOUT_KEY = "hbt-checkout-at";
export const markCheckoutStarted = () => { try { sessionStorage.setItem(CHECKOUT_KEY, String(Date.now())); } catch { /* ignore */ } };
const checkoutRecent = () => { try { return Date.now() - Number(sessionStorage.getItem(CHECKOUT_KEY) ?? 0) < 15 * 60e3; } catch { return false; } };

export function useCredits(orgId: string, opts: { poll?: boolean } = {}) {
  const pricing = usePricing(orgId);
  const bal = useQuery({
    queryKey: ["credits", orgId],
    queryFn: async () => (await supabase.rpc("session_credit_balance", { _org: orgId })).data ?? 0,
    refetchInterval: () => (opts.poll || checkoutRecent() ? 15_000 : false),
    refetchOnWindowFocus: true,
  });
  const p = pricing.data ?? DEFAULT_PRICING;
  const sessions = Math.max(bal.data ?? 0, 0);
  return { sessions, credits: sessions, pricing: p, isLoading: bal.isLoading || pricing.isLoading };
}

export const sessionsLabel = (n: number) => `${n} session${n === 1 ? "" : "s"}`;
/** 1 credit = 1 session. */
export const creditsLabel = (n: number) => sessionsLabel(n);

export type TherapistCredits = { therapist_id: string | null; display_name: string | null; session_type_id: string | null; type_name: string | null; minutes: number | null; booking_mode: string | null; is_standard: boolean | null; has_calendar: boolean | null; remaining: number };
/** Remaining sessions grouped by therapist and session type; therapist_id null = older sessions usable for any therapist's Standard session. */
export function useCreditsByTherapist(orgId: string) {
  return useQuery({
    queryKey: ["credits", orgId, "by-therapist"],
    queryFn: async (): Promise<TherapistCredits[]> => ((await supabase.rpc("my_credits_by_therapist", { _org: orgId })).data ?? []) as TherapistCredits[],
  });
}
export const firstName = (n: string | null) => (n ?? "").trim().split(/\s+/)[0] || "your therapist";
/** "2 sessions with Brad (90 min each)" / "1 session with Stephanie (60 min)". */
export const sessionsWith = (n: number, name: string, minutes?: number | null) => `${sessionsLabel(n)} with ${name}${minutes ? ` (${minutes} min${n === 1 ? "" : " each"})` : ""}`;
export const creditGroupLabel = (c: TherapistCredits) =>
  c.therapist_id && c.type_name && c.minutes ? typedSessionsLabel(c.remaining, c.type_name, c.display_name ?? "", c.minutes)
  : c.therapist_id ? sessionsWith(c.remaining, firstName(c.display_name), c.minutes)
  : `${sessionsLabel(c.remaining)} with any therapist (Standard session)`;
