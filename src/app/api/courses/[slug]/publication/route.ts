import { NextRequest } from "next/server";
import { setCoursePublication } from "@/server/services/course-service";
import { publicationActionSchema } from "@/lib/courses/schemas";
import { getCurrentUser } from "@/server/auth/current-user";
import { apiSuccess } from "@/lib/api/response";
import { handleRouteError } from "@/lib/api/handle-route";
import { assertTrustedOrigin, parseJsonBody } from "@/lib/api/mutation-request";

type RouteParams = { params: Promise<{ slug: string }> };

/** Publishes or unpublishes an authorised course. See docs/API.md "PATCH /api/courses/[slug]/publication". */
export async function PATCH(request: NextRequest, { params }: RouteParams) {
  try {
    assertTrustedOrigin(request);
    const { slug } = await params;
    const user = await getCurrentUser();
    const body = await parseJsonBody(request);
    const { action } = publicationActionSchema.parse(body);
    const course = await setCoursePublication(user, slug, action);
    return apiSuccess(course);
  } catch (error) {
    return handleRouteError(error);
  }
}
