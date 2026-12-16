CREATE TABLE "branch_join_staff" (
	"branch_id" uuid NOT NULL,
	"staff_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "branch_join_staff_branch_id_staff_id_pk" PRIMARY KEY("branch_id","staff_id")
);
--> statement-breakpoint
CREATE TABLE "shift_members" (
	"shift_id" uuid NOT NULL,
	"staff_id" uuid NOT NULL,
	"is_active" boolean NOT NULL,
	"joined_at" timestamp with time zone DEFAULT now() NOT NULL,
	"left_at" timestamp with time zone,
	CONSTRAINT "shift_members_shift_id_staff_id_pk" PRIMARY KEY("shift_id","staff_id"),
	CONSTRAINT "shift_members_left_not_active" CHECK ("shift_members"."left_at" is null or not "shift_members"."is_active")
);
--> statement-breakpoint
ALTER TABLE "shift_expenses" ADD COLUMN "created_by_id" uuid;--> statement-breakpoint
ALTER TABLE "shifts" ADD COLUMN "closed_by_id" uuid;--> statement-breakpoint
ALTER TABLE "branch_join_staff" ADD CONSTRAINT "branch_join_staff_branch_id_branches_id_fk" FOREIGN KEY ("branch_id") REFERENCES "public"."branches"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "branch_join_staff" ADD CONSTRAINT "branch_join_staff_staff_id_users_id_fk" FOREIGN KEY ("staff_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "shift_members" ADD CONSTRAINT "shift_members_shift_id_shifts_id_fk" FOREIGN KEY ("shift_id") REFERENCES "public"."shifts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "shift_members" ADD CONSTRAINT "shift_members_staff_id_users_id_fk" FOREIGN KEY ("staff_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "branch_join_staff_staff_idx" ON "branch_join_staff" USING btree ("staff_id");--> statement-breakpoint
CREATE UNIQUE INDEX "shift_members_one_active_per_staff" ON "shift_members" USING btree ("staff_id") WHERE "shift_members"."is_active";--> statement-breakpoint
CREATE INDEX "shift_members_staff_idx" ON "shift_members" USING btree ("staff_id");--> statement-breakpoint
ALTER TABLE "shift_expenses" ADD CONSTRAINT "shift_expenses_created_by_id_users_id_fk" FOREIGN KEY ("created_by_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "shifts" ADD CONSTRAINT "shifts_closed_by_id_users_id_fk" FOREIGN KEY ("closed_by_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "shifts_one_open_per_branch" ON "shifts" USING btree ("branch_id") WHERE "shifts"."status" = 'OPEN';--> statement-breakpoint
-- Data lama: pembuka menjadi anggota pertama. Sebelum versi ini hanya pembuka
-- yang bisa mencatat pengeluaran dan menutup shift (selain tutup paksa admin).
INSERT INTO "shift_members" ("shift_id", "staff_id", "is_active", "joined_at")
SELECT "id", "staff_id", "status" = 'OPEN', "opened_at" FROM "shifts";
--> statement-breakpoint
UPDATE "shift_expenses" SET "created_by_id" = "shifts"."staff_id"
FROM "shifts" WHERE "shifts"."id" = "shift_expenses"."shift_id";
--> statement-breakpoint
UPDATE "shifts" SET "closed_by_id" =
	CASE WHEN "force_closed_at" IS NULL THEN "staff_id" ELSE "force_closed_by_id" END
WHERE "status" = 'CLOSED';
--> statement-breakpoint
-- Keanggotaan selalu mengikuti status shift, sehingga aturan "satu orang satu
-- shift berjalan" tetap berlaku dari jalur mana pun shift dibuka atau ditutup.
CREATE FUNCTION "shifts_sync_members"() RETURNS trigger AS $$
BEGIN
	IF TG_OP = 'INSERT' THEN
		INSERT INTO "shift_members" ("shift_id", "staff_id", "is_active", "joined_at")
		VALUES (NEW."id", NEW."staff_id", NEW."status" = 'OPEN', NEW."opened_at");
	ELSE
		UPDATE "shift_members"
		SET "is_active" = (NEW."status" = 'OPEN' AND "left_at" IS NULL)
		WHERE "shift_id" = NEW."id";
	END IF;
	RETURN NULL;
END;
$$ LANGUAGE plpgsql;
--> statement-breakpoint
CREATE TRIGGER "shifts_sync_members_insert" AFTER INSERT ON "shifts"
FOR EACH ROW EXECUTE FUNCTION "shifts_sync_members"();
--> statement-breakpoint
CREATE TRIGGER "shifts_sync_members_status" AFTER UPDATE OF "status" ON "shifts"
FOR EACH ROW WHEN (OLD."status" IS DISTINCT FROM NEW."status")
EXECUTE FUNCTION "shifts_sync_members"();
