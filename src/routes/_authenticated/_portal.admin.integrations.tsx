import { FreeToolsIntegrationSettings } from "@/components/free-tools/FreeToolsAdmin";
import { createFileRoute } from "@tanstack/react-router";
import { useAudit, useAuditView } from "@/lib/security-client";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { CheckCircle2, Circle, XCircle } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useOrg } from "@/lib/portal";
import { usePricing, DEFAULT_PRICING } from "@/lib/credits";
import { sessionWorkflowValues } from "@/lib/session-purchase";
import { DEFAULT_GHL_LOCATION_ID, GHL_EVENTS, GHL_REQUIRED_SCOPES } from "@/lib/hbt";
import { disconnectGhl, getGhlStatus, listGhlDirectory, processOutboxNow, saveGhlConnection, testGhlConnection } from "@/lib/ghl/ghl.functions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";

export const Route = createFileRoute("/_authenticated/_portal/admin/integrations")({
  head: () => ({ meta: [{ title: "Integrations | Healing Broken Trust Portal Admin" }, {name:'description',content:'Manage HBT GoHighLevel connections, purchase workflows and activity.'}, {property:'og:title',content:'Integrations | Healing Broken Trust Portal Admin'}, {property:'og:description',content:'Manage HBT GoHighLevel connections, purchase workflows and activity.'}, {property:'og:type',content:'website'}, {name:'twitter:card',content:'summary'}] }),
  component: Integrations,
});

function Integrations() {
  return (
    <div>
      <h1 className="text-3xl">Integrations</h1>
      <p className="mt-2 text-muted-foreground">GoHighLevel is the source of truth for payments and access. The portal never takes payments.</p>
      <Tabs defaultValue="connection" className="mt-6">
        <TabsList className="flex h-auto flex-wrap justify-start">
          <TabsTrigger value="connection">GoHighLevel</TabsTrigger>
          <TabsTrigger value="mapping">Event mapping</TabsTrigger>
          <TabsTrigger value="activity">Activity</TabsTrigger>
          <TabsTrigger value="guide">Setup guide</TabsTrigger>
        </TabsList>
        <TabsContent value="connection"><Connection /><FreeToolsIntegrationSettings /></TabsContent>
        <TabsContent value="mapping"><Mapping /></TabsContent>
        <TabsContent value="activity"><Activity /></TabsContent>
        <TabsContent value="guide"><Guide /></TabsContent>
      </Tabs>
    </div>
  );
}

const card = "rounded-xl border bg-card p-6";

