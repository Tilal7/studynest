import { NextRequest } from "next/server";
import { enrollInCourse } from "@/server/services/enrollment-service";
import { getCurrentUser } from "@/server/auth/current-user";
import { apiSuccess } from "@/lib/api/response";
import { handleRouteError } from "@/lib/api/handle-route";
import { assertTrustedOrigin } from "@/lib/api/mutation-request";

type RouteParams = { params: Promise<{ slug: string }> };

/**
 * Enrols the current student in a published course. Free and paid
 * courses take the identical path - no payment data is ever collected.
 * Idempotent: an already-enrolled student gets back their existing
 * enrolment as a 200 with `alreadyEnrolled: true`, not an error; a
 * brand-new enrolment is a 201. See docs/API.md
 * "POST /api/courses/[slug]/enroll".
 */
export async function POST(request: NextRequest, { params }: RouteParams) {
  try {
    assertTrustedOrigin(request);
    const { slug } = await params;
    const user = await getCurrentUser();
    const outcome = await enrollInCourse(user, slug);
    return apiSuccess(outcome, outcome.alreadyEnrolled ? 200 : 201);
  } catch (error) {
    return handleRouteError(error);
  }
}
