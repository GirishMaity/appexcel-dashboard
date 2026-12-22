-- DropForeignKey
ALTER TABLE "SyncRun" DROP CONSTRAINT "SyncRun_sourceId_fkey";

-- AlterTable
ALTER TABLE "Campaign" ADD COLUMN     "afTimezone" TEXT;

-- AlterTable
ALTER TABLE "SyncRun" ADD COLUMN     "campaignId" TEXT,
ADD COLUMN     "from" DATE,
ADD COLUMN     "report" TEXT,
ADD COLUMN     "rows" INTEGER,
ADD COLUMN     "to" DATE,
ADD COLUMN     "trigger" TEXT NOT NULL DEFAULT 'manual',
ALTER COLUMN "sourceId" DROP NOT NULL;

-- CreateIndex
CREATE INDEX "SyncRun_campaignId_startedAt_idx" ON "SyncRun"("campaignId", "startedAt");

-- AddForeignKey
ALTER TABLE "SyncRun" ADD CONSTRAINT "SyncRun_sourceId_fkey" FOREIGN KEY ("sourceId") REFERENCES "Source"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SyncRun" ADD CONSTRAINT "SyncRun_campaignId_fkey" FOREIGN KEY ("campaignId") REFERENCES "Campaign"("id") ON DELETE SET NULL ON UPDATE CASCADE;
