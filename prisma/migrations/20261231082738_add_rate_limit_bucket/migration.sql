-- CreateTable
CREATE TABLE "rate_limit_buckets" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "scope" TEXT NOT NULL,
    "identifier" TEXT NOT NULL,
    "windowStart" DATETIME NOT NULL,
    "count" INTEGER NOT NULL DEFAULT 0
);

-- CreateIndex
CREATE UNIQUE INDEX "rate_limit_buckets_scope_identifier_key" ON "rate_limit_buckets"("scope", "identifier");
