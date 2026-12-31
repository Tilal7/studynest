import { describe, expect, it } from "vitest";
import { NextRequest } from "next/server";
import {
  parseJsonBody,
  parseBoundedFormData,
  assertTrustedOrigin,
  MAX_JSON_BODY_BYTES,
} from "@/lib/api/mutation-request";
import { ServiceError } from "@/lib/api/service-error";

const URL_ = "http://localhost:3000/api/test";

function jsonRequest(
  body: string,
  extraHeaders: Record<string, string> = {},
): NextRequest {
  return new NextRequest(URL_, {
    method: "POST",
    headers: { "content-type": "application/json", ...extraHeaders },
    body,
  });
}

describe("parseJsonBody", () => {
  it("accepts a well-formed JSON body at the exact byte ceiling", async () => {
    // `{"a":"...","b":1}` padded so the whole UTF-8 body is EXACTLY
    // MAX_JSON_BODY_BYTES - proves the boundary itself is inclusive
    // (<=, not <), not just "somewhere below the limit works."
    const overhead = `{"pad":""}`.length;
    const padLength = MAX_JSON_BODY_BYTES - overhead;
    const body = JSON.stringify({ pad: "x".repeat(padLength) });
    expect(Buffer.byteLength(body, "utf8")).toBe(MAX_JSON_BODY_BYTES);

    const result = await parseJsonBody(jsonRequest(body));
    expect((result as { pad: string }).pad).toHaveLength(padLength);
  });

  it("rejects a JSON body one byte over the ceiling with a 413, even when Content-Length is accurate", async () => {
    const overhead = `{"pad":""}`.length;
    const padLength = MAX_JSON_BODY_BYTES - overhead + 1;
    const body = JSON.stringify({ pad: "x".repeat(padLength) });
    expect(Buffer.byteLength(body, "utf8")).toBe(MAX_JSON_BODY_BYTES + 1);

    await expect(parseJsonBody(jsonRequest(body))).rejects.toMatchObject({
      status: 413,
      code: "PAYLOAD_TOO_LARGE",
    });
  });

  it("rejects an oversized body even when Content-Length lies and claims it is small", async () => {
    const oversized = "x".repeat(MAX_JSON_BODY_BYTES + 1000);
    const body = JSON.stringify({ pad: oversized });
    const request = jsonRequest(body, { "content-length": "10" });

    await expect(parseJsonBody(request)).rejects.toMatchObject({
      status: 413,
      code: "PAYLOAD_TOO_LARGE",
    });
  });

  it("rejects a wrong Content-Type with 415 UNSUPPORTED_MEDIA_TYPE", async () => {
    const request = new NextRequest(URL_, {
      method: "POST",
      headers: { "content-type": "text/plain" },
      body: "hello",
    });
    await expect(parseJsonBody(request)).rejects.toMatchObject({
      status: 415,
      code: "UNSUPPORTED_MEDIA_TYPE",
    });
  });

  it("rejects malformed JSON with 400 INVALID_REQUEST, never a raw parser error", async () => {
    await expect(parseJsonBody(jsonRequest("{ not valid json"))).rejects.toMatchObject({
      status: 400,
      code: "INVALID_REQUEST",
    });
  });

  it("rejects an empty body as malformed JSON rather than throwing an unhandled error", async () => {
    await expect(parseJsonBody(jsonRequest(""))).rejects.toBeInstanceOf(ServiceError);
  });
});

