import { prisma } from "@/lib/prisma";

export const sessionRepository = {
  async create(data: { tokenHash: string; userId: string; expiresAt: Date }) {
    return prisma.session.create({ data });
  },

  /** Looks up a session by its token digest, including only safe User fields — never passwordHash. */
  async findByTokenHash(tokenHash: string) {
    return prisma.session.findUnique({
      where: { tokenHash },
      select: {
        id: true,
        expiresAt: true,
        user: { select: { id: true, name: true, email: true, role: true } },
      },
    });
  },

  async deleteByTokenHash(tokenHash: string) {
    // deleteMany rather than delete: a logout retry or a token that
    // was already cleaned up as expired should be a no-op, not a
    // thrown "record not found" error.
    await prisma.session.deleteMany({ where: { tokenHash } });
  },

  /** Best-effort cleanup — only ever removes rows that are already expired, never active sessions. */
  async deleteExpired(now: Date = new Date()) {
    await prisma.session.deleteMany({ where: { expiresAt: { lte: now } } });
  },
};
