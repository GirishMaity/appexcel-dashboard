-- CreateEnum
CREATE TYPE "StatField" AS ENUM ('clicks', 'installs', 'actions', 'spend', 'revenue');

-- CreateTable
CREATE TABLE "StatOverride" (
    "dailyStatId" TEXT NOT NULL,
    "field" "StatField" NOT NULL,
    "value" DECIMAL(14,4) NOT NULL,
    "note" TEXT,
    "updatedById" TEXT NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "StatOverride_pkey" PRIMARY KEY ("dailyStatId","field")
);

-- CreateTable
CREATE TABLE "StatEditLog" (
    "id" TEXT NOT NULL,
    "dailyStatId" TEXT NOT NULL,
    "field" "StatField" NOT NULL,
    "oldValue" DECIMAL(14,4),
    "newValue" DECIMAL(14,4),
    "note" TEXT,
    "userId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "StatEditLog_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "StatEditLog_dailyStatId_createdAt_idx" ON "StatEditLog"("dailyStatId", "createdAt");

-- AddForeignKey
ALTER TABLE "StatOverride" ADD CONSTRAINT "StatOverride_dailyStatId_fkey" FOREIGN KEY ("dailyStatId") REFERENCES "DailyStat"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StatOverride" ADD CONSTRAINT "StatOverride_updatedById_fkey" FOREIGN KEY ("updatedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StatEditLog" ADD CONSTRAINT "StatEditLog_dailyStatId_fkey" FOREIGN KEY ("dailyStatId") REFERENCES "DailyStat"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StatEditLog" ADD CONSTRAINT "StatEditLog_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Effective numbers shown on dashboards: admin override where present, else the fetched value.
-- Every dashboard read goes through this view; imports/syncs write "DailyStat" only.
CREATE VIEW "EffectiveStat" AS
SELECT
  d."id",
  d."date",
  d."campaignId",
  d."sourceId",
  COALESCE(o."clicks",   d."clicks")   AS "clicks",
  COALESCE(o."installs", d."installs") AS "installs",
  COALESCE(o."actions",  d."actions")  AS "actions",
  COALESCE(o."spend",    d."spend")    AS "spend",
  COALESCE(o."revenue",  d."revenue")  AS "revenue",
  d."clicks"   AS "fetchedClicks",
  d."installs" AS "fetchedInstalls",
  d."actions"  AS "fetchedActions",
  d."spend"    AS "fetchedSpend",
  d."revenue"  AS "fetchedRevenue",
  COALESCE(o."fields", ARRAY[]::text[]) AS "overriddenFields"
FROM "DailyStat" d
LEFT JOIN (
  SELECT
    "dailyStatId",
    MAX("value") FILTER (WHERE "field" = 'clicks')   AS "clicks",
    MAX("value") FILTER (WHERE "field" = 'installs') AS "installs",
    MAX("value") FILTER (WHERE "field" = 'actions')  AS "actions",
    MAX("value") FILTER (WHERE "field" = 'spend')    AS "spend",
    MAX("value") FILTER (WHERE "field" = 'revenue')  AS "revenue",
    ARRAY_AGG("field"::text) AS "fields"
  FROM "StatOverride"
  GROUP BY "dailyStatId"
) o ON o."dailyStatId" = d."id";
