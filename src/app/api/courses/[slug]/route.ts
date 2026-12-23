import { NextRequest } from "next/server";
import {
  getCourseForActor,
  updateCourse,
  deleteCourse,
} from "@/server/services/course-service";
import { updateCourseSchema } from "@/lib/courses/schemas";
import { getCurrentUser } from "@/server/auth/current-user";
import { apiSuccess } from "@/lib/api/response";
import { handleRouteError } from "@/lib/api/handle-route";
import { assertTrustedOrigin, parseJsonBody } from "@/lib/api/mutation-request";

type RouteParams = { params: Promise<{ slug: string }> };

/** Course detail, shaped by the actor's view permissions - see docs/API.md "GET /api/courses/[slug]". */
export async function GET(_request: NextRequest, { params }: RouteParams) {
  try {
    const { slug } = await params;
    const user = await getCurrentUser();
    const course = await getCourseForActor(slug, user);
    return apiSuccess(course);
  } catch (error) {
    return handleRouteError(error);
  }
}

/** Updates permitted fields on an authorised course. See docs/API.md "PATCH /api/courses/[slug]". */
export async function PATCH(request: NextRequest, { params }: RouteParams) {
  try {
    assertTrustedOrigin(request);
    const { slug } = await params;
    const user = await getCurrentUser();
    const body = await parseJsonBody(request);
    const input = updateCourseSchema.parse(body);
    const course = await updateCourse(user, slug, input);
    return apiSuccess(course);
  } catch (error) {
    return handleRouteError(error);
  }
}

/** Deletes an authorised course (cascades to its lessons and enrolments - see docs/API.md "DELETE /api/courses/[slug]"). */
export async function DELETE(request: NextRequest, { params }: RouteParams) {
  try {
    assertTrustedOrigin(request);
    const { slug } = await params;
    const user = await getCurrentUser();
    await deleteCourse(user, slug);
    return apiSuccess({ slug });
  } catch (error) {
    return handleRouteError(error);
  }
}
