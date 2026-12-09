-- Race coverage tags. NULLs are distinct in Postgres, so untagged stories are unaffected.
ALTER TABLE "news_stories" ADD COLUMN "race_event" TEXT,
ADD COLUMN "race_edition" TEXT,
ADD COLUMN "race_kind" TEXT;

CREATE UNIQUE INDEX "news_stories_race_event_race_edition_race_kind_key" ON "news_stories"("race_event", "race_edition", "race_kind");
