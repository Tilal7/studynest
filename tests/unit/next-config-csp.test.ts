import { afterEach, describe, expect, it, vi } from "vitest";

/**
 * `next.config.ts` computes its CSP string once at module-evaluation
 * time, reading `NODE_ENV` - safe because Next.js always evaluates this
 * file fresh in its own separate `next dev`/`next build`/`next start`
 * process (never a single long-lived process serving both), unlike the
 * Prisma-client singleton hazard this project found and fixed elsewhere
 * (docs/SECURITY.md §3). `vi.resetModules()` forces a fresh evaluation
 * per test here, mirroring that same real per-process behaviour.
 */
describe("next.config.ts Content-Security-Policy", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.resetModules();
  });

  it("includes 'unsafe-eval' in script-src only when NODE_ENV=development, per Next.js's own documented guidance for this CSP shape", async () => {
    vi.stubEnv("NODE_ENV", "development");
    vi.resetModules();
    const { default: devConfig } = await import("../../next.config");
    const devHeaders = await devConfig.headers!();
    const devCsp = devHeaders[0]!.headers.find(
      (h) => h.key === "Content-Security-Policy",
    )!.value;
    expect(devCsp).toContain("script-src 'self' 'unsafe-inline' 'unsafe-eval'");
  });

  it("never includes 'unsafe-eval' when NODE_ENV=production", async () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.resetModules();
    const { default: prodConfig } = await import("../../next.config");
    const prodHeaders = await prodConfig.headers!();
    const prodCsp = prodHeaders[0]!.headers.find(
      (h) => h.key === "Content-Security-Policy",
    )!.value;
    expect(prodCsp).not.toContain("unsafe-eval");
    expect(prodCsp).toContain("script-src 'self' 'unsafe-inline'");
  });

  it("the rest of the production policy (frame-ancestors, object-src, etc.) is unaffected by the development-only addition", async () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.resetModules();
    const { default: prodConfig } = await import("../../next.config");
    const prodHeaders = await prodConfig.headers!();
    const prodCsp = prodHeaders[0]!.headers.find(
      (h) => h.key === "Content-Security-Policy",
    )!.value;
    expect(prodCsp).toContain("object-src 'none'");
    expect(prodCsp).toContain("frame-ancestors 'none'");
    expect(prodCsp).toContain("base-uri 'self'");
    expect(prodCsp).toContain("form-action 'self'");
  });
});