function Connection() {
  const qc = useQueryClient();
  const statusFn = useServerFn(getGhlStatus);
  const save = useServerFn(saveGhlConnection);
  const test = useServerFn(testGhlConnection);
  const disconnect = useServerFn(disconnectGhl);
  const process = useServerFn(processOutboxNow);
  const { data: st } = useQuery({ queryKey: ["ghl-status"], queryFn: () => statusFn() });
  const [loc, setLoc] = useState(DEFAULT_GHL_LOCATION_ID);
  const [token, setToken] = useState("");
  const audit = useAudit();
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (st?.locationId) setLoc(st.locationId); }, [st?.locationId]);
  const refresh = () => qc.invalidateQueries({ queryKey: ["ghl-status"] });

  async function run(fn: () => Promise<unknown>, ok: string) {
    setBusy(true);
    try { await fn(); toast.success(ok); refresh(); } catch (e) { toast.error(e instanceof Error ? e.message : "Failed"); } finally { setBusy(false); }
  }

  async function onTest() {
    setBusy(true);
    try {
      const r = await test();
      if (r.ok) toast.success("Connected to GoHighLevel"); else toast.error(r.error ?? "Connection failed");
      refresh();
      qc.invalidateQueries({ queryKey: ["ghl-directory"] });
    } finally { setBusy(false); }
  }

  const checks = st?.lastVerifyResult;
  const checkLabels: Record<string, string> = { location: "Location", contacts: "Contacts", calendars: "Calendars", users: "Users", tags: "Tags", customFields: "Custom fields" };

  return (
    <div className="space-y-6">
      <div className={card}>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-[0.2em] text-gold-dark">Connection</p>
            {st?.connected ? (
              <p className="mt-1 font-medium">Connected · token ending {st.last4} · {st.lastVerifiedAt ? `last verified ${new Date(st.lastVerifiedAt).toLocaleString()}` : "not verified yet"}</p>
            ) : (
              <p className="mt-1 font-medium">Not connected</p>
            )}
            <p className="mt-1 text-sm text-muted-foreground">{st?.pending ?? 0} events waiting to send · {st?.dead ?? 0} failed</p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" disabled={busy || !st?.connected} onClick={onTest}>Test connection</Button>
            <Button variant="outline" disabled={busy || !st?.connected} onClick={() => run(() => process({ data: {} }), "Queue processed")}>Send queued events</Button>
            {st?.connected && <Button variant="ghost" className="text-destructive" disabled={busy} onClick={() => confirm("Disconnect GoHighLevel?") && run(() => disconnect(), "Disconnected")}>Disconnect</Button>}
          </div>
        </div>
        {checks && (
          <ul className="mt-4 grid gap-2 sm:grid-cols-3">
            {Object.entries(checks).map(([k, v]) => (
              <li key={k} className="flex items-center gap-2 text-sm" title={v.error}>
                {v.ok ? <CheckCircle2 className="h-4 w-4 text-success" /> : <XCircle className="h-4 w-4 text-destructive" />}
                {checkLabels[k] ?? k}{!v.ok && <span className="truncate text-xs text-muted-foreground">: {v.error}</span>}
              </li>
            ))}
          </ul>
        )}
        <form
          className="mt-6 grid gap-4 sm:grid-cols-2"
          onSubmit={(e) => {
            e.preventDefault();
            run(async () => { await save({ data: token ? { locationId: loc, token } : { locationId: loc } }); audit({ action: token ? "ghl.token_change" : "settings.change", recordType: "ghl_connections" }); setToken(""); }, "Saved");
          }}
        >
          <div className="space-y-2"><Label htmlFor="loc">Location ID</Label><Input id="loc" value={loc} onChange={(e) => setLoc(e.target.value)} /></div>
          <div className="space-y-2">
            <Label htmlFor="pit">Private Integration Token</Label>
            <Input id="pit" type="password" autoComplete="off" placeholder={st?.connected ? `•••• ${st.last4} (enter a new one to replace)` : "pit-…"} value={token} onChange={(e) => setToken(e.target.value)} />
            <p className="text-xs text-muted-foreground">Stored encrypted on the server. It is never shown again.</p>
          </div>
          <div className="sm:col-span-2"><Button disabled={busy}>Save connection</Button></div>
        </form>
      </div>

      <div className={card}>
        <p className="font-semibold">Token scopes needed</p>
        <p className="mt-1 text-sm text-muted-foreground">In GHL: Settings → Private Integrations → Create new integration, then tick these scopes.</p>
        <ul className="mt-3 grid gap-1 text-sm sm:grid-cols-2">
          {GHL_REQUIRED_SCOPES.map((s) => <li key={s} className="flex items-center gap-2"><Circle className="h-2 w-2 fill-terracotta text-terracotta" /><code>{s}</code></li>)}
        </ul>
      </div>

      <Directory connected={!!st?.connected} />
    </div>
  );
}

function Directory({ connected }: { connected: boolean }) {
  const fn = useServerFn(listGhlDirectory);
  const { data, isLoading } = useQuery({ queryKey: ["ghl-directory"], enabled: connected, queryFn: () => fn() });
  if (!connected) return <div className={`${card} text-sm text-muted-foreground`}>Calendars and team members from GoHighLevel will appear here once connected, ready to map to therapists.</div>;
  return (
    <div className="grid gap-6 md:grid-cols-2">
      <div className={card}>
        <p className="font-semibold">Calendars</p>
        {isLoading && <p className="mt-2 text-sm text-muted-foreground">Loading…</p>}
        {data?.error && <p className="mt-2 text-sm text-destructive">{data.error}</p>}
        <ul className="mt-2 space-y-1 text-sm">{data?.calendars.map((c) => <li key={c.id}>{c.name} <span className="text-xs text-muted-foreground">{c.id}</span></li>)}</ul>
        {data && !data.calendars.length && !data.error && <p className="mt-2 text-sm text-muted-foreground">No calendars found.</p>}
      </div>
      <div className={card}>
        <p className="font-semibold">Team members</p>
        <ul className="mt-2 space-y-1 text-sm">{data?.users.map((u) => <li key={u.id}>{u.name || u.email} <span className="text-xs text-muted-foreground">{u.id}</span></li>)}</ul>
        {data && !data.users.length && !data.error && <p className="mt-2 text-sm text-muted-foreground">No users found.</p>}
      </div>
    </div>
  );
}

