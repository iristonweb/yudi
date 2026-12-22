CREATE TABLE IF NOT EXISTS "reviews" (
  "id" serial PRIMARY KEY,
  "user_id" integer NOT NULL REFERENCES "users" ("id"),
  "rating" integer NOT NULL,
  "text" text NOT NULL,
  "status" text NOT NULL DEFAULT 'approved',
  "created_at" timestamp NOT NULL DEFAULT now(),
  "updated_at" timestamp NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS "uq_reviews_user" ON "reviews" ("user_id");
CREATE INDEX IF NOT EXISTS "idx_reviews_status_created" ON "reviews" ("status", "created_at");
