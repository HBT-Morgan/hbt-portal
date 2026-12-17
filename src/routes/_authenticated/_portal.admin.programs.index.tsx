import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { GripVertical } from "lucide-react";
import { useOrg } from "@/lib/portal";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { AUDIENCE_LABEL, formatDollars, STATUS_LABEL, type Audience, type ProgramStatus } from "@/lib/programs";
import { countInclusions, inclusionsOf, useProgramCatalog } from "@/components/admin/programs-data";
import { archiveProgram, duplicateProgram, programHolderCounts, reorderPrograms } from "@/lib/programs.functions";

export const Route = createFileRoute("/_authenticated/_portal/admin/programs/")({
  head: () => ({ meta: [{ title: "Programs | Admin" }, { name: "description", content: "Programs, what they include and who holds them." }] }),
  component: ProgramsAdmin,
});

function ProgramsAdmin() {
  const { org } = useOrg();
  const qc = useQueryClient();
  const nav = useNavigate();
  const { data: cat } = useProgramCatalog(org.id);
  const countsFn = useServerFn(programHolderCounts);
  const { data: counts } = useQuery({ queryKey: ["admin-program-holders", org.id], queryFn: () => countsFn() });
  const reorder = useServerFn(reorderPrograms), dup = useServerFn(duplicateProgram), arch = useServerFn(archiveProgram);
  const [order, setOrder] = useState<string[]>([]);
  const [drag, setDrag] = useState<string | null>(null);
  const [showArchived, setShowArchived] = useState(false);
  useEffect(() => { if (cat) setOrder(cat.programs.map((p) => p.id)); }, [cat]);
  const refresh = () => { qc.invalidateQueries({ queryKey: ["admin-programs", org.id] }); qc.invalidateQueries({ queryKey: ["admin-program-holders", org.id] }); qc.invalidateQueries({ queryKey: ["member-access"] }); };

  async function drop(target: string) {
    if (!drag || drag === target) return;
    const next = order.filter((x) => x !== drag);
    next.splice(next.indexOf(target), 0, drag);
    setOrder(next); setDrag(null);
    try { await reorder({ data: { ids: next } }); refresh(); } catch (e) { toast.error(e instanceof Error ? e.message : "Could not reorder"); }
  }
  async function run(fn: () => Promise<unknown>, ok: string) { try { await fn(); toast.success(ok); refresh(); } catch (e) { toast.error(e instanceof Error ? e.message : "Failed"); } }

  const rows = order.map((id) => cat?.programs.find((p) => p.id === id)).filter((p): p is NonNullable<typeof p> => !!p).filter((p) => showArchived || p.status !== "archived");
  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-3xl font-semibold">Programs</h1>
        <Button asChild><Link to="/admin/programs/$programId" params={{ programId: "new" }}>New program</Link></Button>
      </div>
      <p className="mt-2 text-sm text-muted-foreground">A program bundles MasterClasses, groups, workshops, 1-on-1 sessions, Guides &amp; Tools and the podcast. Granting it (Stripe, GoHighLevel or by hand) unlocks everything it includes. Live programs show on members' Home in this order; drag to reorder.</p>
      <div className="mt-6 overflow-x-auto rounded-xl border bg-card">
        <table className="w-full min-w-[720px] text-sm">
          <thead className="border-b text-left text-xs uppercase tracking-wide text-muted-foreground">
            <tr><th className="w-8 p-3" /><th className="p-3">Name</th><th className="p-3">Audience</th><th className="p-3">Price</th><th className="p-3">Includes</th><th className="p-3">Members</th><th className="p-3">Status</th><th className="p-3" /></tr>
          </thead>
          <tbody>
            {rows.map((p) => (
              <tr key={p.id} draggable onDragStart={() => setDrag(p.id)} onDragOver={(e) => e.preventDefault()} onDrop={() => drop(p.id)} className={`border-b last:border-0 ${drag === p.id ? "opacity-50" : ""}`} data-program-row={p.slug}>
                <td className="cursor-grab p-3 text-muted-foreground"><GripVertical className="h-4 w-4" aria-label="Drag to reorder" /></td>
                <td className="p-3">
                  <Link to="/admin/programs/$programId" params={{ programId: p.id }} className="font-semibold hover:underline">{p.name}</Link>
                  {p.most_chosen && <Badge className="ml-2">Most chosen</Badge>}
                  <p className="font-mono text-xs text-muted-foreground">{p.slug}</p>
                </td>
                <td className="p-3">{p.audience ? AUDIENCE_LABEL[p.audience as Audience] : "-"}</td>
                <td className="p-3">{formatDollars(p.price_cents) || "-"}{p.compare_at_cents ? <span className="ml-1 text-xs text-muted-foreground line-through">{formatDollars(p.compare_at_cents)}</span> : null}</td>
                <td className="p-3">{cat ? countInclusions(inclusionsOf(cat, p.id)) : 0}</td>
                <td className="p-3">{counts?.[p.id] ?? 0}</td>
                <td className="p-3"><Badge variant={p.status === "live" ? "default" : "secondary"}>{STATUS_LABEL[p.status as ProgramStatus]}</Badge></td>
                <td className="whitespace-nowrap p-3 text-right">
                  <Button size="sm" variant="ghost" onClick={() => run(async () => { const r = await dup({ data: { id: p.id } }); nav({ to: "/admin/programs/$programId", params: { programId: r.id } }); }, "Program duplicated as a draft")}>Duplicate</Button>
                  {p.status === "archived"
                    ? <Button size="sm" variant="ghost" onClick={() => run(() => arch({ data: { id: p.id, mode: "restore" } }), "Restored as draft")}>Restore</Button>
                    : p.slug !== "therapy-session" && <Button size="sm" variant="ghost" onClick={() => confirm(`Archive ${p.name}? It leaves Home; members who hold it keep their access.`) && run(() => arch({ data: { id: p.id, mode: "archive" } }), "Program archived")}>Archive</Button>}
                </td>
              </tr>
            ))}
            {cat && rows.length === 0 && <tr><td colSpan={8} className="p-6 text-center text-muted-foreground">No programs yet.</td></tr>}
          </tbody>
        </table>
      </div>
      <label className="mt-3 flex items-center gap-2 text-sm text-muted-foreground"><input type="checkbox" checked={showArchived} onChange={(e) => setShowArchived(e.target.checked)} /> Show archived</label>
    </div>
  );
}
