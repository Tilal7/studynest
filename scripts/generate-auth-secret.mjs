// Replaces the AUTH_SECRET placeholder in .env with a freshly generated
// value. Run after `cp .env.example .env` — see README.md "Installation".
//
// The placeholder value committed in .env.example is public (anyone who
// has cloned this repository has seen it), so leaving it in place would
// mean every local install shares the same HMAC key for session-token
// digests. This script exists so the simple "copy the example file"
// quick-start can't silently end with that placeholder actually in use.
import { randomBytes } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";

const envPath = ".env";

if (!existsSync(envPath)) {
  console.error(`${envPath} not found — copy .env.example to .env first.`);
  process.exit(1);
}

const secret = randomBytes(32).toString("base64url");
const contents = readFileSync(envPath, "utf8");
const updated = /^AUTH_SECRET=.*$/m.test(contents)
  ? contents.replace(/^AUTH_SECRET=.*$/m, `AUTH_SECRET="${secret}"`)
  : `${contents.replace(/\n+$/, "")}\nAUTH_SECRET="${secret}"\n`;

writeFileSync(envPath, updated);
console.log("Generated a new AUTH_SECRET in .env.");
