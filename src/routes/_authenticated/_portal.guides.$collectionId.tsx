import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { Download, ExternalLink, FileText, Lock } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { useOrg } from "@/lib/portal";
import { Button } from "@/components/ui/button";

export const Route = createFileRoute("/_authenticated/_portal/guides/$collectionId")({
  head: () => ({
    meta: [
      { title: "Guides & Tools" },
      { name: "description", content: "Files in this collection." },
      { property: "og:title", content: "Download collection" },
      { property: "og:description", content: "Files in this collection." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: Collection,
});

function Collection() {
  const { collectionId } = Route.useParams();
  const { org, userId } = useOrg();
  const { data, isLoading } = useQuery({
    queryKey: ["collection", collectionId, userId],
    queryFn: async () => {
      const [{ data: col }, { data: ok }, { data: files }] = await Promise.all([
        supabase.from("download_collections").select("*").eq("id", collectionId).eq("org_id", org.id).maybeSingle(),
        supabase.rpc("has_collection_access", { _uid: userId, _collection: collectionId }),
        supabase.from("download_files").select("*").eq("collection_id", collectionId).order("position"),
      ]);
      return { col, ok: !!ok, files: files ?? [] };
    },
  });

  async function open(f: { id: string; file_path: string | null; external_url: string | null }) {
    void supabase.rpc("record_download_access", { _file: f.id });
    if (f.external_url) { window.open(f.external_url, "_blank", "noopener,noreferrer"); return; }
    if (!f.file_path) return;
    const { data: s, error } = await supabase.storage.from("downloads").createSignedUrl(f.file_path, 60 * 10, { download: true });
    if (error || !s) { toast.error("This file isn't available to you."); return; }
    window.location.href = s.signedUrl;
  }

  if (isLoading) return <main className="p-10 text-muted-foreground">Loading…</main>;
  if (!data?.col) return <main className="p-10 text-muted-foreground">Collection not found.</main>;
  return (
    <main className="mx-auto max-w-3xl px-4 py-8 sm:px-6 sm:py-12">
      <Link to="/guides" className="text-sm text-muted-foreground hover:text-foreground">← Guides &amp; Tools</Link>
      <h1 className="mt-2 text-3xl font-semibold">{data.col.title}</h1>
      {data.col.description && <p className="mt-2 text-muted-foreground">{data.col.description}</p>}
      {!data.ok ? (
        <div className="mt-8 flex items-center gap-3 rounded-2xl border bg-card p-6"><Lock className="h-5 w-5" /> This collection is locked.</div>
      ) : (
        <ul className="mt-8 divide-y rounded-2xl border bg-card">
          {data.files.length === 0 && <li className="p-5 text-muted-foreground">Files will appear here soon.</li>}
          {data.files.map((f) => (
            <li key={f.id} className="flex items-center gap-4 p-4 sm:p-5">
              <FileText className="h-5 w-5 shrink-0 text-primary" />
              <div className="min-w-0 flex-1">
                <p className="font-medium">{f.title}</p>
                {f.description && <p className="text-sm text-muted-foreground">{f.description}</p>}
                {f.file_type && <p className="text-xs uppercase text-muted-foreground">{f.file_type}</p>}
              </div>
              <Button size="sm" onClick={() => open(f)}>
                {f.external_url ? <><ExternalLink className="h-4 w-4" /> Open</> : <><Download className="h-4 w-4" /> Download</>}
              </Button>
            </li>
          ))}
        </ul>
      )}
    </main>
  );
}
