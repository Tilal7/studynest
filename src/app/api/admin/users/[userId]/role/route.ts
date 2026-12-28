import { NextRequest } from "next/server";
import { changeUserRole } from "@/server/services/admin-service";
import { changeUserRoleSchema } from "@/lib/admin/schemas";
import { getCurrentUser } from "@/server/auth/current-user";
import { ServiceError } from "@/lib/api/service-error";
import { apiSuccess } from "@/lib/api/response";
import { handleRouteError } from "@/lib/api/handle-route";
import { assertTrustedOrigin, parseJsonBody } from "@/lib/api/mutation-request";
import { Role } from "@prisma/client";

type RouteParams = { params: Promise<{ userId: string }> };

/**
 * Changes a user's role. See docs/API.md "PATCH /api/admin/users/[userId]/role"
 * for the full guard sequence (`changeUserRole` is the authoritative
 * implementation - every check documented there is enforced here, not
 * just in the admin UI).
 */
export async function PATCH(request: NextRequest, { params }: RouteParams) {
  try {
    assertTrustedOrigin(request);
    const { userId } = await params;
    const actor = await getCurrentUser();
    if (!actor) throw ServiceError.unauthenticated();
    if (actor.role !== Role.ADMIN) {
      throw ServiceError.forbidden("Administrator access required.");
    }

    const body = await parseJsonBody(request);
    const { role } = changeUserRoleSchema.parse(body);
    const updated = await changeUserRole(actor, userId, role);
    return apiSuccess({ user: updated });
  } catch (error) {
    return handleRouteError(error);
  }
}
