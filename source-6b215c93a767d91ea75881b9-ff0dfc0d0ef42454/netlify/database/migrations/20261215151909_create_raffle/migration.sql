CREATE TABLE "raffle_draws" (
	"preview" boolean PRIMARY KEY,
	"winner" integer,
	CONSTRAINT "raffle_winner_range" CHECK ("winner" between 1 and 25)
);
--> statement-breakpoint
CREATE TABLE "raffle_entries" (
	"reference" text PRIMARY KEY,
	"preview" boolean NOT NULL,
	"name" text NOT NULL,
	"handle" text NOT NULL,
	"slot" integer,
	"transfer" text,
	"cancelled" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "raffle_slot_range" CHECK ("slot" between 1 and 25),
	CONSTRAINT "raffle_approval_requires_transfer" CHECK (("slot" is null) = ("transfer" is null) and (not "cancelled" or "slot" is null))
);
--> statement-breakpoint
CREATE UNIQUE INDEX "raffle_unique_slot" ON "raffle_entries" ("preview","slot");--> statement-breakpoint
CREATE UNIQUE INDEX "raffle_unique_transfer" ON "raffle_entries" ("preview","transfer");--> statement-breakpoint
CREATE UNIQUE INDEX "raffle_one_active_entry" ON "raffle_entries" ("preview","handle") WHERE not "cancelled";--> statement-breakpoint
ALTER TABLE "raffle_entries" ADD CONSTRAINT "raffle_entries_preview_raffle_draws_preview_fkey" FOREIGN KEY ("preview") REFERENCES "raffle_draws"("preview");