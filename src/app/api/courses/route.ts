import { NextRequest } from "next/server";
import { getPublishedCourses, createCourse } from "@/server/services/course-service";
import { createCourseSchema } from "@/lib/courses/schemas";
import { parseCourseFilters } from "@/lib/course-filters";
import { getCurrentUser } from "@/server/auth/current-user";
import { ServiceError } from "@/lib/api/service-error";
import { apiSuccess } from "@/lib/api/response";
import { handleRouteError } from "@/lib/api/handle-route";
import { assertTrustedOrigin, parseJsonBody } from "@/lib/api/mutation-request";

/** Public catalogue - published courses only. See docs/API.md "GET /api/courses". */
export async function GET(request: NextRequest) {
  try {
    const parsed = parseCourseFilters(request.nextUrl.searchParams);
    if (!parsed.ok) {
      throw ServiceError.invalidRequest(parsed.message);
    }
    const courses = await getPublishedCourses(parsed.value);
    return apiSuccess({ courses });
  } catch (error) {
    return handleRouteError(error);
  }
}

/** Creates a new DRAFT course owned by the authenticated instructor. See docs/API.md "POST /api/courses". */
export async function POST(request: NextRequest) {
  try {
    assertTrustedOrigin(request);
    const user = await getCurrentUser();
    const body = await parseJsonBody(request);
    const input = createCourseSchema.parse(body);
    const course = await createCourse(user, input);
    return apiSuccess(course, 201);
  } catch (error) {
    return handleRouteError(error);
  }
}
