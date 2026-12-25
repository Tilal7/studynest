"use server";

import { redirect } from "next/navigation";
import { getCurrentUser } from "@/server/auth/current-user";
import { setLessonCompletion } from "@/server/services/completion-service";
import { ServiceError } from "@/lib/api/service-error";

/**
 * Sets one lesson's completion to the requested desired state and
 * redirects back to the same lesson - the player then re-derives
 * progress/curriculum ticks fresh from the database on that reload,
 * never from a client-held counter.
 */
export async function setCompletionAction(formData: FormData): Promise<void> {
  const slug = String(formData.get("slug") ?? "");
  const lessonId = String(formData.get("lessonId") ?? "");
  const completed = formData.get("completed") === "true";
  const user = await getCurrentUser();

  try {
    await setLessonCompletion(user, slug, lessonId, completed);
  } catch (error) {
    if (error instanceof ServiceError) {
      redirect(`/learn/${slug}/${lessonId}?error=${encodeURIComponent(error.message)}`);
    }
    throw error;
  }
  redirect(`/learn/${slug}/${lessonId}`);
}
