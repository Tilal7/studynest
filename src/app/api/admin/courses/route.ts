import { getCoursesForAdmin } from "@/server/services/course-service";
import { getCurrentUser } from "@/server/auth/current-user";
import { ServiceError } from "@/lib/api/service-error";
import { apiSuccess } from "@/lib/api/response";
import { handleRouteError } from "@/lib/api/handle-route";
import { Role } from "@prisma/client";

/** Every course on the platform, including drafts, with its owning instructor. See docs/API.md "GET /api/admin/courses". */
export async function GET() {
  try {
    const user = await getCurrentUser();
    if (!user) throw ServiceError.unauthenticated();
    if (user.role !== Role.ADMIN) {
      throw ServiceError.forbidden("Administrator access required.");
    }
    const courses = await getCoursesForAdmin();
    return apiSuccess({ courses });
  } catch (error) {
    return handleRouteError(error);
  }
}
