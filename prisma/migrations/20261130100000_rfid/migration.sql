-- AlterTable
ALTER TABLE "Staff" ADD COLUMN "cardUid" TEXT;

-- CreateTable
CREATE TABLE "RfidScan" (
    "id" UUID NOT NULL,
    "at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "uid" TEXT NOT NULL,
    "staffId" UUID,
    "field" TEXT,
    "time" TEXT,
    "result" TEXT NOT NULL,
    "test" BOOLEAN NOT NULL DEFAULT true,
    "saved" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "RfidScan_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "Staff_cardUid_key" ON "Staff"("cardUid");
CREATE INDEX "RfidScan_at_idx" ON "RfidScan"("at");
CREATE INDEX "RfidScan_staffId_at_idx" ON "RfidScan"("staffId", "at");
