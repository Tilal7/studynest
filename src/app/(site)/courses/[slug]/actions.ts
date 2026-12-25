"use server";

import { redirect } from "next/navigation";
import { getCurrentUser } from "@/server/auth/current-user";
import { enrollInCourse } from "@/server/services/enrollment-service";
import { ServiceError } from "@/lib/api/service-error";

/**
 * Enrols the current student in a course and redirects back to the same
 * page - the course-detail page then re-reads the student's enrolment
 * status fresh (it never trusts a client-side flag for this), so the
 * `?enrolled=1` query param only drives a transient success banner, not
 * the actual Enrol/Continue state.
 */
export async function enrollAction(formData: FormData): Promise<void> {
  const slug = String(formData.get("slug") ?? "");
  const user = await getCurrentUser();

  try {
    await enrollInCourse(user, slug);
  } catch (error) {
    if (error instanceof ServiceError) {
      redirect(`/courses/${slug}?error=${encodeURIComponent(error.message)}`);
    }
    throw error;
  }
  redirect(`/courses/${slug}?enrolled=1`);
}
