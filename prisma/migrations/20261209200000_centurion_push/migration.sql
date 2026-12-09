-- Centurion Race Live checkpoint pushes.
CREATE TABLE "centurion_push" (
    "token" TEXT NOT NULL,
    "environment" TEXT NOT NULL,
    "race" TEXT NOT NULL,
    "followed" TEXT[],
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "invalid_at" TIMESTAMP(3),
    CONSTRAINT "centurion_push_pkey" PRIMARY KEY ("token")
);
CREATE INDEX "centurion_push_race_invalid_at_idx" ON "centurion_push"("race", "invalid_at");

CREATE TABLE "centurion_push_sent" (
    "race" TEXT NOT NULL,
    "runner" TEXT NOT NULL,
    "checkpoint" INTEGER NOT NULL,
    "seen_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "centurion_push_sent_pkey" PRIMARY KEY ("race","runner","checkpoint")
);
