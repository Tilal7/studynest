import { NextRequest } from "next/server";
import { updateLesson, deleteLesson } from "@/server/services/lesson-service";
import { updateLessonSchema } from "@/lib/courses/lesson-schemas";
import { getCurrentUser } from "@/server/auth/current-user";
import { apiSuccess } from "@/lib/api/response";
import { handleRouteError } from "@/lib/api/handle-route";
import { assertTrustedOrigin, parseJsonBody } from "@/lib/api/mutation-request";

type RouteParams = { params: Promise<{ slug: string; lessonId: string }> };

/** Updates an authorised lesson. See docs/API.md "PATCH /api/courses/[slug]/lessons/[lessonId]". */
export async function PATCH(request: NextRequest, { params }: RouteParams) {
  try {
    assertTrustedOrigin(request);
    const { slug, lessonId } = await params;
    const user = await getCurrentUser();
    const body = await parseJsonBody(request);
    const input = updateLessonSchema.parse(body);
    const lesson = await updateLesson(user, slug, lessonId, input);
    return apiSuccess(lesson);
  } catch (error) {
    return handleRouteError(error);
  }
}

/** Deletes an authorised lesson. See docs/API.md "DELETE /api/courses/[slug]/lessons/[lessonId]". */
export async function DELETE(request: NextRequest, { params }: RouteParams) {
  try {
    assertTrustedOrigin(request);
    const { slug, lessonId } = await params;
    const user = await getCurrentUser();
    await deleteLesson(user, slug, lessonId);
    return apiSuccess({ lessonId });
  } catch (error) {
    return handleRouteError(error);
  }
}
