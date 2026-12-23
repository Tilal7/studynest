import { NextRequest } from "next/server";
import { getLessonsForActor, createLesson } from "@/server/services/lesson-service";
import { createLessonSchema } from "@/lib/courses/lesson-schemas";
import { getCurrentUser } from "@/server/auth/current-user";
import { apiSuccess } from "@/lib/api/response";
import { handleRouteError } from "@/lib/api/handle-route";
import { assertTrustedOrigin, parseJsonBody } from "@/lib/api/mutation-request";

type RouteParams = { params: Promise<{ slug: string }> };

/** Lesson list, shaped by the actor's permissions - full rows for the owner/admin, outline-only (id/title/position) otherwise. See docs/API.md "GET /api/courses/[slug]/lessons". */
export async function GET(_request: NextRequest, { params }: RouteParams) {
  try {
    const { slug } = await params;
    const user = await getCurrentUser();
    const { lessons } = await getLessonsForActor(slug, user);
    return apiSuccess({ lessons });
  } catch (error) {
    return handleRouteError(error);
  }
}

/** Creates a lesson in an authorised course, appended at the end. See docs/API.md "POST /api/courses/[slug]/lessons". */
export async function POST(request: NextRequest, { params }: RouteParams) {
  try {
    assertTrustedOrigin(request);
    const { slug } = await params;
    const user = await getCurrentUser();
    const body = await parseJsonBody(request);
    const input = createLessonSchema.parse(body);
    const lesson = await createLesson(user, slug, input);
    return apiSuccess(lesson, 201);
  } catch (error) {
    return handleRouteError(error);
  }
}
