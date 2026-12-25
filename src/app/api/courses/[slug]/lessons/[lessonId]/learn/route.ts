import { NextRequest } from "next/server";
import { getLessonForLearner } from "@/server/services/lesson-service";
import { getCurrentUser } from "@/server/auth/current-user";
import { apiSuccess } from "@/lib/api/response";
import { handleRouteError } from "@/lib/api/handle-route";

type RouteParams = { params: Promise<{ slug: string; lessonId: string }> };

export const dynamic = "force-dynamic";

/**
 * Full lesson content, curriculum, navigation and freshly derived
 * progress for the player - personalised per-actor (entitlement,
 * completion state) and therefore never cacheable by a shared cache;
 * `Cache-Control: private, no-store` is set explicitly here on top of
 * the route already being dynamic (it reads the session). See
 * docs/API.md "GET /api/courses/[slug]/lessons/[lessonId]/learn".
 */
export async function GET(_request: NextRequest, { params }: RouteParams) {
  try {
    const { slug, lessonId } = await params;
    const user = await getCurrentUser();
    const view = await getLessonForLearner(user, slug, lessonId);
    const response = apiSuccess(view);
    response.headers.set("Cache-Control", "private, no-store");
    return response;
  } catch (error) {
    return handleRouteError(error);
  }
}
