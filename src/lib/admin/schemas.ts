import { z } from "zod";
import { Role } from "@prisma/client";

/** `.strict()` - an unexpected field (e.g. a forged `userId` or `id` meant to redirect the mutation at a different target than the URL already names) fails validation loudly rather than being silently dropped. */
export const changeUserRoleSchema = z
  .object({
    role: z.enum(Role, { message: "Choose a valid role." }),
  })
  .strict();

export type ChangeUserRoleInput = z.infer<typeof changeUserRoleSchema>;
