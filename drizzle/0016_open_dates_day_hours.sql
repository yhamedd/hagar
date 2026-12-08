-- Working hours that differ by weekday, e.g. {"5": {"start": "15:00", "end": "21:00"}}.
ALTER TABLE "technicians" ADD COLUMN IF NOT EXISTS "day_hours" jsonb;
--> statement-breakpoint
-- Single dates a technician works even though it is not one of their usual weekdays.
CREATE TABLE IF NOT EXISTS "open_dates" (
  "id" serial PRIMARY KEY NOT NULL,
  "technician_id" integer NOT NULL REFERENCES "technicians"("id") ON DELETE CASCADE,
  "open_date" date NOT NULL,
  "created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "open_dates_technician_date_idx" ON "open_dates" ("technician_id", "open_date");
