import { Role } from "@prisma/client";

/** The one authorised landing page for each role, used after login/registration and by /dashboard's role router. */
export function dashboardPathForRole(role: Role): string {
  switch (role) {
    case Role.STUDENT:
      return "/dashboard/learning";
    case Role.INSTRUCTOR:
      return "/dashboard/courses";
    case Role.ADMIN:
      return "/admin";
  }
}
