import type { Role } from "@prisma/client";

export type { Role };

/** The only shape of a User ever allowed to leave the server layer — never includes passwordHash. */
export type SafeUser = {
  id: string;
  name: string;
  email: string;
  role: Role;
};
