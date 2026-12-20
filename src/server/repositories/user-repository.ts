import { prisma } from "@/lib/prisma";
import type { Role } from "@prisma/client";

/**
 * Direct Prisma access for the User model. Only this file selects
 * `passwordHash` — it exists purely for credential verification inside
 * the auth service, and is never returned from any other function here.
 */
export const userRepository = {
  /** For login: includes the password hash for credential verification. */
  async findByEmailWithPasswordHash(email: string) {
    return prisma.user.findUnique({
      where: { email },
      select: { id: true, name: true, email: true, role: true, passwordHash: true },
    });
  },

  /** For registration's pre-check and general lookups: never selects passwordHash. */
  async findByEmail(email: string) {
    return prisma.user.findUnique({
      where: { email },
      select: { id: true, name: true, email: true, role: true },
    });
  },

  async findById(id: string) {
    return prisma.user.findUnique({
      where: { id },
      select: { id: true, name: true, email: true, role: true },
    });
  },

  async create(data: { name: string; email: string; passwordHash: string; role: Role }) {
    return prisma.user.create({
      data,
      select: { id: true, name: true, email: true, role: true },
    });
  },

  /** Used only for opportunistic bcrypt-cost upgrades after a successful login. */
  async updatePasswordHash(id: string, passwordHash: string) {
    await prisma.user.update({ where: { id }, data: { passwordHash } });
  },
};
