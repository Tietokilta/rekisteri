CREATE TABLE "group_assignment" (
	"id" text PRIMARY KEY,
	"user_id" text NOT NULL,
	"group_id" text NOT NULL,
	"start_date" date,
	"end_date" date,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "group_assignment_dates" CHECK ("start_date" <= "end_date")
);
--> statement-breakpoint
CREATE TABLE "user_group" (
	"id" text PRIMARY KEY,
	"slug" text NOT NULL UNIQUE,
	"display_name" text NOT NULL,
	"description" text,
	"archived_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "user_group_slug_format" CHECK ("slug" ~ '^[a-z0-9]+([._-][a-z0-9]+)*$'),
	CONSTRAINT "user_group_display_name" CHECK ("display_name" ~ '[^[:space:]]')
);
--> statement-breakpoint
CREATE INDEX "idx_group_assignment_user_id" ON "group_assignment" ("user_id");--> statement-breakpoint
CREATE INDEX "idx_group_assignment_group_id" ON "group_assignment" ("group_id");--> statement-breakpoint
ALTER TABLE "group_assignment" ADD CONSTRAINT "group_assignment_user_id_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "user"("id");--> statement-breakpoint
ALTER TABLE "group_assignment" ADD CONSTRAINT "group_assignment_group_id_user_group_id_fkey" FOREIGN KEY ("group_id") REFERENCES "user_group"("id");
--> statement-breakpoint
-- Drizzle cannot express immutability. A slug identifies the same group for its entire lifetime.
CREATE FUNCTION prevent_group_slug_change() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'Group slugs are immutable' USING ERRCODE = '23514', CONSTRAINT = 'user_group_slug_immutable';
END;
$$ LANGUAGE plpgsql;
--> statement-breakpoint
CREATE TRIGGER user_group_slug_immutable BEFORE UPDATE OF slug ON user_group
FOR EACH ROW WHEN (OLD.slug IS DISTINCT FROM NEW.slug) EXECUTE FUNCTION prevent_group_slug_change();
