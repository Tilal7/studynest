import "dotenv/config";
import { defineConfig } from "prisma/config";

export default defineConfig({
  schema: "prisma/schema.prisma",
  migrations: {
    path: "prisma/migrations",
    seed: "tsx prisma/seed.ts",
  },
  datasource: {
    // Falls back to an empty string so commands that don't touch the
    // database (e.g. `prisma generate`, `prisma format`) still work even
    // if DATABASE_URL isn't set yet.
    url: process.env.DATABASE_URL ?? "",
  },
});
