import { createFileRoute, Link, Outlet } from "@tanstack/react-router";
import { useOrg } from "@/lib/portal";
import { UploadTray } from "@/components/admin/UploadTray";

export const Route = createFileRoute("/_authenticated/_portal/admin")({
  component: AdminLayout,
});

type Item = { to: string; label: string; exact?: boolean };
const items: Item[] = [
  { to: "/admin", label: "Dashboard", exact: true },
  { to: "/admin/courses", label: "MasterClass" },
  { to: "/admin/guides", label: "Guides & Tools" },
  { to: "/admin/podcast", label: "Podcast" },
  { to: "/admin/mend", label: "Healing Guide" },
  { to: "/admin/events", label: "Support Groups" },
  { to: "/admin/workshops", label: "Workshops" },
  { to: "/admin/programs", label: "Programs" },
  { to: "/admin/sessions", label: "1 on 1 Sessions" },
  { to: "/admin/therapists", label: "Therapists" },
  { to: "/admin/team", label: "Team" },
  { to: "/admin/security", label: "Security" },
  { to: "/admin/payments", label: "Payments" },
  { to: "/admin/payroll", label: "Payroll" },
  { to: "/admin/members", label: "Clients" },
  { to: "/admin/integrations", label: "Integrations" },
];

function AdminLayout() {
  const { isAdmin } = useOrg();
  if (!isAdmin) return <div className="mx-auto max-w-md p-16 text-center text-muted-foreground">This area is for the HBT team.</div>;
  return (
    <div className="mx-auto grid max-w-6xl gap-8 px-4 py-8 sm:px-6 md:grid-cols-[180px_1fr]">
      <nav className="flex gap-1 overflow-x-auto md:flex-col">
        {items.map((i) => (
          <Link
            key={i.to}
            to={i.to as "/admin"}
            activeOptions={{ exact: !!i.exact }}
            className="whitespace-nowrap rounded-md px-3 py-2 text-sm text-muted-foreground hover:bg-accent hover:text-foreground"
            activeProps={{ className: "whitespace-nowrap rounded-md bg-accent px-3 py-2 text-sm font-semibold text-foreground" }}
          >
            {i.label}
          </Link>
        ))}
      </nav>
      <div className="min-w-0">
        <Outlet />
      </div>
      <UploadTray />
    </div>
  );
}
