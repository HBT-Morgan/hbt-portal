import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useState, type FormEvent } from "react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { HBT_LOGO_URL, PORTAL_NAME } from "@/lib/hbt";

export const Route = createFileRoute("/reset-password")({
  head: () => ({
    meta: [
      { title: "Set password | Healing Broken Trust Portal" },
      { name: "description", content: "Choose a password for your Healing Broken Trust Portal account." },
      { property: "og:title", content: "Set password | Healing Broken Trust Portal" },
      { property: "og:description", content: "Choose a password for your Healing Broken Trust Portal account." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: ResetPassword,
});

function ResetPassword() {
  const navigate = useNavigate();
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    const { error } = await supabase.auth.updateUser({ password });
    if (!error) await supabase.auth.signOut({ scope: "others" });
    setBusy(false);
    if (error) { toast.error(error.message); return; }
    toast.success("Password saved");
    navigate({ to: "/home" });
  }

  return (
    <main className="flex min-h-screen flex-col items-center justify-center bg-background px-6">
      <img src={HBT_LOGO_URL} alt={PORTAL_NAME} className="mb-8 h-16 object-contain" />
      <form onSubmit={submit} className="w-full max-w-sm space-y-4 rounded-2xl border bg-card p-6 shadow-sm">
        <h1 className="text-3xl">Choose a password</h1>
        <div className="space-y-2">
          <Label htmlFor="pw">New password</Label>
          <Input id="pw" type="password" minLength={12} required value={password} onChange={(e) => setPassword(e.target.value)} />
        </div>
        <Button className="w-full" disabled={busy}>Save password</Button>
      </form>
    </main>
  );
}
