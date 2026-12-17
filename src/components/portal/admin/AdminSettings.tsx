import { useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { useOrg } from "@/lib/portal";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";

const https = (v: string) => !v || /^https:\/\//.test(v);

export function SupportSettings() {
  const { org } = useOrg();
  const qc = useQueryClient();
  const { data } = useQuery({ queryKey: ["support-contact", org.id], queryFn: async () => (await supabase.from("support_contact").select("*").eq("org_id", org.id).maybeSingle()).data });
  const [f, setF] = useState({ discovery_label: "", discovery_url: "", email: "", phone: "", hours: "", help_text: "" });
  useEffect(() => { if (data) setF({ discovery_label: data.discovery_label, discovery_url: data.discovery_url ?? "", email: data.email ?? "", phone: data.phone ?? "", hours: data.hours ?? "", help_text: data.help_text ?? "" }); }, [data]);
  async function save() {
    if (!f.discovery_label.trim()) { toast.error("Button label is required"); return; }
    if (!https(f.discovery_url)) { toast.error("Booking link must start with https://"); return; }
    const n = (v: string) => v.trim() || null;
    const { error } = await supabase.from("support_contact").upsert({ org_id: org.id, discovery_label: f.discovery_label.trim(), discovery_url: n(f.discovery_url), email: n(f.email), phone: n(f.phone), hours: n(f.hours), help_text: n(f.help_text), updated_at: new Date().toISOString() });
    if (error) { toast.error(error.message); return; }
    toast.success("Support contact saved");
    qc.invalidateQueries({ queryKey: ["support-contact"] });
  }
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setF({ ...f, [k]: e.target.value });
  return (
    <section className="mt-10 rounded-xl border bg-card p-5">
      <h2 className="text-xl font-semibold">Get Help contact</h2>
      <p className="mt-1 text-sm text-muted-foreground">Shown on the member Get Help page and the footer. Leave fields empty to hide them.</p>
      <div className="mt-4 grid gap-4 sm:grid-cols-2">
        <div className="space-y-1"><Label>Booking button label</Label><Input value={f.discovery_label} onChange={set("discovery_label")} /></div>
        <div className="space-y-1"><Label>Booking link</Label><Input placeholder="https://…" value={f.discovery_url} onChange={set("discovery_url")} /></div>
        <div className="space-y-1"><Label>Support email</Label><Input type="email" value={f.email} onChange={set("email")} /></div>
        <div className="space-y-1"><Label>Support phone</Label><Input value={f.phone} onChange={set("phone")} /></div>
        <div className="space-y-1 sm:col-span-2"><Label>Hours</Label><Input value={f.hours} onChange={set("hours")} /></div>
        <div className="space-y-1 sm:col-span-2"><Label>Intro text</Label><Textarea rows={2} value={f.help_text} onChange={set("help_text")} /></div>
      </div>
      <Button className="mt-4" onClick={save}>Save</Button>
    </section>
  );
}

type Gallery = { caption: string; url: string }[];

export function VenueSettings() {
  const { org } = useOrg();
  const qc = useQueryClient();
  const { data } = useQuery({ queryKey: ["workshop-venue", org.id], queryFn: async () => (await supabase.from("workshop_venue").select("*").eq("org_id", org.id).maybeSingle()).data });
  const [f, setF] = useState({ name: "", city: "", address: "", map_url: "", booking_url: "", amenities: "", gallery: "", note: "" });
  useEffect(() => { if (data) setF({ name: data.name, city: data.city, address: data.address, map_url: data.map_url ?? "", booking_url: data.booking_url ?? "", amenities: (data.amenities ?? []).join("\n"), gallery: ((data.gallery ?? []) as Gallery).map((g) => `${g.caption} | ${g.url}`).join("\n"), note: data.note ?? "" }); }, [data]);
  async function save() {
    if (!f.name.trim() || !f.address.trim() || !f.city.trim()) { toast.error("Name, city and address are required"); return; }
    if (!https(f.map_url) || !https(f.booking_url)) { toast.error("Links must start with https://"); return; }
    const gallery: Gallery = [];
    for (const line of f.gallery.split("\n").map((l) => l.trim()).filter(Boolean)) {
      const [caption, url] = line.split("|").map((x) => x.trim());
      if (!caption || !url || !/^https:\/\//.test(url)) { toast.error(`Photo line needs "Caption | https://…": ${line}`); return; }
      gallery.push({ caption, url });
    }
    const { error } = await supabase.from("workshop_venue").upsert({ org_id: org.id, name: f.name.trim(), city: f.city.trim(), address: f.address.trim(), map_url: f.map_url.trim() || null, booking_url: f.booking_url.trim() || null, amenities: f.amenities.split("\n").map((a) => a.trim()).filter(Boolean), gallery, note: f.note.trim() || null, updated_at: new Date().toISOString() });
    if (error) { toast.error(error.message); return; }
    toast.success("Venue saved");
    qc.invalidateQueries({ queryKey: ["workshop-venue"] });
  }
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setF({ ...f, [k]: e.target.value });
  return (
    <section className="mt-8 rounded-xl border bg-card p-5">
      <h2 className="text-xl font-semibold">Workshop venue</h2>
      <p className="mt-1 text-sm text-muted-foreground">Shown on the Workshop page. Every workshop is also offered live on Zoom.</p>
      <div className="mt-4 grid gap-4 sm:grid-cols-2">
        <div className="space-y-1"><Label>Venue name</Label><Input value={f.name} onChange={set("name")} /></div>
        <div className="space-y-1"><Label>City</Label><Input value={f.city} onChange={set("city")} /></div>
        <div className="space-y-1 sm:col-span-2"><Label>Address</Label><Input value={f.address} onChange={set("address")} /></div>
        <div className="space-y-1"><Label>Map link</Label><Input value={f.map_url} onChange={set("map_url")} /></div>
        <div className="space-y-1"><Label>Room booking link</Label><Input value={f.booking_url} onChange={set("booking_url")} /></div>
        <div className="space-y-1"><Label>Amenities (one per line)</Label><Textarea rows={4} value={f.amenities} onChange={set("amenities")} /></div>
        <div className="space-y-1"><Label>Note</Label><Textarea rows={4} value={f.note} onChange={set("note")} /></div>
        <div className="space-y-1 sm:col-span-2"><Label>Photos (one per line: Caption | https://image-link)</Label><Textarea rows={7} value={f.gallery} onChange={set("gallery")} /></div>
      </div>
      <Button className="mt-4" onClick={save}>Save venue</Button>
    </section>
  );
}
