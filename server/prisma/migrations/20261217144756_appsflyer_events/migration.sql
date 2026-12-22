-- AlterTable
ALTER TABLE "Campaign" ADD COLUMN     "afAppId" TEXT,
ADD COLUMN     "costRate" DECIMAL(12,4) NOT NULL DEFAULT 0,
ADD COLUMN     "payoutEvent" TEXT NOT NULL DEFAULT 'install',
ADD COLUMN     "revenueRate" DECIMAL(12,4) NOT NULL DEFAULT 0;

-- CreateTable
CREATE TABLE "EventStat" (
    "id" TEXT NOT NULL,
    "date" DATE NOT NULL,
    "campaignId" TEXT NOT NULL,
    "sourceId" TEXT NOT NULL,
    "siteId" TEXT NOT NULL DEFAULT '',
    "eventName" TEXT NOT NULL,
    "count" INTEGER NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "EventStat_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "EventStat_campaignId_date_idx" ON "EventStat"("campaignId", "date");

-- CreateIndex
CREATE UNIQUE INDEX "EventStat_date_campaignId_sourceId_siteId_eventName_key" ON "EventStat"("date", "campaignId", "sourceId", "siteId", "eventName");

-- AddForeignKey
ALTER TABLE "EventStat" ADD CONSTRAINT "EventStat_campaignId_fkey" FOREIGN KEY ("campaignId") REFERENCES "Campaign"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EventStat" ADD CONSTRAINT "EventStat_sourceId_fkey" FOREIGN KEY ("sourceId") REFERENCES "Source"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
