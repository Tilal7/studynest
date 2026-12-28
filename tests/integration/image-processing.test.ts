import { describe, expect, it } from "vitest";
import sharp from "sharp";
import {
  processUploadedCoverImage,
  MAX_UPLOAD_BYTES,
  MAX_OUTPUT_WIDTH,
} from "@/server/media/image-processing";
import { ServiceError } from "@/lib/api/service-error";

/**
 * Exercises `processUploadedCoverImage` - the one function every upload
 * path (REST route, seed fixture import) funnels through. Uses genuine
 * small binary images generated with `sharp` itself, never a fabricated
 * MIME type wrapped around arbitrary text - a signature/decode check
 * that only ever saw real encoders would miss real-world failure modes
 * these tests specifically target.
 */
describe("processUploadedCoverImage", () => {
  async function makeJpeg(width = 400, height = 300): Promise<Buffer> {
    return sharp({
      create: { width, height, channels: 3, background: { r: 100, g: 150, b: 200 } },
    })
      .jpeg()
      .toBuffer();
  }

  async function makePng(width = 400, height = 300): Promise<Buffer> {
    return sharp({
      create: {
        width,
        height,
        channels: 4,
        background: { r: 10, g: 200, b: 80, alpha: 1 },
      },
    })
      .png()
      .toBuffer();
  }

  async function makeWebp(width = 400, height = 300): Promise<Buffer> {
    return sharp({
      create: { width, height, channels: 3, background: { r: 200, g: 100, b: 10 } },
    })
      .webp()
      .toBuffer();
  }

  it("accepts a valid JPEG and re-encodes it to WebP", async () => {
    const result = await processUploadedCoverImage(await makeJpeg());
    const metadata = await sharp(result.buffer).metadata();
    expect(metadata.format).toBe("webp");
    expect(result.width).toBe(400);
    expect(result.height).toBe(300);
  });

  it("accepts a valid PNG and re-encodes it to WebP", async () => {
    const result = await processUploadedCoverImage(await makePng());
    const metadata = await sharp(result.buffer).metadata();
    expect(metadata.format).toBe("webp");
  });

  it("accepts a valid WebP and re-encodes it (still WebP)", async () => {
    const result = await processUploadedCoverImage(await makeWebp());
    const metadata = await sharp(result.buffer).metadata();
    expect(metadata.format).toBe("webp");
  });

  it("rejects an empty file", async () => {
    await expect(processUploadedCoverImage(Buffer.alloc(0))).rejects.toThrow(
      ServiceError,
    );
  });

  it("accepts a file exactly at the size boundary", async () => {
    // A large, genuinely-decodable JPEG, then padded with JPEG comment
    // segments (0xFFFE) up to exactly the boundary - still a valid,
    // decodable JPEG, not a truncated one.
    const base = await makeJpeg(1600, 1200);
    const paddingNeeded = Math.max(0, MAX_UPLOAD_BYTES - base.length - 4);
    const comment = Buffer.concat([
      Buffer.from([0xff, 0xfe]),
      Buffer.from([(paddingNeeded + 2) >> 8, (paddingNeeded + 2) & 0xff]),
      Buffer.alloc(paddingNeeded, 0x20),
    ]);
    // Insert the comment segment right after the SOI marker (first 2 bytes).
    const padded = Buffer.concat([base.subarray(0, 2), comment, base.subarray(2)]);
    expect(padded.length).toBeLessThanOrEqual(MAX_UPLOAD_BYTES);

    const result = await processUploadedCoverImage(padded);
    expect(result.width).toBeGreaterThan(0);
  });

  it("rejects a file over the size limit", async () => {
    const oversized = Buffer.concat([
      Buffer.from([0xff, 0xd8, 0xff]),
      Buffer.alloc(MAX_UPLOAD_BYTES + 1, 0),
    ]);
    await expect(processUploadedCoverImage(oversized)).rejects.toMatchObject({
      status: 413,
    });
  });

  it("rejects a file with no recognised image signature (renamed text/script file)", async () => {
    const fakeScript = Buffer.from("<script>alert(1)</script>", "utf8");
    await expect(processUploadedCoverImage(fakeScript)).rejects.toMatchObject({
      status: 415,
    });
  });

  it("rejects an SVG even if given an image-like extension", async () => {
    const svg = Buffer.from(
      '<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>',
      "utf8",
    );
    await expect(processUploadedCoverImage(svg)).rejects.toMatchObject({ status: 415 });
  });

  it("rejects a PDF", async () => {
    const pdf = Buffer.from("%PDF-1.4\n%fake pdf content", "utf8");
    await expect(processUploadedCoverImage(pdf)).rejects.toMatchObject({ status: 415 });
  });

  it("rejects a GIF", async () => {
    const gif = Buffer.from("GIF89a" + "\0".repeat(20), "binary");
    await expect(processUploadedCoverImage(gif)).rejects.toMatchObject({ status: 415 });
  });

  it("rejects a corrupted/truncated image (valid signature, undecodable body)", async () => {
    const realJpeg = await makeJpeg();
    const truncated = realJpeg.subarray(0, Math.floor(realJpeg.length / 3));
    await expect(processUploadedCoverImage(truncated)).rejects.toThrow(ServiceError);
  });

  it("rejects a signature/content mismatch (PNG signature, JPEG body)", async () => {
    const jpeg = await makeJpeg();
    const pngSignature = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    const spliced = Buffer.concat([pngSignature, jpeg.subarray(8)]);
    await expect(processUploadedCoverImage(spliced)).rejects.toThrow(ServiceError);
  });

  it("rejects a genuinely animated (multi-frame) WebP", async () => {
    const frame1 = await sharp({
      create: {
        width: 80,
        height: 60,
        channels: 4,
        background: { r: 255, g: 0, b: 0, alpha: 1 },
      },
    })
      .png()
      .toBuffer();
    const frame2 = await sharp({
      create: {
        width: 80,
        height: 60,
        channels: 4,
        background: { r: 0, g: 255, b: 0, alpha: 1 },
      },
    })
      .png()
      .toBuffer();
    const animated = await sharp([frame1, frame2], { join: { animated: true } })
      .webp()
      .toBuffer();
    // Confirms the fixture itself is genuinely multi-frame before
    // asserting the function rejects it - not just trusting the
    // construction worked.
    expect((await sharp(animated, { pages: -1 }).metadata()).pages).toBe(2);

    await expect(processUploadedCoverImage(animated)).rejects.toMatchObject({
      status: 415,
    });
  });

  it("rejects an image exceeding the decoded-pixel limit", async () => {
    // A JPEG whose declared dimensions alone exceed the pixel ceiling -
    // sharp's limitInputPixels rejects this at decode time without
    // needing to actually allocate that many pixels.
    const huge = await makeJpeg(6000, 6000); // 36 megapixels > 16 megapixel limit
    await expect(processUploadedCoverImage(huge)).rejects.toThrow(ServiceError);
  });

  it("does not upscale a smaller-than-target image", async () => {
    const small = await makeJpeg(200, 150);
    const result = await processUploadedCoverImage(small);
    expect(result.width).toBe(200);
    expect(result.height).toBe(150);
  });

  it("resizes a wider-than-target image down to the max output width, preserving aspect ratio", async () => {
    const wide = await makeJpeg(2400, 1200);
    const result = await processUploadedCoverImage(wide);
    expect(result.width).toBe(MAX_OUTPUT_WIDTH);
    expect(result.height).toBe(600);
  });

  it("strips EXIF metadata from the re-encoded output", async () => {
    const withExif = await sharp({
      create: { width: 300, height: 200, channels: 3, background: { r: 1, g: 2, b: 3 } },
    })
      .withExif({ IFD0: { Make: "TestCamera", Software: "StudyNestTest" } })
      .jpeg()
      .toBuffer();
    const inputMetadata = await sharp(withExif).metadata();
    expect(inputMetadata.exif).toBeDefined();

    const result = await processUploadedCoverImage(withExif);
    const outputMetadata = await sharp(result.buffer).metadata();
    expect(outputMetadata.exif).toBeUndefined();
  });
});
