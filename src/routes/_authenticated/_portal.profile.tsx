import { PurchasesList } from "@/components/portal/PurchasesList";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { saveMyContactDetails } from "@/lib/phone.functions";
import { PHONE_REQUIRED_MESSAGE, formatUsPhone } from "@/lib/phone";
import { exportMyData, logEvent, requestDeletion } from "@/lib/security.functions";
import { PASSWORD_MIN } from "@/lib/security-client";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState, type FormEvent } from "react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { useOrg } from "@/lib/portal";
import { Avatar, AVATAR_MAX_BYTES, AVATAR_TYPES, useProfileCard } from "@/components/portal/AvatarMenu";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

export const Route = createFileRoute("/_authenticated/_portal/profile")({
  head: () => ({
    meta: [
      { title: "Profile settings | Healing Broken Trust Portal" },
      { name: "description", content: "Your name, phone, photo, password and privacy settings." },
      { property: "og:title", content: "Profile settings | Healing Broken Trust Portal" },
      { property: "og:description", content: "Your name, phone, photo, password and privacy settings." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: ProfilePage,
});

function ProfilePage() {
  const { userId, email, org } = useOrg();
  const card = useProfileCard(userId).data;
  const qc = useQueryClient();
  const { data } = useQuery({
    queryKey: ["profile", userId],
    queryFn: async () => (await supabase.from("profiles").select("*").eq("id", userId).maybeSingle()).data,
  });
  const [form, setForm] = useState({ first_name: "", last_name: "", phone: "" });
  const [pw, setPw] = useState("");
  const [currentPw, setCurrentPw] = useState("");
  const navigate = useNavigate();
  const log = useServerFn(logEvent);
  const exportFn = useServerFn(exportMyData);
  const deleteFn = useServerFn(requestDeletion);
  const saveDetails = useServerFn(saveMyContactDetails);
  const { data: mfaOn } = useQuery({ queryKey: ["mfa-factors"], queryFn: async () => !!(await supabase.auth.mfa.listFactors()).data?.totp?.some((f) => f.status === "verified") });
  const { data: delReq, refetch: refetchDel } = useQuery({ queryKey: ["deletion-request", userId], queryFn: async () => (await supabase.from("deletion_requests").select("status, requested_at").eq("user_id", userId).order("requested_at", { ascending: false }).limit(1).maybeSingle()).data });

  async function download(fmt: "json" | "csv") {
    const d = await exportFn();
    let body: string;
    if (fmt === "json") body = JSON.stringify(d, null, 2);
    else {
      const rows: string[] = ["section,field,value"];
      const esc = (v: unknown) => `"${String(typeof v === "object" && v !== null ? JSON.stringify(v) : v ?? "").replace(/"/g, '""')}"`;
      for (const [section, val] of Object.entries(d)) {
        const items = Array.isArray(val) ? val : [val];
        items.forEach((it, i) => { if (it && typeof it === "object") for (const [k, v] of Object.entries(it)) rows.push([esc(Array.isArray(val) ? `${section}[${i}]` : section), esc(k), esc(v)].join(",")); else rows.push([esc(section), "", esc(it)].join(",")); });
      }
      body = rows.join("\n");
    }
    const url = URL.createObjectURL(new Blob([body], { type: fmt === "json" ? "application/json" : "text/csv" }));
    const a = document.createElement("a"); a.href = url; a.download = `hbt-my-data.${fmt}`; a.click(); URL.revokeObjectURL(url);
  }
  async function askDeletion() {
    if (!window.confirm("Request deletion of your account? The HBT team will confirm before anything is deleted.")) return;
    await deleteFn(); toast.success("Request sent to the HBT team"); refetchDel();
  }
  async function signOutAll() {
    if (!window.confirm("Sign out of the portal on every device, including this one?")) return;
    await log({ data: { action: "auth.sign_out_all" } }).catch(() => undefined);
    qc.clear();
    await supabase.auth.signOut({ scope: "global" });
    navigate({ to: "/", replace: true });
  }
  useEffect(() => {
    if (data) setForm({ first_name: data.first_name ?? "", last_name: data.last_name ?? "", phone: formatUsPhone(data.phone) });
  }, [data]);

  async function save(e: FormEvent) {
    e.preventDefault();
    try { await saveDetails({ data: form }); } catch (err) { toast.error(err instanceof Error ? err.message : PHONE_REQUIRED_MESSAGE); return; }
    toast.success("Profile saved");
    qc.invalidateQueries({ queryKey: ["org-ctx"] });
  }

  async function uploadPhoto(file: File) {
    if (!AVATAR_TYPES.includes(file.type)) { toast.error("Please choose a PNG, JPG, WebP or GIF image."); return; }
    if (file.size > AVATAR_MAX_BYTES) { toast.error("Photos must be 5 MB or smaller."); return; }
    const ext = file.type.split("/")[1]!.replace("jpeg", "jpg");
    const path = `${userId}/avatar-${Date.now()}.${ext}`;
    const { error } = await supabase.storage.from("avatars").upload(path, file, { contentType: file.type, upsert: true });
    if (error) { toast.error(error.message); return; }
    const old = data?.avatar_path;
    await supabase.from("profiles").update({ avatar_path: path, updated_at: new Date().toISOString() }).eq("id", userId);
    if (old) await supabase.storage.from("avatars").remove([old]);
    toast.success("Photo updated");
    qc.invalidateQueries({ queryKey: ["profile-card"] });
    qc.invalidateQueries({ queryKey: ["profile", userId] });
  }

  async function removePhoto() {
    if (!data?.avatar_path) return;
    await supabase.storage.from("avatars").remove([data.avatar_path]);
    await supabase.from("profiles").update({ avatar_path: null }).eq("id", userId);
    qc.invalidateQueries({ queryKey: ["profile-card"] });
    qc.invalidateQueries({ queryKey: ["profile", userId] });
  }

  async function deleteMendHistory() {
    if (!window.confirm("Delete all your Healing Guide conversations? This cannot be undone.")) return;
    const { error } = await supabase.from("mend_threads").delete().eq("user_id", userId).eq("org_id", org.id);
    if (error) { toast.error(error.message); return; }
    log({ data: { action: "mend.history_delete" } }).catch(() => undefined);
    toast.success("Your Healing Guide history was deleted");
    qc.invalidateQueries({ queryKey: ["mend-home"] });
  }

  async function changePw(e: FormEvent) {
    e.preventDefault();
    const { error } = await supabase.auth.updateUser({ password: pw, current_password: currentPw } as never);
    if (error) { toast.error(error.message); return; }
    await supabase.auth.signOut({ scope: "others" });
    log({ data: { action: "auth.password_change" } }).catch(() => undefined);
    setPw("");
    setCurrentPw("");
    toast.success("Password updated. Other devices were signed out.");
  }

  return (
    <main className="mx-auto max-w-xl px-6 py-10">
      <h1 className="text-3xl font-semibold">Profile settings</h1>
      <section className="mt-6 flex items-center gap-4 rounded-xl border bg-card p-6">
        <Avatar url={card?.url} initials={((form.first_name[0] ?? "") + (form.last_name[0] ?? "")).toUpperCase() || (email[0] ?? "?").toUpperCase()} size={64} />
        <div className="space-y-2">
          <p className="text-sm font-semibold">Profile photo</p>
          <div className="flex flex-wrap gap-2">
            <Button asChild variant="outline" size="sm"><label className="cursor-pointer">Upload photo<input type="file" accept={AVATAR_TYPES.join(",")} className="sr-only" onChange={(e) => { const f = e.target.files?.[0]; if (f) void uploadPhoto(f); e.target.value = ""; }} /></label></Button>
            {data?.avatar_path && <Button variant="ghost" size="sm" onClick={removePhoto}>Remove</Button>}
          </div>
          <p className="text-xs text-muted-foreground">PNG, JPG, WebP or GIF, up to 5 MB. Only you can see it.</p>
        </div>
      </section>
      <form onSubmit={save} className="mt-6 space-y-4 rounded-xl border bg-card p-6">
        <div className="space-y-2"><Label>Email</Label><Input value={email} disabled /></div>
        <div className="grid grid-cols-2 gap-3">
          <div className="space-y-2"><Label>First name</Label><Input value={form.first_name} onChange={(e) => setForm({ ...form, first_name: e.target.value })} /></div>
          <div className="space-y-2"><Label>Last name</Label><Input value={form.last_name} onChange={(e) => setForm({ ...form, last_name: e.target.value })} /></div>
        </div>
        <div className="space-y-2"><Label htmlFor="profile-phone">Mobile phone</Label><Input id="profile-phone" type="tel" inputMode="tel" autoComplete="tel" required placeholder="10-digit US number" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} /><p className="text-xs text-muted-foreground">US numbers only. Changes are shared with the HBT team's contact record.</p></div>
        <Button>Save</Button>
      </form>
      <section id="purchases" className="mt-6 scroll-mt-24 space-y-3 rounded-xl border bg-card p-6">
        <h2 className="text-lg font-semibold">Purchases &amp; receipts</h2>
        <PurchasesList memberId={userId} />
      </section>
      <form onSubmit={changePw} className="mt-6 space-y-4 rounded-xl border bg-card p-6">
        <h2 className="text-lg font-semibold">Change password</h2>
        <div className="space-y-2"><Label>Current password</Label><Input type="password" value={currentPw} onChange={(e) => setCurrentPw(e.target.value)} /></div>
        <div className="space-y-2"><Label>New password</Label><Input type="password" minLength={PASSWORD_MIN} required value={pw} onChange={(e) => setPw(e.target.value)} /></div>
        <p className="text-xs text-muted-foreground">At least {PASSWORD_MIN} characters. Passwords found in known data breaches are rejected.</p>
        <Button variant="outline">Update password</Button>
      </form>
      <section id="security" className="mt-6 scroll-mt-24 space-y-3 rounded-xl border bg-card p-6">
        <h2 className="text-lg font-semibold">Security</h2>
        <p className="text-sm text-muted-foreground">Two-factor authentication is {mfaOn ? "on" : "off"}. {mfaOn ? "" : "Add an authenticator app for a second sign-in step (optional for members)."}</p>
        <div className="flex flex-wrap gap-2">
          <Button asChild variant="outline"><Link to="/mfa" search={{ optional: true }}>{mfaOn ? "Manage two-factor" : "Turn on two-factor"}</Link></Button>
          <Button variant="outline" onClick={signOutAll}>Sign out of all devices</Button>
        </div>
      </section>
      <section id="privacy" className="mt-6 scroll-mt-24 space-y-3 rounded-xl border bg-card p-6">
        <h2 className="text-lg font-semibold">Privacy</h2>
        <p className="text-sm text-muted-foreground">Your Healing Guide conversations are private to you. The HBT team cannot read them.</p>
        <Button variant="outline" className="text-destructive" onClick={deleteMendHistory}>Delete all my Healing Guide history</Button>
        <p className="text-sm"><Link to="/healing-guide" className="text-primary underline">View your website conversations in Healing Guide</Link></p>
        <div className="border-t pt-3">
          <p className="text-sm font-semibold">Download my data</p>
          <p className="text-sm text-muted-foreground">Your profile, access, sessions, session balance and progress. Nobody else's data is included.</p>
          <div className="mt-2 flex gap-2"><Button variant="outline" size="sm" onClick={() => download("json")}>JSON</Button><Button variant="outline" size="sm" onClick={() => download("csv")}>CSV</Button></div>
        </div>
        <div className="border-t pt-3">
          <p className="text-sm font-semibold">Delete my account</p>
          {delReq?.status === "pending" ? <p className="text-sm text-muted-foreground">Your deletion request was sent on {new Date(delReq.requested_at).toLocaleDateString()}. The HBT team will confirm it.</p> : (
            <><p className="text-sm text-muted-foreground">Removes your profile, photo and Healing Guide history. Session records needed for therapist pay are kept without your name.</p>
            <Button variant="outline" size="sm" className="mt-2 text-destructive" onClick={askDeletion}>Request account deletion</Button></>
          )}
          <p className="mt-2 text-xs text-muted-foreground">More on how we protect your data: <Link to="/security" className="underline">Privacy &amp; Security</Link></p>
        </div>
      </section>
    </main>
  );
}

