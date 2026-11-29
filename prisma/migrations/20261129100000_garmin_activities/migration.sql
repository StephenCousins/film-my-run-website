-- Garmin runs and walks for plan tick-off (29 Nov 2026), see docs/app-api.md § Garmin.

-- CreateTable
CREATE TABLE "garmin_activities" (
    "id" SERIAL NOT NULL,
    "account_id" INTEGER NOT NULL,
    "summary_id" TEXT NOT NULL,
    "activity_type" TEXT NOT NULL,
    "start_at" TIMESTAMP(3) NOT NULL,
    "duration_s" INTEGER NOT NULL,
    "distance_m" DOUBLE PRECISION,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "garmin_activities_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "garmin_activities_summary_id_key" ON "garmin_activities"("summary_id");

-- CreateIndex
CREATE INDEX "garmin_activities_account_id_start_at_idx" ON "garmin_activities"("account_id", "start_at");

-- AddForeignKey
ALTER TABLE "garmin_activities" ADD CONSTRAINT "garmin_activities_account_id_fkey" FOREIGN KEY ("account_id") REFERENCES "accounts"("id") ON DELETE CASCADE ON UPDATE CASCADE;
