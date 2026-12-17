import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useState, type FormEvent } from "react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { slugify, useOrg } from "@/lib/portal";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

export const Route = createFileRoute("/_authenticated/_portal/admin/courses/")({
  head: () => ({ meta: [{ title: "Courses | Admin" }] }),
  component: CoursesAdmin,
});

function CoursesAdmin() {
  const { org } = useOrg();
  const navigate = useNavigate();
  const [title, setTitle] = useState("");
  const { data: courses } = useQuery({
    queryKey: ["admin-courses", org.id],
    queryFn: async () => (await supabase.from("courses").select("*").eq("org_id", org.id).order("position")).data ?? [],
  });

  async function create(e: FormEvent) {
    e.preventDefault();
    if (!title.trim()) return;
    const { data, error } = await supabase
      .from("courses")
      .insert({ org_id: org.id, title: title.trim(), slug: slugify(title) || `course-${Date.now()}`, position: courses?.length ?? 0 })
      .select("id")
      .single();
    if (error) { toast.error(error.message); return; }
    navigate({ to: "/admin/courses/$courseId", params: { courseId: data.id } });
  }

  return (
    <div>
      <h1 className="text-3xl font-semibold">Courses</h1>
      <form onSubmit={create} className="mt-6 flex gap-2">
        <Input placeholder="New course title" value={title} onChange={(e) => setTitle(e.target.value)} />
        <Button>Create course</Button>
      </form>
      <div className="mt-6 divide-y rounded-xl border bg-card">
        {courses?.map((c) => (
          <Link
            key={c.id}
            to="/admin/courses/$courseId"
            params={{ courseId: c.id }}
            className="flex items-center justify-between p-4 hover:bg-accent"
          >
            <div>
              <p className="font-medium">{c.title}</p>
              <p className="text-xs text-muted-foreground">/{c.slug}</p>
            </div>
            <div className="flex gap-2 text-xs">
              <span className={`rounded-full px-2 py-0.5 ${c.status === "published" ? "bg-success/15 text-success" : "bg-muted text-muted-foreground"}`}>
                {c.status}
              </span>
              {c.show_when_locked && <span className="rounded-full bg-muted px-2 py-0.5 text-muted-foreground">shown when locked</span>}
            </div>
          </Link>
        ))}
        {courses?.length === 0 && <p className="p-4 text-sm text-muted-foreground">No courses yet.</p>}
      </div>
    </div>
  );
}