describe("parseBoundedFormData", () => {
  it("rejects a non-multipart Content-Type with 415", async () => {
    const request = new NextRequest(URL_, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: "{}",
    });
    await expect(parseBoundedFormData(request, 1000)).rejects.toMatchObject({
      status: 415,
      code: "UNSUPPORTED_MEDIA_TYPE",
    });
  });

  it("rejects a multipart body exceeding maxBytes with 413, enforced on the real stream size", async () => {
    const boundary = "----studynestTestBoundary";
    const fieldValue = "x".repeat(2000);
    const body =
      `--${boundary}\r\n` +
      `Content-Disposition: form-data; name="field"\r\n\r\n` +
      `${fieldValue}\r\n` +
      `--${boundary}--\r\n`;
    const request = new NextRequest(URL_, {
      method: "POST",
      headers: { "content-type": `multipart/form-data; boundary=${boundary}` },
      body,
    });
    await expect(parseBoundedFormData(request, 500)).rejects.toMatchObject({
      status: 413,
      code: "PAYLOAD_TOO_LARGE",
    });
  });

  it("accepts a well-formed multipart body within the limit", async () => {
    const boundary = "----studynestTestBoundary2";
    const body =
      `--${boundary}\r\n` +
      `Content-Disposition: form-data; name="field"\r\n\r\n` +
      `hello\r\n` +
      `--${boundary}--\r\n`;
    const request = new NextRequest(URL_, {
      method: "POST",
      headers: { "content-type": `multipart/form-data; boundary=${boundary}` },
      body,
    });
    const formData = await parseBoundedFormData(request, 10_000);
    expect(formData.get("field")).toBe("hello");
  });
});

describe("assertTrustedOrigin", () => {
  const originalAppUrl = process.env.APP_URL;

  function withAppUrl<T>(appUrl: string | undefined, fn: () => T): T {
    process.env.APP_URL = appUrl;
    try {
      return fn();
    } finally {
      process.env.APP_URL = originalAppUrl;
    }
  }

  it("accepts a request whose Origin exactly matches APP_URL", () => {
    withAppUrl("http://localhost:3000", () => {
      const request = new NextRequest(URL_, {
        method: "POST",
        headers: { origin: "http://localhost:3000" },
      });
      expect(() => assertTrustedOrigin(request)).not.toThrow();
    });
  });

  it("rejects a request with no Origin header at all", () => {
    withAppUrl("http://localhost:3000", () => {
      const request = new NextRequest(URL_, { method: "POST" });
      expect(() => assertTrustedOrigin(request)).toThrow();
    });
  });

  it("rejects a malformed Origin header", () => {
    withAppUrl("http://localhost:3000", () => {
      const request = new NextRequest(URL_, {
        method: "POST",
        headers: { origin: "not a url" },
      });
      expect(() => assertTrustedOrigin(request)).toThrow();
    });
  });

  it('rejects Origin: "null" (sandboxed iframe / file:// origin)', () => {
    withAppUrl("http://localhost:3000", () => {
      const request = new NextRequest(URL_, {
        method: "POST",
        headers: { origin: "null" },
      });
      expect(() => assertTrustedOrigin(request)).toThrow();
    });
  });

  it("rejects a mismatched Origin", () => {
    withAppUrl("http://localhost:3000", () => {
      const request = new NextRequest(URL_, {
        method: "POST",
        headers: { origin: "https://attacker.example.com" },
      });
      expect(() => assertTrustedOrigin(request)).toThrow();
    });
  });

  it("rejects an Origin carrying unexpected credentials even if the derived origin would match", () => {
    withAppUrl("http://localhost:3000", () => {
      // A real browser's Origin header is never anything but a bare
      // "scheme://host[:port]" - `new URL(...).origin` alone would
      // silently discard this value's userinfo and treat it as a
      // same-origin match. The raw header must equal its own derived
      // origin, which this one does not.
      const request = new NextRequest(URL_, {
        method: "POST",
        headers: { origin: "http://attacker:password@localhost:3000" },
      });
      expect(() => assertTrustedOrigin(request)).toThrow();
    });
  });

  it("rejects an Origin carrying an unexpected trailing path", () => {
    withAppUrl("http://localhost:3000", () => {
      const request = new NextRequest(URL_, {
        method: "POST",
        headers: { origin: "http://localhost:3000/some/path" },
      });
      expect(() => assertTrustedOrigin(request)).toThrow();
    });
  });
});
