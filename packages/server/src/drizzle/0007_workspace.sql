CREATE TABLE "workspace_people" (
	"login_key" text PRIMARY KEY NOT NULL,
	"login" text NOT NULL,
	"github_id" bigint,
	"fixed" integer,
	"added_by" uuid,
	"added_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "workspace_people_github_id_unique" UNIQUE("github_id"),
	CONSTRAINT "workspace_people_fixed_unique" UNIQUE("fixed"),
	CONSTRAINT "workspace_people_login" CHECK ("workspace_people"."login_key" ~ '^[a-z0-9](?:[a-z0-9-]{0,38})$'),
	CONSTRAINT "workspace_people_fixed" CHECK ("workspace_people"."fixed" is null or "workspace_people"."fixed" >= 0)
);
--> statement-breakpoint
ALTER TABLE "workspace_people" ADD CONSTRAINT "workspace_people_added_by_users_id_fk" FOREIGN KEY ("added_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;