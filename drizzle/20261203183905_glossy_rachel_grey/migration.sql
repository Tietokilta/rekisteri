CREATE TABLE "access_group" (
	"id" text PRIMARY KEY,
	"email" text UNIQUE,
	"name" text NOT NULL,
	"description" text,
	"visible" boolean DEFAULT false NOT NULL,
	"has_to_be_member" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "user_group" (
	"id" text PRIMARY KEY,
	"user_id" text NOT NULL,
	"group_id" text NOT NULL,
	"started_at" timestamp with time zone DEFAULT now() NOT NULL,
	"ended_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "user_group_end_check" CHECK ("ended_at" IS NULL OR "ended_at" >= "started_at")
);
--> statement-breakpoint
CREATE UNIQUE INDEX "user_group_one_active" ON "user_group" ("user_id","group_id") WHERE "ended_at" IS NULL;--> statement-breakpoint
CREATE INDEX "user_group_group_idx" ON "user_group" ("group_id");--> statement-breakpoint
ALTER TABLE "user_group" ADD CONSTRAINT "user_group_user_id_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "user"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "user_group" ADD CONSTRAINT "user_group_group_id_access_group_id_fkey" FOREIGN KEY ("group_id") REFERENCES "access_group"("id") ON DELETE CASCADE;