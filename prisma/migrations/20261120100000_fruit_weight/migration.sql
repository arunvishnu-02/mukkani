-- CreateTable
CREATE TABLE "FruitWeight" (
    "id" UUID NOT NULL,
    "date" DATE NOT NULL,
    "fruit" TEXT NOT NULL,
    "boxGrams" DOUBLE PRECISION,
    "excessKg" DOUBLE PRECISION,
    "byId" UUID,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "FruitWeight_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "FruitWeight_date_fruit_key" ON "FruitWeight"("date", "fruit");
