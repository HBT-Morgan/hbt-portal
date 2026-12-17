/** Pure, client-safe pricing rules for in-portal checkout. All amounts are integer cents. */
import type { Pricing } from "@/lib/credits";

export const MIN_CREDITS = 1;
export const MAX_CREDITS = 20;

export function clampCredits(q: number) {
  return Math.min(MAX_CREDITS, Math.max(MIN_CREDITS, Math.trunc(Number.isFinite(q) ? q : 1)));
}

/** Per-session price and total for `qty` credits: pack price once qty reaches the threshold. */
export function creditQuote(p: Pick<Pricing, "list_price_cents" | "pack_price_cents" | "pack_threshold">, qty: number) {
  const quantity = clampCredits(qty);
  const unit = quantity >= p.pack_threshold ? p.pack_price_cents : p.list_price_cents;
  const total = unit * quantity;
  return { quantity, unit, total, saving: (p.list_price_cents - unit) * quantity, packApplies: quantity >= p.pack_threshold };
}

export type WorkshopPrices = {
  price_full_cents: number | null;
  installment_2_cents: number | null;
  installment_3_cents: number | null;
  installment_interval_days: number;
};
export type WorkshopPlanKey = "full" | "pay2" | "pay3";

/** Configured workshop payment options. Empty when no price is configured (buy button hidden). */
export function workshopPlans(e: WorkshopPrices) {
  const plans: { key: WorkshopPlanKey; label: string; installments: number; amount: number; total: number }[] = [];
  if (e.price_full_cents) plans.push({ key: "full", label: "Pay in full", installments: 1, amount: e.price_full_cents, total: e.price_full_cents });
  if (e.price_full_cents && e.installment_2_cents) plans.push({ key: "pay2", label: "2 payments", installments: 2, amount: e.installment_2_cents, total: e.installment_2_cents * 2 });
  if (e.price_full_cents && e.installment_3_cents) plans.push({ key: "pay3", label: "3 payments", installments: 3, amount: e.installment_3_cents, total: e.installment_3_cents * 3 });
  return plans;
}

/** Credits to remove for a cumulative refunded amount: whole credits, pro-rata by the unit price paid. */
export function creditsForRefund(refundedCents: number, unitCents: number, quantity: number) {
  if (unitCents <= 0) return refundedCents > 0 ? quantity : 0;
  return Math.min(quantity, Math.floor(refundedCents / unitCents));
}

export function refundStatus(amountTotal: number, refunded: number) {
  return refunded <= 0 ? "paid" : refunded >= amountTotal ? "refunded" : "partially_refunded";
}

/** Same-origin return path only (blocks protocol-relative and absolute URLs). */
export function safeReturnPath(p: string | null | undefined) {
  if (!p || !p.startsWith("/") || p.startsWith("//") || p.includes("\\")) return "/home";
  return p.split("?")[0]!.split("#")[0]!.slice(0, 200);
}
