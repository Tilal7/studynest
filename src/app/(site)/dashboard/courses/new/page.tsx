import type { Metadata } from "next";
import { Role } from "@prisma/client";
import { requireRole } from "@/server/auth/current-user";
import { DashboardShell } from "@/components/dashboard/dashboard-shell";
import { CreateCourseForm } from "./create-course-form";

export const metadata: Metadata = { title: "Create Course — StudyNest" };
export const dynamic = "force-dynamic";

export default async function NewCoursePage() {
  const user = await requireRole(Role.INSTRUCTOR);

  return (
    <DashboardShell user={user} title="Create a course">
      <div className="max-w-2xl rounded-xl border border-border bg-canvas-raised p-6 sm:p-8">
        <CreateCourseForm />
      </div>
    </DashboardShell>
  );
}
