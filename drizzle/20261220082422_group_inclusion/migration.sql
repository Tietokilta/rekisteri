CREATE TABLE "group_inclusion" (
	"id" text PRIMARY KEY,
	"parent_group_id" text NOT NULL,
	"child_group_id" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "group_inclusion_not_self" CHECK ("parent_group_id" <> "child_group_id")
);
--> statement-breakpoint
CREATE UNIQUE INDEX "group_inclusion_parent_child_unique" ON "group_inclusion" ("parent_group_id","child_group_id");--> statement-breakpoint
CREATE INDEX "idx_group_inclusion_child" ON "group_inclusion" ("child_group_id");--> statement-breakpoint
ALTER TABLE "group_inclusion" ADD CONSTRAINT "group_inclusion_parent_group_id_user_group_id_fkey" FOREIGN KEY ("parent_group_id") REFERENCES "user_group"("id");--> statement-breakpoint
ALTER TABLE "group_inclusion" ADD CONSTRAINT "group_inclusion_child_group_id_user_group_id_fkey" FOREIGN KEY ("child_group_id") REFERENCES "user_group"("id");
--> statement-breakpoint
-- Serialize the graph check even for disjoint edges that together close a cycle.
-- Archived links must stay acyclic too, so restores need no special handling.
CREATE FUNCTION check_group_inclusion() RETURNS trigger AS $$
BEGIN
  IF current_setting('transaction_isolation') NOT IN ('read committed', 'read uncommitted') THEN
    RAISE EXCEPTION 'Group inclusion requires read committed isolation' USING ERRCODE = '25000';
  END IF;
  PERFORM pg_advisory_xact_lock('group_inclusion'::regclass::oid::bigint);
  IF EXISTS (
    WITH RECURSIVE descendants(id) AS (
      SELECT NEW.child_group_id
      UNION
      SELECT i.child_group_id FROM group_inclusion i JOIN descendants d ON i.parent_group_id = d.id
    )
    SELECT FROM descendants WHERE id = NEW.parent_group_id
  ) THEN
    RAISE EXCEPTION 'Circular group inclusion' USING ERRCODE = '23514', CONSTRAINT = 'group_inclusion_cycle';
  END IF;
  RETURN NULL;
END;
$$ LANGUAGE plpgsql SET search_path = pg_catalog, public, pg_temp;
--> statement-breakpoint
CREATE TRIGGER group_inclusion_cycle AFTER INSERT OR UPDATE OF parent_group_id, child_group_id ON group_inclusion
FOR EACH ROW EXECUTE FUNCTION check_group_inclusion();
