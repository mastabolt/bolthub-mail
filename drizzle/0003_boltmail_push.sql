CREATE TABLE IF NOT EXISTS "boltmail_push_subscriptions" (
  "endpoint_hash" text PRIMARY KEY,
  "endpoint_enc" text NOT NULL,
  "session_id" uuid NOT NULL CONSTRAINT "boltmail_push_subscriptions_session_id_sessions_id_fk" REFERENCES "sessions"("id") ON DELETE CASCADE,
  "org_id" uuid NOT NULL CONSTRAINT "boltmail_push_subscriptions_org_id_organizations_id_fk" REFERENCES "organizations"("id") ON DELETE CASCADE,
  "created_at" timestamp with time zone NOT NULL DEFAULT now()
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "boltmail_push_org_idx" ON "boltmail_push_subscriptions" ("org_id");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "boltmail_push_session_idx" ON "boltmail_push_subscriptions" ("session_id");
