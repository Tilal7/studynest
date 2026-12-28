import type { Metadata } from "next";
import { Role } from "@prisma/client";
import { requireRole } from "@/server/auth/current-user";
import { getUsersForAdmin } from "@/server/services/admin-service";
import { DashboardShell } from "@/components/dashboard/dashboard-shell";
import { AdminNav } from "@/components/admin/admin-nav";
import { RoleChangeControl } from "@/components/admin/role-change-control";
import { formatDate } from "@/lib/format-date";

export const metadata: Metadata = { title: "Manage Users — StudyNest" };
export const dynamic = "force-dynamic";

const roleLabel: Record<Role, string> = {
  STUDENT: "Student",
  INSTRUCTOR: "Instructor",
  ADMIN: "Administrator",
};

export default async function AdminUsersPage() {
  const admin = await requireRole(Role.ADMIN);
  const users = await getUsersForAdmin();

  return (
    <DashboardShell user={admin} title="Manage users">
      <AdminNav current="users" />

      <div className="overflow-x-auto rounded-xl border border-border">
        <table className="w-full min-w-[640px] text-left text-sm">
          <thead className="border-b border-border bg-canvas-raised">
            <tr>
              <th scope="col" className="px-4 py-3 font-semibold text-ink">
                Name
              </th>
              <th scope="col" className="px-4 py-3 font-semibold text-ink">
                Email
              </th>
              <th scope="col" className="px-4 py-3 font-semibold text-ink">
                Joined
              </th>
              <th scope="col" className="px-4 py-3 font-semibold text-ink">
                Role
              </th>
            </tr>
          </thead>
          <tbody>
            {users.map((user) => {
              const isCurrentAdmin = user.id === admin.id;
              return (
                <tr key={user.id} className="border-b border-border last:border-0">
                  <td className="px-4 py-3 font-medium text-ink">
                    {user.name}
                    {isCurrentAdmin && (
                      <span className="ml-2 rounded-full bg-forest/10 px-2 py-0.5 text-xs font-semibold text-forest">
                        You
                      </span>
                    )}
                  </td>
                  <td className="max-w-[220px] truncate px-4 py-3 text-ink-muted">
                    {user.email}
                  </td>
                  <td className="whitespace-nowrap px-4 py-3 text-ink-muted">
                    {formatDate(user.createdAt)}
                  </td>
                  <td className="px-4 py-3">
                    {isCurrentAdmin ? (
                      <span className="text-ink-muted">
                        {roleLabel[user.role]} (cannot change your own role)
                      </span>
                    ) : (
                      <RoleChangeControl
                        userId={user.id}
                        currentRole={user.role}
                        userName={user.name}
                      />
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </DashboardShell>
  );
}
