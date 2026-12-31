-- AlterTable
ALTER TABLE "push_subscriptions" ADD COLUMN     "track_verified" BOOLEAN NOT NULL DEFAULT false;

-- CreateTable
CREATE TABLE "registration_receipts" (
    "key" TEXT NOT NULL,
    "fingerprint" TEXT NOT NULL,
    "registration_code" TEXT NOT NULL,
    "expires_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "registration_receipts_pkey" PRIMARY KEY ("key")
);

-- CreateIndex
CREATE INDEX "registration_receipts_expires_at_idx" ON "registration_receipts"("expires_at");
