-- CreateEnum
CREATE TYPE "RoleSide" AS ENUM ('INTERNAL', 'CLIENT');

-- CreateTable
CREATE TABLE "AccessRole" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "side" "RoleSide" NOT NULL,
    "isAdmin" BOOLEAN NOT NULL DEFAULT false,
    "allOffers" BOOLEAN NOT NULL DEFAULT false,
    "permissions" TEXT[],
    "metrics" TEXT[],
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AccessRole_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "AccessRole_name_key" ON "AccessRole"("name");

-- Starting roles. Admins get everything from the code, whatever these lists say.
INSERT INTO "AccessRole" ("id", "name", "side", "isAdmin", "allOffers", "permissions", "metrics", "updatedAt") VALUES
('role_admin', 'Admin', 'INTERNAL', true, true, ARRAY[]::text[], ARRAY[]::text[], CURRENT_TIMESTAMP),
('role_manager', 'Manager', 'INTERNAL', false, true,
  ARRAY['overview','reports','publishers','funnel','daily','corrections','appsflyer','upload'],
  ARRAY['revenue','cost','profit','margin','conversions','installs','clicks','cvr','cr','ecpi','ecpa'], CURRENT_TIMESTAMP),
('role_analyst', 'Analyst', 'INTERNAL', false, false,
  ARRAY['overview','reports','publishers','funnel','daily'],
  ARRAY['revenue','conversions','installs','clicks','cvr','cr','ecpi','ecpa'], CURRENT_TIMESTAMP),
('role_client', 'Client', 'CLIENT', false, false,
  ARRAY['overview','reports','publishers','funnel','daily'],
  ARRAY['spend','conversions','installs','clicks','cvr','cr','cpi','cpa'], CURRENT_TIMESTAMP);

-- Existing supervisors become Admins; client users keep what they see today.
ALTER TABLE "User" ADD COLUMN "roleId" TEXT;
UPDATE "User" SET "roleId" = CASE "role" WHEN 'SUPERVISOR' THEN 'role_admin' ELSE 'role_client' END;
ALTER TABLE "User" ALTER COLUMN "roleId" SET NOT NULL;
ALTER TABLE "User" ADD CONSTRAINT "User_roleId_fkey" FOREIGN KEY ("roleId") REFERENCES "AccessRole"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "User" DROP COLUMN "role";
DROP TYPE "Role";

-- CreateTable
CREATE TABLE "UserView" (
    "userId" TEXT NOT NULL,
    "screen" TEXT NOT NULL,
    "columns" TEXT[],
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "UserView_pkey" PRIMARY KEY ("userId","screen")
);
ALTER TABLE "UserView" ADD CONSTRAINT "UserView_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- CreateTable
CREATE TABLE "_ReportShares" (
    "A" TEXT NOT NULL,
    "B" TEXT NOT NULL,

    CONSTRAINT "_ReportShares_AB_pkey" PRIMARY KEY ("A","B")
);
CREATE INDEX "_ReportShares_B_index" ON "_ReportShares"("B");
ALTER TABLE "_ReportShares" ADD CONSTRAINT "_ReportShares_A_fkey" FOREIGN KEY ("A") REFERENCES "AccessRole"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "_ReportShares" ADD CONSTRAINT "_ReportShares_B_fkey" FOREIGN KEY ("B") REFERENCES "SavedReport"("id") ON DELETE CASCADE ON UPDATE CASCADE;
