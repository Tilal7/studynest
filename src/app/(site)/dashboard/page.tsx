import { redirect } from "next/navigation";
import { requireUser } from "@/server/auth/current-user";
import { dashboardPathForRole } from "@/lib/auth/dashboard-path";

/** /dashboard has no content of its own - it authenticates the visitor, then sends them to their role's actual dashboard. */
export default async function DashboardIndexPage() {
  const user = await requireUser();
  redirect(dashboardPathForRole(user.role));
}
