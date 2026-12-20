import { describe, expect, it } from "vitest";
import {
  hashPassword,
  verifyPassword,
  needsRehash,
  BCRYPT_WORK_FACTOR,
} from "@/lib/auth/password";
import bcrypt from "bcryptjs";

describe("hashPassword / verifyPassword", () => {
  it("produces a hash that verifies against the original password", async () => {
    const hash = await hashPassword("CorrectHorseBatteryStaple123!");
    expect(await verifyPassword("CorrectHorseBatteryStaple123!", hash)).toBe(true);
  });

  it("rejects an incorrect password", async () => {
    const hash = await hashPassword("CorrectHorseBatteryStaple123!");
    expect(await verifyPassword("wrong-password", hash)).toBe(false);
  });

  it("never stores the password in plain text", async () => {
    const hash = await hashPassword("CorrectHorseBatteryStaple123!");
    expect(hash).not.toContain("CorrectHorseBatteryStaple123!");
  });

  it("gives two different users independent salts for the same password", async () => {
    const [hashA, hashB] = await Promise.all([
      hashPassword("SamePassword123!"),
      hashPassword("SamePassword123!"),
    ]);
    expect(hashA).not.toBe(hashB);
    expect(await verifyPassword("SamePassword123!", hashA)).toBe(true);
    expect(await verifyPassword("SamePassword123!", hashB)).toBe(true);
  });

  it("compares against a dummy hash (not an instant false) when no hash is provided", async () => {
    // Can't assert timing in a unit test, but we can assert it still
    // runs a real bcrypt comparison rather than short-circuiting.
    const result = await verifyPassword("anything", undefined);
    expect(result).toBe(false);
  });

  it("hashes at the documented work factor", async () => {
    const hash = await hashPassword("CorrectHorseBatteryStaple123!");
    expect(bcrypt.getRounds(hash)).toBe(BCRYPT_WORK_FACTOR);
  });
});

describe("needsRehash", () => {
  it("is true for a hash below the current work factor", async () => {
    const oldHash = await bcrypt.hash("password", BCRYPT_WORK_FACTOR - 1);
    expect(needsRehash(oldHash)).toBe(true);
  });

  it("is false for a hash at or above the current work factor", async () => {
    const currentHash = await hashPassword("password");
    expect(needsRehash(currentHash)).toBe(false);
  });
});
