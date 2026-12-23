import { getCoursesForInstructor } from "@/server/services/course-service";
import { getCurrentUser } from "@/server/auth/current-user";
import { ServiceError } from "@/lib/api/service-error";
import { apiSuccess } from "@/lib/api/response";
import { handleRouteError } from "@/lib/api/handle-route";
import { Role } from "@prisma/client";

/** The verified instructor's own courses, including drafts. See docs/API.md "GET /api/instructor/courses". */
export async function GET() {
  try {
    const user = await getCurrentUser();
    if (!user) throw ServiceError.unauthenticated();
    if (user.role !== Role.INSTRUCTOR) {
      throw ServiceError.forbidden("Only instructors have a course-management list.");
    }
    const courses = await getCoursesForInstructor(user.id);
    return apiSuccess({ courses });
  } catch (error) {
    return handleRouteError(error);
  }
}
