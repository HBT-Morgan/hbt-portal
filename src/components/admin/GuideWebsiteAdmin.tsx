import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Copy, Download, RefreshCw } from "lucide-react";
import { exportGuideLeadsCsv, getGuideWidgetAdmin, regenerateGuideWidgetKey, saveGuideWidgetSettings } from "@/lib/guide/guide.functions";
import { DEFAULT_GHL_LOCATION_ID } from "@/lib/hbt";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Switch } from "@/components/ui/switch";

export function GuideWebsiteAdmin() {
  const qc = useQueryClient();
  const { data, isLoading } = useQuery({ queryKey: ["guide-widget-admin"], queryFn: () => getGuideWidgetAdmin() });
  const [busy, setBusy] = useState(false);
  const [form, setForm] = useState<{ enabled: boolean; domains: string; free: number; daily: number; cap: number; tag: string; fullPageUrl: string } | null>(null);
  const s = data?.settings;
  const current = form ?? (s ? { enabled: s.enabled, domains: (s.allowed_domains ?? []).join("\n"), free: s.free_questions, daily: s.identified_daily_limit, cap: s.global_daily_cap, tag: s.lead_tag, fullPageUrl: s.full_page_url } : null);

  async function run(fn: () => Promise<unknown>, success: string) {
    try { setBusy(true); await fn(); toast.success(success); setForm(null); await qc.invalidateQueries({ queryKey: ["guide-widget-admin"] }); }
    catch (error) { toast.error(error instanceof Error ? error.message : "Action failed"); }
    finally { setBusy(false); }
  }
  function copy(text: string, what: string) { navigator.clipboard.writeText(text).then(() => toast.success(`${what} copied`)); }

  if (isLoading || !current) return <p className="text-muted-foreground">Loading website widget…</p>;
  const origin = window.location.origin;
  const floatSnippet = `<script src="${origin}/widget/healing-guide.js" data-key="${s?.public_key}" async></script>`;
  const inlineSnippet = `<div data-healing-guide-inline></div>\n${floatSnippet}`;
  const stats = data?.stats;

  return (
    <div className="space-y-6">
      <section className="rounded-xl border bg-card p-5">
        <h2 className="font-display text-2xl">Website widget</h2>
        <p className="mt-1 text-sm text-muted-foreground">The same Healing Guide, embedded on healingbrokentrust.com for anonymous visitors. The widget key is a public identifier, not a secret, access is controlled by the allowed domains list.</p>
        <div className="mt-4 flex items-center gap-3">
          <Switch checked={current.enabled} onCheckedChange={(v) => setForm({ ...current, enabled: v })} />
          <Label>Widget enabled</Label>
        </div>
        <div className="mt-4 grid gap-4 md:grid-cols-2">
          <div><Label>Allowed domains (one per line; subdomains included)</Label><Textarea rows={3} value={current.domains} onChange={(e) => setForm({ ...current, domains: e.target.value })} /></div>
          <div className="grid grid-cols-2 gap-3">
            <div><Label>Free questions</Label><Input type="number" min={0} max={50} value={current.free} onChange={(e) => setForm({ ...current, free: Number(e.target.value) })} /></div>
            <div><Label>Daily questions per identified visitor</Label><Input type="number" min={1} max={500} value={current.daily} onChange={(e) => setForm({ ...current, daily: Number(e.target.value) })} /></div>
            <div><Label>Global daily question cap</Label><Input type="number" min={10} value={current.cap} onChange={(e) => setForm({ ...current, cap: Number(e.target.value) })} /></div>
            <div><Label>Lead tag in GoHighLevel</Label><Input value={current.tag} onChange={(e) => setForm({ ...current, tag: e.target.value })} /></div>
          </div>
        </div>
        <div className="mt-4"><Label>Full page URL (blank hides expand)</Label><Input type="url" value={current.fullPageUrl} onChange={(e) => setForm({ ...current, fullPageUrl: e.target.value })} /></div>
        <Button className="mt-4" disabled={busy} onClick={() => run(() => saveGuideWidgetSettings({ data: { fullPageUrl: current.fullPageUrl, enabled: current.enabled, allowedDomains: current.domains.split("\n").map((d) => d.trim()).filter(Boolean), freeQuestions: current.free, identifiedDailyLimit: current.daily, globalDailyCap: current.cap, leadTag: current.tag } }), "Widget settings saved")}>Save widget settings</Button>
      </section>

      <section className="rounded-xl border bg-card p-5">
        <h2 className="font-display text-2xl">Embed snippet</h2>
        <p className="mt-1 text-sm text-muted-foreground">In GoHighLevel, add a Custom HTML element where you want the widget and paste one of these. The floating launcher works site-wide; the inline version sits inside the page.</p>
        <div className="mt-3 flex items-center gap-2">
          <Label className="shrink-0">Widget key</Label>
          <Input readOnly value={s?.public_key ?? ""} className="font-mono text-xs" />
          <Button size="icon" variant="outline" aria-label="Copy key" onClick={() => copy(s?.public_key ?? "", "Key")}><Copy /></Button>
          <Button variant="outline" disabled={busy} onClick={() => confirm("Regenerate the key? Update the snippet on the website afterwards.") && run(() => regenerateGuideWidgetKey(), "Key regenerated")}><RefreshCw /> Regenerate</Button>
        </div>
        <div className="mt-4 space-y-3">
          <div><Label>Floating launcher</Label><div className="mt-1 flex gap-2"><Textarea readOnly rows={2} className="font-mono text-xs" value={floatSnippet} /><Button size="icon" variant="outline" aria-label="Copy floating snippet" onClick={() => copy(floatSnippet, "Snippet")}><Copy /></Button></div></div>
          <div><Label>Inline panel</Label><div className="mt-1 flex gap-2"><Textarea readOnly rows={3} className="font-mono text-xs" value={inlineSnippet} /><Button size="icon" variant="outline" aria-label="Copy inline snippet" onClick={() => copy(inlineSnippet, "Snippet")}><Copy /></Button></div></div>
        </div>
      </section>

      <section className="rounded-xl border bg-card p-5">
        <h2 className="font-display text-2xl">Aggregate usage</h2>
        <p className="mt-1 text-xs text-muted-foreground">Counts only, conversation text is never shown to admins.</p>
        <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-5">
          {[["Widget sessions", stats?.sessions], ["Questions asked", stats?.questions], ["Gated leads", stats?.leads], ["Signed up after", stats?.conversions], ["Active last 30 days", stats?.activeLast30Days]].map(([label, value]) => (
            <div key={label as string} className="rounded-lg border p-3"><p className="font-display text-2xl">{value ?? 0}</p><p className="text-xs text-muted-foreground">{label}</p></div>
          ))}
        </div>
        <div className="mt-4 grid gap-4 md:grid-cols-2">
          <div><h3 className="text-sm font-semibold">Sessions by domain</h3>{stats?.byDomain.length ? stats.byDomain.map((d) => <p key={d.domain} className="mt-1 text-sm text-muted-foreground">{d.domain} · {d.count}</p>) : <p className="mt-1 text-sm text-muted-foreground">No widget traffic yet.</p>}</div>
          <div><h3 className="text-sm font-semibold">Most-cited HBT sources</h3>{stats?.topSources.length ? stats.topSources.map((t) => <p key={t.title} className="mt-1 text-sm text-muted-foreground">{t.title} · {t.count}</p>) : <p className="mt-1 text-sm text-muted-foreground">No answers yet.</p>}</div>
        </div>
      </section>

      <section className="rounded-xl border bg-card p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="font-display text-2xl">Leads</h2>
          <Button variant="outline" disabled={busy} onClick={() => run(async () => {
            const csv = await exportGuideLeadsCsv();
            const url = URL.createObjectURL(new Blob([csv], { type: "text/csv" }));
            const a = document.createElement("a"); a.href = url; a.download = "healing-guide-leads.csv"; a.click(); URL.revokeObjectURL(url);
          }, "Export downloaded")}><Download /> Export CSV</Button>
        </div>
        <div className="mt-3 space-y-2">
          {data?.leads.length ? data.leads.map((lead) => (
            <div key={lead.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border p-3 text-sm">
              <div>
                <p className="font-medium">{[lead.first_name, lead.last_name].filter(Boolean).join(" ") || "(no name)"} · {lead.email}</p>
                <p className="text-xs text-muted-foreground">Since {new Date(lead.consent_at).toLocaleDateString()}{lead.member_user_id ? " · signed up" : ""}{lead.landing_page ? ` · landed on ${lead.landing_page.slice(0, 60)}` : ""}</p>
              </div>
              {lead.ghl_contact_id && <a className="text-xs text-primary underline" target="_blank" rel="noreferrer" href={`https://app.gohighlevel.com/v2/location/${DEFAULT_GHL_LOCATION_ID}/contacts/${lead.ghl_contact_id}`}>GHL contact</a>}
            </div>
          )) : <p className="rounded-lg bg-muted p-4 text-sm text-muted-foreground">No leads yet.</p>}
        </div>
      </section>
    </div>
  );
}
