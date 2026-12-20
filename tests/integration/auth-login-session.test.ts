import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { PrismaBetterSqlite3 } from "@prisma/adapter-better-sqlite3";
import { PrismaClient } from "@prisma/client";
import {
  applyMigrations,
  createTestDatabaseUrl,
  destroyTestDatabase,
} from "./helpers/test-db";

describe("authenticateUser and session lifecycle", () => {
  let dbUrl: string;
  let checkClient: PrismaClient;
  let registerUser: (typeof import("@/server/services/auth-service"))["registerUser"];
  let authenticateUser: (typeof import("@/server/services/auth-service"))["authenticateUser"];
  let validateSession: (typeof import("@/server/services/session-service"))["validateSession"];
  let invalidateSession: (typeof import("@/server/services/session-service"))["invalidateSession"];
  let registerSchema: (typeof import("@/lib/auth/schemas"))["registerSchema"];
  let loginSchema: (typeof import("@/lib/auth/schemas"))["loginSchema"];

  const email = "session.user@example.com";
  const password = "SecurePass123!";

  beforeAll(async () => {
    dbUrl = createTestDatabaseUrl();
    applyMigrations(dbUrl);
    process.env.DATABASE_URL = dbUrl;

    checkClient = new PrismaClient({ adapter: new PrismaBetterSqlite3({ url: dbUrl }) });
    ({ registerUser, authenticateUser } = await import("@/server/services/auth-service"));
    ({ validateSession, invalidateSession } =
      await import("@/server/services/session-service"));
    ({ registerSchema, loginSchema } = await import("@/lib/auth/schemas"));

    const parsed = registerSchema.parse({
      name: "Session User",
      email,
      password,
      confirmPassword: password,
      role: "STUDENT",
    });
    await registerUser(parsed);
  });

  afterEach(async () => {
    // Login-attempt state must not leak between test cases in this file.
    await checkClient.loginAttempt.deleteMany();
  });

  afterAll(async () => {
    await checkClient.$disconnect();
    destroyTestDatabase(dbUrl);
  });

  it("logs in with valid seeded credentials and issues a session", async () => {
    const result = await authenticateUser(loginSchema.parse({ email, password }));
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.user.email).toBe(email);
      expect(typeof result.token).toBe("string");
      expect(result.token.length).toBeGreaterThan(20);
    }
  });

  it("rejects a wrong password with the generic message", async () => {
    const result = await authenticateUser(
      loginSchema.parse({ email, password: "WrongPassword1!" }),
    );
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toBe("INVALID");
  });

  it("rejects a nonexistent email with the identical generic message", async () => {
    const result = await authenticateUser(
      loginSchema.parse({ email: "nobody-here@example.com", password: "whatever123" }),
    );
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toBe("INVALID");
  });

  it("never exposes passwordHash on a successful login result", async () => {
    const result = await authenticateUser(loginSchema.parse({ email, password }));
    expect(JSON.stringify(result)).not.toMatch(/\$2[aby]\$/);
  });

  it("a valid session token validates to the correct user", async () => {
    const result = await authenticateUser(loginSchema.parse({ email, password }));
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    const user = await validateSession(result.token);
    expect(user?.email).toBe(email);
  });

  it("rejects a malformed/unknown session token", async () => {
    const user = await validateSession("this-token-was-never-issued");
    expect(user).toBeNull();
  });

  it("rejects a missing session token", async () => {
    const user = await validateSession(null);
    expect(user).toBeNull();
  });

  it("an expired session is rejected and cleaned up", async () => {
    const result = await authenticateUser(loginSchema.parse({ email, password }));
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    // Force the session row into the past directly - simulates time
    // passing without a real 7-day wait. Both timestamps move together
    // so expiresAt stays after createdAt (sessions_expiresAt_check
    // would otherwise correctly reject this as an invalid row).
    const { hashSessionToken } = await import("@/lib/auth/session-token");
    await checkClient.session.update({
      where: { tokenHash: hashSessionToken(result.token) },
      data: {
        createdAt: new Date(Date.now() - 2000),
        expiresAt: new Date(Date.now() - 1000),
      },
    });

    const user = await validateSession(result.token);
    expect(user).toBeNull();

    // Cleanup actually removed the row, not just rejected the check.
    const row = await checkClient.session.findUnique({
      where: { tokenHash: hashSessionToken(result.token) },
    });
    expect(row).toBeNull();
  });

  it("logout invalidates the session server-side, and replaying the old cookie fails", async () => {
    const result = await authenticateUser(loginSchema.parse({ email, password }));
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    expect(await validateSession(result.token)).not.toBeNull();
    await invalidateSession(result.token);
    expect(await validateSession(result.token)).toBeNull();
  });

  it("session fixation: login always issues a brand new token, never reusing one", async () => {
    const first = await authenticateUser(loginSchema.parse({ email, password }));
    const second = await authenticateUser(loginSchema.parse({ email, password }));
    expect(first.ok && second.ok).toBe(true);
    if (first.ok && second.ok) {
      expect(first.token).not.toBe(second.token);
      // Both sessions are independently valid - logging in again doesn't
      // invalidate the previous session (acceptable multi-session model).
      expect(await validateSession(first.token)).not.toBeNull();
      expect(await validateSession(second.token)).not.toBeNull();
    }
  });

  it("opportunistically upgrades a password hashed at an older, lower cost factor on next successful login", async () => {
    const bcrypt = (await import("bcryptjs")).default;
    const legacyEmail = "legacy.hash@example.com";
    const legacyHash = await bcrypt.hash(password, 8); // below BCRYPT_WORK_FACTOR
    await checkClient.user.create({
      data: {
        name: "Legacy User",
        email: legacyEmail,
        passwordHash: legacyHash,
        role: "STUDENT",
      },
    });

    const result = await authenticateUser(
      loginSchema.parse({ email: legacyEmail, password }),
    );
    expect(result.ok).toBe(true);

    const row = await checkClient.user.findUniqueOrThrow({
      where: { email: legacyEmail },
    });
    expect(bcrypt.getRounds(row.passwordHash)).toBeGreaterThan(8);
    expect(await bcrypt.compare(password, row.passwordHash)).toBe(true);
  });
});
