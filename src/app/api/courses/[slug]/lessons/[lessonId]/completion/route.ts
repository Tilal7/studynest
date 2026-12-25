import { NextRequest } from "next/server";
import { setLessonCompletion } from "@/server/services/completion-service";
import { setCompletionSchema } from "@/lib/courses/completion-schemas";
import { getCurrentUser } from "@/server/auth/current-user";
import { apiSuccess } from "@/lib/api/response";
import { handleRouteError } from "@/lib/api/handle-route";
import { assertTrustedOrigin, parseJsonBody } from "@/lib/api/mutation-request";

type RouteParams = { params: Promise<{ slug: string; lessonId: string }> };

/**
 * Sets one lesson's completion to the requested desired state
 * (`completed: true`/`false`), not a toggle - repeating the same
 * request is always a no-op success. Returns the freshly recalculated,
 * authoritative progress for the whole course. See docs/API.md
 * "PUT /api/courses/[slug]/lessons/[lessonId]/completion".
 */
export async function PUT(request: NextRequest, { params }: RouteParams) {
  try {
    assertTrustedOrigin(request);
    const { slug, lessonId } = await params;
    const user = await getCurrentUser();
    const body = await parseJsonBody(request);
    const { completed } = setCompletionSchema.parse(body);
    const result = await setLessonCompletion(user, slug, lessonId, completed);
    return apiSuccess(result);
  } catch (error) {
    return handleRouteError(error);
  }
}
