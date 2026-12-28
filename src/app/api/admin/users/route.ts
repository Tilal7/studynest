import { getUsersForAdmin } from "@/server/services/admin-service";
import { getCurrentUser } from "@/server/auth/current-user";
import { ServiceError } from "@/lib/api/service-error";
import { apiSuccess } from "@/lib/api/response";
import { handleRouteError } from "@/lib/api/handle-route";
import { Role } from "@prisma/client";

/** Every user on the platform - name/email/role/joined date only. See docs/API.md "GET /api/admin/users". */
export async function GET() {
  try {
    const user = await getCurrentUser();
    if (!user) throw ServiceError.unauthenticated();
    if (user.role !== Role.ADMIN) {
      throw ServiceError.forbidden("Administrator access required.");
    }
    const users = await getUsersForAdmin();
    return apiSuccess({ users });
  } catch (error) {
    return handleRouteError(error);
  }
}
