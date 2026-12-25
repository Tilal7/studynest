import { getEnrollmentsForStudent } from "@/server/services/enrollment-service";
import { getCurrentUser } from "@/server/auth/current-user";
import { ServiceError } from "@/lib/api/service-error";
import { apiSuccess } from "@/lib/api/response";
import { handleRouteError } from "@/lib/api/handle-route";
import { Role } from "@prisma/client";

/** The verified student's own enrolments, with freshly derived progress. See docs/API.md "GET /api/student/enrollments". */
export async function GET() {
  try {
    const user = await getCurrentUser();
    if (!user) throw ServiceError.unauthenticated();
    if (user.role !== Role.STUDENT) {
      throw ServiceError.forbidden("Only students have an enrolments list.");
    }
    const enrollments = await getEnrollmentsForStudent(user.id);
    return apiSuccess({ enrollments });
  } catch (error) {
    return handleRouteError(error);
  }
}
