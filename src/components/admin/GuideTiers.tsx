import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { toast } from "sonner";
import { AlertTriangle } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { supabase } from "@/integrations/supabase/client";
import { getCourseProductMap } from "@/lib/mend/mend.functions";
import { TIER_LABELS, type AccessTier } from "@/lib/mend/tiers";
import { MendChat, type StoredMessage } from "@/components/mend/MendChat";

export type Program = { id: string; name: string };
export type TierValue = { accessTier: AccessTier; productIdentifiers: string[] };

export function TierPicker({ value, onChange, programs, idPrefix = "tier" }: { value: TierValue; onChange: (v: TierValue) => void; programs: Program[]; idPrefix?: string }) {
  return <div className="space-y-2">
    <Label>Who can the Guide use this for?</Label>
    <Select value={value.accessTier} onValueChange={(t) => onChange({ accessTier: t as AccessTier, productIdentifiers: t === "product" ? value.productIdentifiers : [] })}>
      <SelectTrigger aria-label="Who can the Guide use this for?"><SelectValue /></SelectTrigger>
      <SelectContent>
        <SelectItem value="public">Public (website widget and all members)</SelectItem>
        <SelectItem value="members">All members (signed in)</SelectItem>
        <SelectItem value="product">Specific programs</SelectItem>
      </SelectContent>
    </Select>
    {value.accessTier === "product" && <div className="grid gap-2 rounded-lg border p-3 sm:grid-cols-2">{programs.map((p) => {
      const id = `${idPrefix}-${p.id}`;
      return <label key={p.id} htmlFor={id} className="flex items-center gap-2 text-sm"><Checkbox id={id} checked={value.productIdentifiers.includes(p.id)} onCheckedChange={(on) => onChange({ ...value, productIdentifiers: on ? [...value.productIdentifiers, p.id] : value.productIdentifiers.filter((x) => x !== p.id) })} />{p.name}</label>;
    })}</div>}
  </div>;
}

export function TierBadge({ tier, products, programs }: { tier: string; products: string[]; programs: Program[] }) {
  const names = products.map((id) => programs.find((p) => p.id === id)?.name ?? id);
  const label = tier === "product" ? (names.length ? names.join(", ") : "Course enrolment only") : TIER_LABELS[tier as AccessTier] ?? tier;
  return <Badge variant={tier === "public" ? "secondary" : tier === "product" ? "default" : "outline"} className="max-w-full whitespace-normal">{label}</Badge>;
}

export function CourseProductMap() {
  const { data } = useQuery({ queryKey: ["mend-course-map"], queryFn: () => getCourseProductMap() });
  if (!data?.length) return null;
  return <div className="mt-4 rounded-lg border p-3 text-sm"><p className="font-medium">How lessons are tiered</p><ul className="mt-2 space-y-1">{data.map((c) => <li key={c.courseId} className="flex flex-wrap items-center gap-2">{c.title} →{c.products.length ? c.products.map((p) => <Badge key={p.id}>{p.name}</Badge>) : <span className="flex items-center gap-1 text-destructive"><AlertTriangle className="h-4 w-4" /> Not linked to any program, only members enrolled in this course will get its lessons</span>}</li>)}</ul></div>;
}

/** Admin test chat. Uses the admin's own private thread; preview changes which sources the Guide may use. */
export function GuideTestChat({ programs, name }: { programs: Program[]; name: string }) {
  const [preview, setPreview] = useState("all");
  const [thread, setThread] = useState<string | null>(null);
  useEffect(() => { setThread(null); }, [preview]);
  async function start() {
    const { data: auth } = await supabase.auth.getUser();
    const { data: org } = await supabase.from("organizations").select("id").eq("slug", "healing-broken-trust").single();
    if (!auth.user || !org) return;
    const { data, error } = await supabase.from("mend_threads").insert({ org_id: org.id, user_id: auth.user.id, title: `Admin preview (${preview})` }).select("id").single();
    if (error || !data) { toast.error("Could not start a test chat"); return; }
    setThread(data.id);
  }
  return <section className="mt-6 rounded-xl border bg-card p-5">
    <h2 className="font-display text-2xl">Test chat</h2>
    <p className="text-sm text-muted-foreground">See exactly what the Guide would use for each kind of person. Test chats are private to you.</p>
    <div className="mt-3 flex flex-wrap items-end gap-3"><div className="min-w-64"><Label>Preview as</Label><Select value={preview} onValueChange={setPreview}><SelectTrigger aria-label="Preview as"><SelectValue /></SelectTrigger><SelectContent>
      <SelectItem value="all">Admin (everything)</SelectItem><SelectItem value="public">Public website visitor</SelectItem><SelectItem value="member">Free member</SelectItem>
      {programs.map((p) => <SelectItem key={p.id} value={`product:${p.id}`}>Member with {p.name}</SelectItem>)}
    </SelectContent></Select></div><Button onClick={start}>{thread ? "Restart" : "Start test chat"}</Button></div>
    {thread && <div className="mt-4 flex h-[32rem] flex-col"><MendChat key={thread} threadId={thread} initial={[] as StoredMessage[]} name={name} onFinished={() => {}} compact previewAs={preview === "all" ? null : preview} /></div>}
  </section>;
}
