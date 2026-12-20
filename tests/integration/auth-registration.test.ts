import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PrismaBetterSqlite3 } from "@prisma/adapter-better-sqlite3";
import { PrismaClient } from "@prisma/client";
import {
  applyMigrations,
  createTestDatabaseUrl,
  destroyTestDatabase,
} from "./helpers/test-db";

describe("registerUser", () => {
  let dbUrl: string;
  let checkClient: PrismaClient;
  let registerUser: (typeof import("@/server/services/auth-service"))["registerUser"];
  let registerSchema: (typeof import("@/lib/auth/schemas"))["registerSchema"];

  beforeAll(async () => {
    dbUrl = createTestDatabaseUrl();
    applyMigrations(dbUrl);
    process.env.DATABASE_URL = dbUrl;

    checkClient = new PrismaClient({ adapter: new PrismaBetterSqlite3({ url: dbUrl }) });
    ({ registerUser } = await import("@/server/services/auth-service"));
    ({ registerSchema } = await import("@/lib/auth/schemas"));
  });

  afterAll(async () => {
    await checkClient.$disconnect();
    destroyTestDatabase(dbUrl);
  });

  function parse(input: Record<string, string>) {
    const result = registerSchema.safeParse(input);
    if (!result.success)
      throw new Error("fixture did not validate: " + JSON.stringify(result.error.issues));
    return result.data;
  }

  it("successfully registers a student", async () => {
    const result = await registerUser(
      parse({
        name: "Alice Student",
        email: "alice.student@example.com",
        password: "SecurePass123!",
        confirmPassword: "SecurePass123!",
        role: "STUDENT",
      }),
    );
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.user.role).toBe("STUDENT");
      expect(result.user.email).toBe("alice.student@example.com");
    }
  });

  it("successfully registers an instructor", async () => {
    const result = await registerUser(
      parse({
        name: "Bob Instructor",
        email: "bob.instructor@example.com",
        password: "SecurePass123!",
        confirmPassword: "SecurePass123!",
        role: "INSTRUCTOR",
      }),
    );
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.user.role).toBe("INSTRUCTOR");
  });

  it("stores a bcrypt hash, never the plaintext password", async () => {
    await registerUser(
      parse({
        name: "Carol Hash Check",
        email: "carol.hash@example.com",
        password: "SecurePass123!",
        confirmPassword: "SecurePass123!",
        role: "STUDENT",
      }),
    );
    const row = await checkClient.user.findUniqueOrThrow({
      where: { email: "carol.hash@example.com" },
    });
    expect(row.passwordHash).not.toBe("SecurePass123!");
    expect(row.passwordHash).not.toContain("SecurePass123!");
    expect(row.passwordHash.startsWith("$2")).toBe(true);
  });

  it("gives two users who pick the same password two different hashes", async () => {
    await registerUser(
      parse({
        name: "Dana One",
        email: "dana.one@example.com",
        password: "SharedPassword123!",
        confirmPassword: "SharedPassword123!",
        role: "STUDENT",
      }),
    );
    await registerUser(
      parse({
        name: "Dana Two",
        email: "dana.two@example.com",
        password: "SharedPassword123!",
        confirmPassword: "SharedPassword123!",
        role: "STUDENT",
      }),
    );
    const [a, b] = await Promise.all([
      checkClient.user.findUniqueOrThrow({ where: { email: "dana.one@example.com" } }),
      checkClient.user.findUniqueOrThrow({ where: { email: "dana.two@example.com" } }),
    ]);
    expect(a.passwordHash).not.toBe(b.passwordHash);
  });

  it("rejects a duplicate email", async () => {
    const input = parse({
      name: "Original Owner",
      email: "duplicate@example.com",
      password: "SecurePass123!",
      confirmPassword: "SecurePass123!",
      role: "STUDENT",
    });
    const first = await registerUser(input);
    expect(first.ok).toBe(true);

    const second = await registerUser({ ...input, name: "Impostor" });
    expect(second.ok).toBe(false);
    if (!second.ok) expect(second.error).toBe("EMAIL_TAKEN");

    // The original account must be untouched, not overwritten.
    const row = await checkClient.user.findUniqueOrThrow({
      where: { email: "duplicate@example.com" },
    });
    expect(row.name).toBe("Original Owner");
  });

  it("rejects duplicate email regardless of case (case-insensitive uniqueness via normalisation)", async () => {
    await registerUser(
      parse({
        name: "Case Original",
        email: "casetest@example.com",
        password: "SecurePass123!",
        confirmPassword: "SecurePass123!",
        role: "STUDENT",
      }),
    );
    // registerSchema already normalises email, so simulate what a raw,
    // differently-cased submission would resolve to.
    const second = await registerUser(
      parse({
        name: "Case Impostor",
        email: "CaseTest@Example.com",
        password: "SecurePass123!",
        confirmPassword: "SecurePass123!",
        role: "STUDENT",
      }),
    );
    expect(second.ok).toBe(false);
  });

  it("safely handles two concurrent registrations for the same email (DB constraint is the final guard)", async () => {
    const input = parse({
      name: "Racer",
      email: "race-condition@example.com",
      password: "SecurePass123!",
      confirmPassword: "SecurePass123!",
      role: "STUDENT",
    });

    const [a, b] = await Promise.all([registerUser(input), registerUser(input)]);
    const outcomes = [a, b];
    const succeeded = outcomes.filter((r) => r.ok);
    const failed = outcomes.filter((r) => !r.ok);
    expect(succeeded).toHaveLength(1);
    expect(failed).toHaveLength(1);
    expect((failed[0] as { error: string }).error).toBe("EMAIL_TAKEN");
  });
});
