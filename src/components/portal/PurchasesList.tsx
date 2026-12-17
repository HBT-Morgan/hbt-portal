import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { dollars } from "@/lib/credits";

export const PURCHASE_STATUS: Record<string, string> = { pending: "Pending", paid: "Paid", partially_refunded: "Partly refunded", refunded: "Refunded", failed: "Failed" };

/** A member's purchases (own rows via RLS; admins may pass any member id). */
export function PurchasesList({ memberId, empty = "No purchases yet." }: { memberId: string; empty?: string }) {
  const { data } = useQuery({
    queryKey: ["purchases", memberId],
    queryFn: async () => (await supabase.from("purchases").select("id, description, amount_total, amount_refunded, status, created_at, paid_at, receipt_url, installments_total, installments_paid").eq("member_id", memberId).neq("status", "pending").order("created_at", { ascending: false })).data ?? [],
  });
  if (!data) return null;
  if (!data.length) return <p className="text-sm text-muted-foreground">{empty}</p>;
  return (
    <ul className="divide-y rounded-xl border bg-card" data-purchases>
      {data.map((p) => (
        <li key={p.id} className="flex flex-wrap items-center justify-between gap-2 p-3 text-sm">
          <div className="min-w-0">
            <p className="font-medium">{p.description}</p>
            <p className="text-xs text-muted-foreground">{new Date(p.paid_at ?? p.created_at).toLocaleDateString()} · {PURCHASE_STATUS[p.status] ?? p.status}{p.installments_total ? ` · ${p.installments_paid} of ${p.installments_total} payments` : ""}{p.amount_refunded ? ` · ${dollars(p.amount_refunded)} refunded` : ""}</p>
          </div>
          <div className="flex items-center gap-3"><span className="font-semibold">{dollars(p.amount_total)}</span>{p.receipt_url && <a href={p.receipt_url} target="_blank" rel="noopener noreferrer" className="text-primary underline-offset-2 hover:underline">Receipt</a>}</div>
        </li>
      ))}
    </ul>
  );
}