function Mapping() {
  const { org } = useOrg();
  const qc = useQueryClient();
  const key = ["ghl-mappings", org.id];
  const { data } = useQuery({
    queryKey: key,
    queryFn: async () => (await supabase.from("ghl_event_mappings").select("*").eq("org_id", org.id)).data ?? [],
  });
  async function save(event: string, patch: { add_tags?: string[]; remove_tags?: string[]; enabled?: boolean }) {
    const { error } = await supabase.from("ghl_event_mappings").upsert({ org_id: org.id, event, ...patch, updated_at: new Date().toISOString() }, { onConflict: "org_id,event" });
    if (error) toast.error(error.message); else { toast.success("Saved"); qc.invalidateQueries({ queryKey: key }); }
  }
  const split = (v: string) => v.split(",").map((t) => t.trim()).filter(Boolean);
  return (
    <div className={card}>
      <p className="text-sm text-muted-foreground">When something happens in the portal, these tags are added to or removed from the client's GHL contact. Use <code>{"{course}"}</code>, <code>{"{collection}"}</code>, purchases <code>{"{product_identifier}"}</code>, or Free Tools <code>{"{item_tag}"}</code> / <code>{"{slug}"}</code> / <code>{"{result}"}</code> as placeholders. Separate tags with commas.</p>
      <div className="mt-4 divide-y">
        {GHL_EVENTS.map((e) => {
          const m = data?.find((x) => x.event === e.key);
          return (
            <div key={e.key} className="grid gap-3 py-4 md:grid-cols-[180px_1fr_1fr_auto] md:items-center">
              <p className="font-medium">{e.label}</p>
              <Input placeholder="Add tags" defaultValue={m?.add_tags.join(", ") ?? (e.key === "free_tool_claimed" ? "{item_tag}" : "defaultAdd" in e ? e.defaultAdd : "")} key={`a${m?.updated_at}`} onBlur={(ev) => save(e.key, { add_tags: split(ev.target.value) })} />
              <Input placeholder="Remove tags" defaultValue={m?.remove_tags.join(", ") ?? ""} key={`r${m?.updated_at}`} onBlur={(ev) => save(e.key, { remove_tags: split(ev.target.value) })} />
              <label className="flex items-center gap-2 text-sm"><Switch checked={m?.enabled ?? true} onCheckedChange={(v) => save(e.key, { enabled: v })} /> On</label>
            </div>
          );
        })}
      </div>
    </div>
  );
}

