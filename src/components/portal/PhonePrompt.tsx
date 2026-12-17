import { useState, type FormEvent } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { normalizeUsPhone, PHONE_PROMPT_MAX_SKIPS, PHONE_REQUIRED_MESSAGE, phonePromptState } from "@/lib/phone";
import { saveMyContactDetails, skipPhonePrompt } from "@/lib/phone.functions";

/** One-time "Add your phone number" prompt for members without a phone; "Not now" works twice. */
export function PhonePrompt({ userId, enabled }: { userId: string; enabled: boolean }) {
  const qc = useQueryClient();
  const save = useServerFn(saveMyContactDetails);
  const skip = useServerFn(skipPhonePrompt);
  const [phone, setPhone] = useState("");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const [hidden, setHidden] = useState(false);
  const { data } = useQuery({
    queryKey: ["phone-prompt", userId], enabled,
    queryFn: async () => (await supabase.from("profiles").select("phone, phone_prompt_skips").eq("id", userId).maybeSingle()).data,
  });
  if (!enabled || !data || hidden) return null;
  const state = phonePromptState({ phone: data.phone, phone_prompt_skips: data.phone_prompt_skips ?? 0 });
  if (state === "none") return null;
  const left = PHONE_PROMPT_MAX_SKIPS - (data.phone_prompt_skips ?? 0);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!normalizeUsPhone(phone)) { setErr(PHONE_REQUIRED_MESSAGE); return; }
    setBusy(true);
    try { await save({ data: { phone } }); toast.success("Phone number saved"); setHidden(true); qc.invalidateQueries({ queryKey: ["phone-prompt", userId] }); }
    catch (e) { setErr(e instanceof Error ? e.message : PHONE_REQUIRED_MESSAGE); }
    finally { setBusy(false); }
  }
  async function later() {
    setBusy(true);
    try { await skip(); setHidden(true); } catch { /* required now */ } finally { setBusy(false); }
  }
  return (
    <Dialog open onOpenChange={(o) => { if (!o && state === "skippable") void later(); }}>
      <DialogContent className="max-w-sm" onInteractOutside={(e) => state === "required" && e.preventDefault()} onEscapeKeyDown={(e) => state === "required" && e.preventDefault()} data-phone-prompt>
        <DialogHeader>
          <DialogTitle className="font-display text-2xl">Add your phone number</DialogTitle>
          <DialogDescription>So the HBT team can reach you about sessions and programs. We never share it.</DialogDescription>
        </DialogHeader>
        <form onSubmit={submit} className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="prompt-phone">Mobile phone</Label>
            <Input id="prompt-phone" type="tel" inputMode="tel" autoComplete="tel" placeholder="10-digit US number" value={phone} onChange={(e) => { setPhone(e.target.value); setErr(""); }} required />
            {err && <p role="alert" className="text-xs text-destructive">{err}</p>}
          </div>
          <div className="flex flex-wrap justify-end gap-2">
            {state === "skippable" && <Button type="button" variant="ghost" disabled={busy} onClick={later}>Not now{left === 1 ? " (last time)" : ""}</Button>}
            <Button type="submit" disabled={busy}>Save</Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
