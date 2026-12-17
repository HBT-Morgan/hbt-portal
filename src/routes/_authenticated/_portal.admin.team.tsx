import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { inviteAdmin, listTeam, removeAdmin, resendAdminInvite } from "@/lib/team.functions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";

export const Route = createFileRoute("/_authenticated/_portal/admin/team")({
  head: () => ({ meta: [{ title: "Team | Admin" }, { name: "description", content: "Manage HBT Portal admins and invites." }] }),
  component: TeamAdmin,
});

const day = (iso?: string | null) => (iso ? new Date(iso).toLocaleDateString() : "-");
const when = (iso?: string | null) => (iso ? new Date(iso).toLocaleString() : "Never");

function TeamAdmin() {
  const listFn = useServerFn(listTeam);
  const team = useQuery({ queryKey: ["admin-team"], queryFn: () => listFn() });
  const resend = useServerFn(resendAdminInvite);
  const remove = useServerFn(removeAdmin);
  const [inviteOpen, setInviteOpen] = useState(false);
  const [confirm, setConfirm] = useState<{ userId: string; name: string; pending: boolean } | null>(null);
  const [busy, setBusy] = useState(false);

  async function doRemove() {
    if (!confirm) return;
    setBusy(true);
    try {
      await remove({ data: { userId: confirm.userId } });
      toast.success(confirm.pending ? "Invite cancelled" : `${confirm.name} no longer has admin access`);
      setConfirm(null);
      team.refetch();
    } catch (e) { toast.error((e as Error).message); } finally { setBusy(false); }
  }

  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-3xl font-semibold">Team</h1>
          <p className="mt-1 text-sm text-muted-foreground">People with admin access. New admins set up two-step sign-in before they can see any admin data.</p>
        </div>
        <Button onClick={() => setInviteOpen(true)}>Invite admin</Button>
      </div>

      {team.error && <p className="text-sm text-destructive">Couldn't load the team. Make sure you've verified two-step sign-in.</p>}

      <section className="rounded-xl border bg-card">
        <h2 className="border-b p-4 font-semibold">Admins</h2>
        <ul className="divide-y">
          {(team.data?.admins ?? []).map((a) => (
            <li key={a.userId} className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between">
              <div className="min-w-0">
                <p className="flex flex-wrap items-center gap-2 font-medium">
                  {a.name}
                  {a.owner && <Badge>Owner</Badge>}
                  {a.self && <Badge variant="outline">You</Badge>}
                </p>
                <p className="truncate text-sm text-muted-foreground">{a.email}</p>
                <p className="mt-1 text-xs text-muted-foreground">
                  <span className={a.mfa ? "text-primary" : ""}>{a.mfa ? "Two-step on" : "Two-step not yet"}</span>
                  {" · "}Last sign-in {when(a.lastSignIn)}{" · "}Added {day(a.addedAt)}{a.addedBy ? ` by ${a.addedBy}` : ""}
                </p>
              </div>
              {!a.owner && !a.self && (
                <Button size="sm" variant="outline" className="self-start text-destructive sm:self-auto" onClick={() => setConfirm({ userId: a.userId, name: a.name, pending: false })}>Remove admin access</Button>
              )}
            </li>
          ))}
          {team.isLoading && <li className="p-4 text-sm text-muted-foreground">Loading…</li>}
        </ul>
      </section>

      <section className="rounded-xl border bg-card">
        <h2 className="border-b p-4 font-semibold">Pending invites</h2>
        <ul className="divide-y">
          {(team.data?.pending ?? []).map((p) => (
            <li key={p.userId} className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between">
              <div className="min-w-0">
                <p className="font-medium">{p.name || p.email}</p>
                <p className="truncate text-sm text-muted-foreground">{p.email}</p>
                <p className="mt-1 text-xs text-muted-foreground">Sent {when(p.sentAt)}{p.addedBy ? ` by ${p.addedBy}` : ""} · {p.expired ? <span className="text-destructive">Expired</span> : `Expires ${day(p.expiresAt)}`}</p>
              </div>
              <div className="flex gap-2">
                <Button size="sm" variant="outline" onClick={async () => { try { await resend({ data: { userId: p.userId, redirectTo: window.location.origin } }); toast.success("Invite sent again"); team.refetch(); } catch (e) { toast.error((e as Error).message); } }}>Resend invite</Button>
                <Button size="sm" variant="ghost" onClick={() => setConfirm({ userId: p.userId, name: p.name || p.email, pending: true })}>Cancel invite</Button>
              </div>
            </li>
          ))}
          {!team.isLoading && !team.data?.pending.length && <li className="p-4 text-sm text-muted-foreground">No pending invites.</li>}
        </ul>
      </section>

      <InviteDialog open={inviteOpen} onOpenChange={setInviteOpen} onDone={() => team.refetch()} />

      <Dialog open={!!confirm} onOpenChange={(o) => !o && setConfirm(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{confirm?.pending ? `Cancel the invite for ${confirm?.name}?` : `Remove admin access for ${confirm?.name}?`}</DialogTitle>
            <DialogDescription>
              {confirm?.pending
                ? "The invite link stops working."
                : "They go back to their previous member or partner access, or their account is deactivated if they were only an admin. They're signed out of all devices right away."}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setConfirm(null)}>Keep</Button>
            <Button variant="destructive" disabled={busy} onClick={doRemove}>{confirm?.pending ? "Cancel invite" : "Remove access"}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function InviteDialog({ open, onOpenChange, onDone }: { open: boolean; onOpenChange: (o: boolean) => void; onDone: () => void }) {
  const invite = useServerFn(inviteAdmin);
  const [f, setF] = useState({ firstName: "", lastName: "", email: "" });
  const [busy, setBusy] = useState(false);
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      const r = await invite({ data: { ...f, redirectTo: window.location.origin } });
      toast.success(r.promoted ? "Existing account promoted to admin" : "Invite sent");
      setF({ firstName: "", lastName: "", email: "" });
      onOpenChange(false);
      onDone();
    } catch (err) { toast.error((err as Error).message); } finally { setBusy(false); }
  }
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Invite admin</DialogTitle>
          <DialogDescription>If this email already has a portal account, it becomes an admin and keeps its member or partner access. Otherwise we send a set-password invite that expires in 7 days.</DialogDescription>
        </DialogHeader>
        <form onSubmit={submit} className="space-y-3">
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1"><Label htmlFor="fn">First name</Label><Input id="fn" required value={f.firstName} onChange={(e) => setF({ ...f, firstName: e.target.value })} /></div>
            <div className="space-y-1"><Label htmlFor="ln">Last name</Label><Input id="ln" required value={f.lastName} onChange={(e) => setF({ ...f, lastName: e.target.value })} /></div>
          </div>
          <div className="space-y-1"><Label htmlFor="em">Email</Label><Input id="em" type="email" required value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} /></div>
          <DialogFooter><Button type="submit" disabled={busy}>{busy ? "Sending…" : "Send invite"}</Button></DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