function Activity() {
  const { org } = useOrg();
  const qc = useQueryClient();
  const process = useServerFn(processOutboxNow);
  const [status, setStatus] = useState("all");
  const [type, setType] = useState("all");
  const { data } = useQuery({
    queryKey: ["ghl-activity", org.id, status, type],
    queryFn: async () => {
      let q = supabase.from("integration_logs").select("*").eq("org_id", org.id).order("created_at", { ascending: false }).limit(100);
      if (status !== "all") q = q.eq("status", status);
      if (type !== "all") q = q.eq("type", type);
      const [logs, failed] = await Promise.all([
        q,
        supabase.from("ghl_outbox").select("id, event, attempts, last_error, created_at, status").eq("org_id", org.id).in("status", ["dead", "pending"]).gt("attempts", 0).order("created_at", { ascending: false }).limit(50),
      ]);
      return { logs: logs.data ?? [], failed: failed.data ?? [] };
    },
  });
  async function retry(id: string) {
    try {
      const r = await process({ data: { ids: [id] } });
      toast.message(r.notConnected ? "GoHighLevel isn't connected yet, the event stays queued." : r.done ? "Sent" : "Still failing, will retry");
      qc.invalidateQueries({ queryKey: ["ghl-activity"] });
    } catch (e) { toast.error(e instanceof Error ? e.message : "Failed"); }
  }
  const types = ["webhook_product", "webhook_course", "appointment_booked", "appointment_confirmed", "appointment_completed", "appointment_no_show", "appointment_cancelled", "search_contact", "create_contact", "get_contact", "add_tags", "remove_tags", "get_location", "list_calendars", "list_users"];
  return (
    <div className="space-y-6">
      {!!data?.failed.length && (
        <div className={card}>
          <p className="font-semibold">Failed outbound events</p>
          <ul className="mt-3 divide-y text-sm">
            {data.failed.map((f) => (
              <li key={f.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                <span><span className="font-medium">{f.event}</span> · {f.attempts} tries · <span className="text-muted-foreground">{f.last_error}</span>{f.status === "dead" && <span className="ml-2 text-destructive">gave up</span>}</span>
                <Button size="sm" variant="outline" onClick={() => retry(f.id)}>Retry</Button>
              </li>
            ))}
          </ul>
        </div>
      )}
      <div className="flex flex-wrap gap-3">
        <Select value={status} onValueChange={setStatus}>
          <SelectTrigger className="w-40"><SelectValue /></SelectTrigger>
          <SelectContent>{["all", "success", "error", "skipped"].map((s) => <SelectItem key={s} value={s}>{s === "all" ? "All statuses" : s}</SelectItem>)}</SelectContent>
        </Select>
        <Select value={type} onValueChange={setType}>
          <SelectTrigger className="w-56"><SelectValue /></SelectTrigger>
          <SelectContent><SelectItem value="all">All types</SelectItem>{types.map((t) => <SelectItem key={t} value={t}>{t}</SelectItem>)}</SelectContent>
        </Select>
      </div>
      <div className="overflow-x-auto rounded-xl border bg-card">
        <table className="w-full text-sm">
          <thead className="border-b text-left text-muted-foreground">
            <tr><th className="p-3">When</th><th className="p-3">Direction</th><th className="p-3">Type</th><th className="p-3">Client</th><th className="p-3">Status</th><th className="p-3">HTTP</th><th className="p-3">ms</th><th className="p-3">Error</th></tr>
          </thead>
          <tbody>
            {data?.logs.map((l) => (
              <tr key={l.id} className="border-b last:border-0">
                <td className="whitespace-nowrap p-3 text-muted-foreground">{new Date(l.created_at).toLocaleString()}</td>
                <td className="p-3">{l.direction === "inbound" ? "In" : "Out"}</td>
                <td className="p-3">{l.type}</td>
                <td className="p-3">{l.email ?? "-"}</td>
                <td className={`p-3 ${l.status === "success" ? "text-success" : l.status === "error" ? "text-destructive" : "text-muted-foreground"}`}>{l.status}</td>
                <td className="p-3">{l.http_status ?? "-"}</td>
                <td className="p-3">{l.duration_ms ?? "-"}</td>
                <td className="max-w-xs truncate p-3 text-muted-foreground" title={l.error ?? ""}>{l.error ?? ""}</td>
              </tr>
            ))}
            {data?.logs.length === 0 && <tr><td colSpan={8} className="p-3 text-muted-foreground">No activity yet.</td></tr>}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function Guide() {
  const { org } = useOrg();
  const pricing = usePricing(org.id).data ?? DEFAULT_PRICING;
  const [show, setShow] = useState(false);
  const [product, setProduct] = useState<string>("");
  const { data } = useQuery({
    queryKey: ["ghl-guide", org.id],
    queryFn: async () => {
      const [i, p] = await Promise.all([
        supabase.from("org_integrations").select("webhook_secret").eq("org_id", org.id).maybeSingle(),
        supabase.from("products").select("slug, name, session_credits").eq("org_id", org.id).order("position"),
      ]);
      return { secret: i.data?.webhook_secret ?? "", products: p.data ?? [] };
    },
  });
  useEffect(() => { if (!product && data?.products[0]) setProduct(data.products[0].slug); }, [data, product]);
  const origin = typeof window !== "undefined" ? window.location.origin : "";
  const copy = (v: string) => { navigator.clipboard.writeText(v); toast.success("Copied"); };
  const body = (action: string) => JSON.stringify({
    event_id: "{{contact.id}}-" + (action === "grant_access" ? "grant" : "remove") + "-" + (product || "product") ,
    email: "{{contact.email}}",
    ghl_contact_id: "{{contact.id}}",
    first_name: "{{contact.first_name}}",
    last_name: "{{contact.last_name}}",
    phone: "{{contact.phone}}",
    product_identifier: product || "your-product",
    action,
  }, null, 2);
  const Copyable = ({ label, value, secret }: { label: string; value: string; secret?: boolean }) => (
    <div className="space-y-2">
      <Label>{label}</Label>
      <div className="flex gap-2">
        <Input readOnly type={secret && !show ? "password" : "text"} value={value} />
        {secret && <Button variant="outline" onClick={() => setShow(!show)}>{show ? "Hide" : "Show"}</Button>}
        <Button variant="outline" onClick={() => copy(value)}>Copy</Button>
      </div>
    </div>
  );
  const Code = ({ v }: { v: string }) => (
    <div className="relative">
      <pre className="overflow-x-auto rounded-lg bg-navy p-4 text-xs text-on-dark">{v}</pre>
      <Button size="sm" variant="outline" className="absolute right-2 top-2" onClick={() => copy(v)}>Copy</Button>
    </div>
  );
  return (
    <div className="space-y-6">
      <div className={`${card} space-y-4`}>
        <p className="text-[11px] font-semibold uppercase tracking-[0.2em] text-gold-dark">1 · Grant or remove access</p>
        <p className="text-sm text-muted-foreground">In a GHL workflow (e.g. "Order submitted" or "Payment received"), add a <b>Custom Webhook</b> action: method <b>POST</b>, content type <b>JSON</b>, and the header below.</p>
        <Copyable label="Webhook URL" value={`${origin}/api/public/ghl/webhook`} />
        <Copyable label="Header name: x-webhook-secret, value:" value={data?.secret ?? ""} secret />
        <div className="space-y-2">
          <Label>Product</Label>
          <Select value={product} onValueChange={setProduct}>
            <SelectTrigger className="w-72"><SelectValue placeholder="Choose a product" /></SelectTrigger>
            <SelectContent>{data?.products.map((p) => <SelectItem key={p.slug} value={p.slug}>{p.name}{p.session_credits ? ` · ${p.session_credits} credits` : ""}</SelectItem>)}</SelectContent>
          </Select>
        </div>
        <div className="grid gap-4 lg:grid-cols-2">
          <div><p className="mb-2 text-sm font-semibold">Grant access</p><Code v={body("grant_access")} /></div>
          <div><p className="mb-2 text-sm font-semibold">Remove access (refund / cancel)</p><Code v={body("remove_access")} /></div>
        </div>
        <p className="text-xs text-muted-foreground">Repeat calls are safe: access is never duplicated and sessions are only added once. Optional <code>session_credits</code> overrides the program's session count. Clients are matched by email.</p>
        <div>
          <p className="mb-2 text-sm font-semibold">1-on-1 session purchase (from the Buy sessions checkout)</p>
          {sessionWorkflowValues(pricing).map((values,i)=><div key={i} className="mt-4"><p className="mb-2 text-sm font-semibold">{i===0?'Single-session workflow':`${pricing.pack_threshold}-session pack workflow`}</p><Code v={JSON.stringify({ event_id: "{{order.id}}", email: "{{contact.email}}", ghl_contact_id: "{{contact.id}}", first_name: "{{contact.first_name}}", last_name: "{{contact.last_name}}", phone: "{{contact.phone}}", product_identifier: "therapy-session", action: "grant_access", ...values }, null, 2)} /></div>)}
          <p className="mt-2 text-xs text-muted-foreground"><code>session_credits</code> = sessions bought. <code>unit_price</code> = dollars paid per session. These examples reflect Sessions → Pricing. Configure a separate workflow for each checkout link; no quantity parameter is sent. Every purchase adds a new credit pack; resending the same <code>event_id</code> is ignored.</p>
        </div>
      </div>
      <div className={`${card} space-y-4`}>
        <p className="text-[11px] font-semibold uppercase tracking-[0.2em] text-gold-dark">2 · Appointment updates</p>
        <p className="text-sm text-muted-foreground">Create a workflow with triggers <b>Appointment Status</b> (booked, confirmed, cancelled, showed, no-show). Add a Custom Webhook action (POST, same secret header) to the URL below. Leave the body empty, GHL's standard appointment data is accepted. Only scheduling details are stored; notes are ignored.</p>
        <Copyable label="Appointment webhook URL" value={`${origin}/api/public/ghl/appointments`} />
      </div>
    </div>
  );
}
