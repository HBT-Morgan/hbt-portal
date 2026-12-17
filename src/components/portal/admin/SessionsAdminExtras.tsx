import { useMemo, useState } from "react";
import { useAudit, useAuditView } from "@/lib/security-client";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { useOrg } from "@/lib/portal";
import { Link } from "@tanstack/react-router";
import { dollars } from "@/lib/credits";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

/** Session pricing now lives on each therapist (Admin → Therapists). */
export function PricingSettings() {
  return (
    <div className="space-y-3 rounded-xl border bg-card p-5">
      <p className="font-semibold">Session prices are set per therapist</p>
      <p className="text-sm text-muted-foreground">Each therapist has their own session length, single-session price and bundle discounts. Members pick a therapist, then 1 session or a bundle.</p>
      <Link to="/admin/therapists" className="inline-flex text-sm font-semibold text-primary underline">Open Admin → Therapists</Link>
    </div>
  );
}

type NoShow = { id: string; starts_at: string; member_user_id: string | null; therapist_id: string | null; no_show_marked_at: string | null; no_show_marked_by: string | null; session_price_cents: number | null; is_test: boolean };

export function NoShowReport({ people, therapists }: { people: { id: string; name: string }[]; therapists: { id: string; display_name: string }[] }) {
  const { org } = useOrg();
  const today = new Date().toISOString().slice(0, 10);
  const [from, setFrom] = useState(() => new Date(Date.now() - 90 * 864e5).toISOString().slice(0, 10));
  const [to, setTo] = useState(today);
  const { data } = useQuery({
    queryKey: ["no-show-report", org.id, from, to],
    queryFn: async () => (await supabase.from("sessions").select("id, starts_at, member_user_id, therapist_id, no_show_marked_at, no_show_marked_by, session_price_cents, is_test").eq("org_id", org.id).eq("status", "no_show").gte("starts_at", `${from}T00:00:00Z`).lte("starts_at", `${to}T23:59:59Z`).order("starts_at", { ascending: false })).data as NoShow[] | null ?? [],
  });
  const name = (id: string | null) => people.find((p) => p.id === id)?.name ?? "-";
  const tname = (id: string | null) => therapists.find((t) => t.id === id)?.display_name ?? "Unassigned";
  const group = (key: (r: NoShow) => string) => { const m = new Map<string, number>(); (data ?? []).forEach((r) => m.set(key(r), (m.get(key(r)) ?? 0) + 1)); return [...m.entries()].sort((a, b) => b[1] - a[1]); };
  const byClient = useMemo(() => group((r) => name(r.member_user_id)), [data, people]);
  const byTherapist = useMemo(() => group((r) => tname(r.therapist_id)), [data, therapists]);
  const audit = useAudit();
  function csv() {
    audit({ action: "export.csv", recordType: "no_shows", rows: data?.length ?? 0 });
    const esc = (x: string) => `"${x.replace(/"/g, '""')}"`;
    const rows = [["Date", "Client", "Therapist", "Marked by", "Marked at", "Session forfeited", "Test"], ...(data ?? []).map((r) => [r.starts_at, name(r.member_user_id), tname(r.therapist_id), name(r.no_show_marked_by), r.no_show_marked_at ?? "", r.session_price_cents != null ? (r.session_price_cents / 100).toFixed(2) : "", r.is_test ? "yes" : "no"])];
    const blob = new Blob([rows.map((r) => r.map((c) => esc(String(c))).join(",")).join("\n")], { type: "text/csv" });
    const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = `no-shows-${from}-to-${to}.csv`; a.click(); URL.revokeObjectURL(a.href);
  }
  const Table = ({ title, rows }: { title: string; rows: [string, number][] }) => (
    <div className="rounded-xl border bg-card"><p className="border-b p-3 font-semibold">{title}</p>{rows.length === 0 && <p className="p-3 text-sm text-muted-foreground">None</p>}{rows.map(([k, n]) => <div key={k} className="flex justify-between p-3 text-sm"><span>{k}</span><span className="font-semibold">{n}</span></div>)}</div>
  );
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end gap-3">
        <div className="space-y-1"><Label>From</Label><Input type="date" value={from} onChange={(e) => setFrom(e.target.value)} /></div>
        <div className="space-y-1"><Label>To</Label><Input type="date" value={to} onChange={(e) => setTo(e.target.value)} /></div>
        <Button variant="outline" onClick={csv} disabled={!data?.length}>Export CSV</Button>
        <p className="pb-2 text-sm text-muted-foreground">{data?.length ?? 0} no-show{data?.length === 1 ? "" : "s"}</p>
      </div>
      <div className="grid gap-4 md:grid-cols-2"><Table title="By client" rows={byClient} /><Table title="By therapist" rows={byTherapist} /></div>
      <div className="divide-y rounded-xl border bg-card">
        {(data ?? []).map((r) => <div key={r.id} className="flex flex-wrap justify-between gap-2 p-3 text-sm"><span>{new Date(r.starts_at).toLocaleString()} · {name(r.member_user_id)} · {tname(r.therapist_id)}</span><span className="text-muted-foreground">Marked {r.no_show_marked_at ? new Date(r.no_show_marked_at).toLocaleDateString() : "-"} by {name(r.no_show_marked_by)}{r.session_price_cents != null ? ` · ${dollars(r.session_price_cents)} forfeited` : ""}</span></div>)}
      </div>
    </div>
  );
}
