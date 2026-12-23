import { NextRequest } from "next/server";
import { reorderLessons } from "@/server/services/lesson-service";
import { reorderLessonsSchema } from "@/lib/courses/lesson-schemas";
import { getCurrentUser } from "@/server/auth/current-user";
import { apiSuccess } from "@/lib/api/response";
import { handleRouteError } from "@/lib/api/handle-route";
import { assertTrustedOrigin, parseJsonBody } from "@/lib/api/mutation-request";

type RouteParams = { params: Promise<{ slug: string }> };

/** Atomically reorders every lesson in an authorised course. See docs/API.md "PATCH /api/courses/[slug]/lessons/reorder". */
export async function PATCH(request: NextRequest, { params }: RouteParams) {
  try {
    assertTrustedOrigin(request);
    const { slug } = await params;
    const user = await getCurrentUser();
    const body = await parseJsonBody(request);
    const { lessonIds } = reorderLessonsSchema.parse(body);
    const lessons = await reorderLessons(user, slug, lessonIds);
    return apiSuccess({ lessons });
  } catch (error) {
    return handleRouteError(error);
  }
}
