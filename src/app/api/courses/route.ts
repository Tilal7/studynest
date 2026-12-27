import { NextRequest } from "next/server";
import { searchPublishedCourses, createCourse } from "@/server/services/course-service";
import { createCourseSchema } from "@/lib/courses/schemas";
import { parseApiCourseDiscoveryQuery } from "@/lib/course-filters";
import { getCurrentUser } from "@/server/auth/current-user";
import { ServiceError } from "@/lib/api/service-error";
import { apiSuccess } from "@/lib/api/response";
import { handleRouteError } from "@/lib/api/handle-route";
import { assertTrustedOrigin, parseJsonBody } from "@/lib/api/mutation-request";

/**
 * Public catalogue - published courses only, with search, category/level
 * filters, sorting and pagination. See docs/API.md "GET /api/courses"
 * and "Catalogue discovery" for the full parameter reference, including
 * exactly which malformed inputs are rejected with `400` here (strict)
 * versus silently recovered by the browser-facing catalogue page
 * (lenient) - this route always uses the strict parser.
 */
export async function GET(request: NextRequest) {
  try {
    const parsed = parseApiCourseDiscoveryQuery(request.nextUrl.searchParams);
    if (!parsed.ok) {
      throw ServiceError.invalidRequest(parsed.message);
    }
    const { courses, pagination } = await searchPublishedCourses(parsed.value);
    return apiSuccess({ courses, pagination });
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
