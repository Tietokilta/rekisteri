CREATE TABLE "user_merge_dismissal" (
	"user_a_id" text,
	"user_b_id" text,
	"dismissed_by" text,
	"dismissed_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "user_merge_dismissal_pkey" PRIMARY KEY("user_a_id","user_b_id")
);
--> statement-breakpoint
CREATE INDEX "idx_user_merge_dismissal_user_b" ON "user_merge_dismissal" ("user_b_id");--> statement-breakpoint
ALTER TABLE "user_merge_dismissal" ADD CONSTRAINT "user_merge_dismissal_user_a_id_user_id_fkey" FOREIGN KEY ("user_a_id") REFERENCES "user"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "user_merge_dismissal" ADD CONSTRAINT "user_merge_dismissal_user_b_id_user_id_fkey" FOREIGN KEY ("user_b_id") REFERENCES "user"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "user_merge_dismissal" ADD CONSTRAINT "user_merge_dismissal_dismissed_by_user_id_fkey" FOREIGN KEY ("dismissed_by") REFERENCES "user"("id") ON DELETE SET NULL;