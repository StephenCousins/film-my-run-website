-- CreateTable
CREATE TABLE "garmin_oauth_states" (
    "state" TEXT NOT NULL,
    "code_verifier" TEXT NOT NULL,
    "expires_at" TIMESTAMP(3) NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "garmin_oauth_states_pkey" PRIMARY KEY ("state")
);

-- CreateTable
CREATE TABLE "garmin_connections" (
    "id" SERIAL NOT NULL,
    "garmin_user_id" TEXT NOT NULL,
    "access_token" TEXT,
    "refresh_token" TEXT,
    "access_token_expires_at" TIMESTAMP(3),
    "refresh_token_expires_at" TIMESTAMP(3),
    "scopes" TEXT,
    "permissions" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "status" TEXT NOT NULL DEFAULT 'connected',
    "connected_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "disconnected_at" TIMESTAMP(3),
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "garmin_connections_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "garmin_push_events" (
    "id" SERIAL NOT NULL,
    "garmin_user_id" TEXT NOT NULL,
    "summary_type" TEXT NOT NULL,
    "summary_id" TEXT,
    "calendar_date" TEXT,
    "start_time_in_seconds" INTEGER,
    "payload" JSONB NOT NULL,
    "received_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "garmin_push_events_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "garmin_oauth_states_expires_at_idx" ON "garmin_oauth_states"("expires_at");

-- CreateIndex
CREATE UNIQUE INDEX "garmin_connections_garmin_user_id_key" ON "garmin_connections"("garmin_user_id");

-- CreateIndex
CREATE INDEX "garmin_push_events_garmin_user_id_received_at_idx" ON "garmin_push_events"("garmin_user_id", "received_at");

-- CreateIndex
CREATE INDEX "garmin_push_events_summary_type_received_at_idx" ON "garmin_push_events"("summary_type", "received_at");

-- CreateIndex
CREATE INDEX "garmin_push_events_garmin_user_id_summary_type_received_at_idx" ON "garmin_push_events"("garmin_user_id", "summary_type", "received_at");

-- CreateIndex
CREATE UNIQUE INDEX "garmin_push_events_summary_type_summary_id_key" ON "garmin_push_events"("summary_type", "summary_id");

