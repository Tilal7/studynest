import type { Metadata } from "next";
import Link from "next/link";
import { Role } from "@prisma/client";
import { requireRole } from "@/server/auth/current-user";
import { getPlatformSummary } from "@/server/services/admin-service";
import { DashboardShell } from "@/components/dashboard/dashboard-shell";
import { categoryMeta } from "@/lib/category-meta";

export const metadata: Metadata = { title: "Admin — StudyNest" };
export const dynamic = "force-dynamic";

export default async function AdminDashboardPage() {
  const user = await requireRole(Role.ADMIN);
  const summary = await getPlatformSummary();

  const stats = [
    { label: "Students", value: summary.totalStudents },
    { label: "Instructors", value: summary.totalInstructors },
    { label: "Administrators", value: summary.totalAdmins },
    { label: "Courses", value: summary.totalCourses },
    { label: "Lessons", value: summary.totalLessons },
    { label: "Enrolments", value: summary.totalEnrollments },
  ];

  return (
    <DashboardShell user={user} title="Platform overview">
      <div className="mb-6">
        <Link
          href="/admin/courses"
          className="inline-flex items-center justify-center rounded-lg border border-border px-5 py-2.5 text-sm font-semibold text-ink transition-colors hover:border-forest/50"
        >
          Manage courses
        </Link>
      </div>
      <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-6">
        {stats.map((stat) => (
          <div
            key={stat.label}
            className="rounded-xl border border-border bg-canvas-raised p-5 text-center"
          >
            <div className="font-heading text-3xl font-bold text-forest">
              {stat.value}
            </div>
            <div className="mt-1 text-sm text-ink-muted">{stat.label}</div>
          </div>
        ))}
      </div>

      <div className="mt-8 rounded-xl border border-border bg-canvas-raised p-6">
        <h2 className="font-heading text-lg font-bold text-ink">Courses by category</h2>
        <div className="mt-4 flex flex-col gap-3">
          {summary.coursesByCategory.map((entry) => {
            const meta = categoryMeta[entry.category];
            const widthPercent =
              summary.totalCourses === 0 ? 0 : (entry.count / summary.totalCourses) * 100;
            return (
              <div key={entry.category} className="flex items-center gap-3">
                <span
                  className="w-32 shrink-0 text-sm font-medium"
                  style={{ color: meta.accent }}
                >
                  {meta.label}
                </span>
                <div className="h-2 flex-1 overflow-hidden rounded-full bg-border">
                  <div
                    className="h-full rounded-full"
                    style={{ width: `${widthPercent}%`, backgroundColor: meta.accent }}
                  />
                </div>
                <span className="w-6 shrink-0 text-right text-sm text-ink-muted">
                  {entry.count}
                </span>
              </div>
            );
          })}
        </div>
      </div>
    </DashboardShell>
  );
}
