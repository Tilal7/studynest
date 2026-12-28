"use server";

import { redirect } from "next/navigation";
import { Role } from "@prisma/client";
import { requireRole } from "@/server/auth/current-user";
import { setCoursePublication, deleteCourse } from "@/server/services/course-service";
import { ServiceError } from "@/lib/api/service-error";

/**
 * Admin-specific wrappers around the shared course-publication/deletion
 * services. `requireRole(Role.ADMIN)` is checked here EXPLICITLY, even
 * though `setCoursePublication`/`deleteCourse` already permit an
 * instructor acting on their own course via `assertCanManageCourse` -
 * that ownership fallback must never let an instructor reach these
 * admin-only actions just because they happen to own the course named
 * in the form. This route only ever succeeds for an actual
 * administrator.
 */
export async function adminSetPublicationAction(formData: FormData): Promise<void> {
  const admin = await requireRole(Role.ADMIN);
  const slug = String(formData.get("slug") ?? "");
  const action = formData.get("action") === "PUBLISH" ? "PUBLISH" : "UNPUBLISH";

  try {
    await setCoursePublication(admin, slug, action);
  } catch (error) {
    if (error instanceof ServiceError) {
      redirect(`/admin/courses?error=${encodeURIComponent(error.message)}`);
    }
    throw error;
  }
  redirect(`/admin/courses?published=${action === "PUBLISH" ? "1" : "0"}`);
}

export async function adminDeleteCourseAction(formData: FormData): Promise<void> {
  const admin = await requireRole(Role.ADMIN);
  const slug = String(formData.get("slug") ?? "");

  try {
    await deleteCourse(admin, slug);
  } catch (error) {
    if (error instanceof ServiceError) {
      redirect(`/admin/courses?error=${encodeURIComponent(error.message)}`);
    }
    throw error;
  }
  redirect("/admin/courses?deleted=1");
}
