-- AlterTable
ALTER TABLE "MoneyEntry" ADD COLUMN "account" TEXT;

-- CreateTable
CREATE TABLE "IncomeEntry" (
    "id" UUID NOT NULL,
    "date" DATE NOT NULL,
    "account" TEXT NOT NULL,
    "item" TEXT NOT NULL,
    "amount" INTEGER NOT NULL,
    "receivedFrom" TEXT,
    "byId" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "IncomeEntry_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "IncomeEntry_date_idx" ON "IncomeEntry"("date");
