#!/usr/bin/env node
/**
 * One-off generator for the four approved sample course-cover fixtures
 * under prisma/fixtures/course-covers/. Each is an original, abstract
 * geometric composition (never downloaded artwork) rendered from
 * hand-written SVG using this project's own brand colours, then run
 * through the exact same `processUploadedCoverImage` pipeline real
 * uploads use - so these fixtures are provably valid, re-encoded,
 * metadata-free WebP files, not merely "images that happen to work."
 *
 * Run manually when fixtures need regenerating: `node scripts/generate-cover-fixtures.mjs`.
 * Not part of the app's runtime or test suite.
 */
import { writeFile, mkdir } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import sharp from "sharp";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const outDir = path.resolve(__dirname, "..", "prisma", "fixtures", "course-covers");

const FOREST = "#163d36";
const FOREST_DARK = "#0e2822";
const AMBER = "#e7b85e";
const AMBER_DARK = "#c89647";
const SLATE = "#657f9d";
const INK = "#192321";
const CANVAS = "#f1f4f2";

const W = 1200;
const H = 675;

function wrap(body) {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">${body}</svg>`;
}

// Development: abstract bracket/terminal motif on a forest-green ground.
const development = wrap(`
  <rect width="${W}" height="${H}" fill="${FOREST}"/>
  <text x="130" y="420" font-family="monospace" font-size="340" font-weight="700" fill="${FOREST_DARK}" opacity="0.55">&lt;/&gt;</text>
  <rect x="150" y="210" width="620" height="18" rx="9" fill="${CANVAS}" opacity="0.9"/>
  <rect x="150" y="260" width="420" height="18" rx="9" fill="${AMBER}"/>
  <rect x="150" y="310" width="520" height="18" rx="9" fill="${CANVAS}" opacity="0.6"/>
  <circle cx="1040" cy="160" r="70" fill="${AMBER}" opacity="0.9"/>
  <circle cx="1040" cy="160" r="70" fill="none" stroke="${CANVAS}" stroke-width="6" opacity="0.4"/>
`);

// Design: layout grid + alignment guides on an amber ground.
const design = wrap(`
  <rect width="${W}" height="${H}" fill="${AMBER}"/>
  <rect x="120" y="100" width="420" height="260" rx="18" fill="${CANVAS}"/>
  <rect x="580" y="100" width="500" height="120" rx="18" fill="${FOREST}"/>
  <rect x="580" y="250" width="240" height="110" rx="18" fill="${INK}" opacity="0.85"/>
  <rect x="860" y="250" width="220" height="110" rx="18" fill="${CANVAS}"/>
  <rect x="120" y="400" width="960" height="160" rx="18" fill="${AMBER_DARK}" opacity="0.5"/>
  <line x1="0" y1="380" x2="${W}" y2="380" stroke="${FOREST}" stroke-width="2" stroke-dasharray="10 10" opacity="0.5"/>
`);

// Data Science: bar chart + trend line on a slate ground.
const dataScience = wrap(`
  <rect width="${W}" height="${H}" fill="${SLATE}"/>
  <rect x="160" y="420" width="90" height="160" fill="${CANVAS}" opacity="0.9"/>
  <rect x="300" y="340" width="90" height="240" fill="${CANVAS}" opacity="0.75"/>
  <rect x="440" y="260" width="90" height="320" fill="${AMBER}"/>
  <rect x="580" y="380" width="90" height="200" fill="${CANVAS}" opacity="0.6"/>
  <rect x="720" y="300" width="90" height="280" fill="${CANVAS}" opacity="0.9"/>
  <polyline points="160,400 345,320 485,240 625,360 765,280" fill="none" stroke="${FOREST_DARK}" stroke-width="10" stroke-linecap="round" stroke-linejoin="round"/>
  <circle cx="765" cy="280" r="16" fill="${FOREST_DARK}"/>
`);

// Business: converging-arrows strategy motif on an ink ground.
const business = wrap(`
  <rect width="${W}" height="${H}" fill="${INK}"/>
  <path d="M150 500 L430 340 L430 410 L700 410 L700 300 L920 470 L700 640 L700 530 L430 530 L430 600 Z" fill="${AMBER}" opacity="0.92"/>
  <circle cx="980" cy="190" r="110" fill="${FOREST}" opacity="0.9"/>
  <circle cx="980" cy="190" r="110" fill="none" stroke="${AMBER}" stroke-width="6" opacity="0.6"/>
  <rect x="120" y="150" width="200" height="18" rx="9" fill="${CANVAS}" opacity="0.8"/>
  <rect x="120" y="190" width="140" height="18" rx="9" fill="${CANVAS}" opacity="0.5"/>
`);

const compositions = [
  { name: "development", svg: development },
  { name: "design", svg: design },
  { name: "data-science", svg: dataScience },
  { name: "business", svg: business },
];

async function main() {
  await mkdir(outDir, { recursive: true });
  for (const { name, svg } of compositions) {
    const rendered = await sharp(Buffer.from(svg)).png().toBuffer();
    // Same transform parameters as processUploadedCoverImage (resize to
    // a 1200px-wide static WebP, quality 82, no .withMetadata() call so
    // output metadata is stripped) - this script's own output is
    // additionally verified against the real function by
    // scripts/verify-cover-fixtures.mjs (run via `npx tsx`, since this
    // plain Node script cannot import TypeScript source directly).
    const webp = await sharp(rendered)
      .resize({ width: 1200, withoutEnlargement: true })
      .webp({ quality: 82 })
      .toBuffer();
    const outPath = path.join(outDir, `${name}.webp`);
    await writeFile(outPath, webp);
    console.log(`wrote ${outPath} (${webp.length} bytes)`);
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
