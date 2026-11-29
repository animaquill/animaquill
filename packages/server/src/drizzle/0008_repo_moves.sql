CREATE TABLE "repo_move_objects" (
	"project_id" text NOT NULL,
	"oid" text NOT NULL,
	"size" bigint NOT NULL,
	"state" text DEFAULT 'waiting' NOT NULL,
	CONSTRAINT "repo_move_objects_project_id_oid_pk" PRIMARY KEY("project_id","oid"),
	CONSTRAINT "repo_move_objects_state" CHECK ("repo_move_objects"."state" in ('waiting', 'done', 'missing', 'tooLarge', 'bad'))
);
--> statement-breakpoint
CREATE TABLE "repo_moves" (
	"project_id" text PRIMARY KEY NOT NULL,
	"from_repo_id" bigint NOT NULL,
	"from_dir" text NOT NULL,
	"installation_id" bigint,
	"repo_id" bigint,
	"owner_id" bigint,
	"owner_login" text,
	"name" text,
	"branch" text,
	"private" boolean,
	"created_here" boolean,
	"by_user" uuid,
	"phase" text NOT NULL,
	"reason" text,
	"detail" text,
	"plan" jsonb,
	"plan_head" text,
	"progress" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"failures" integer DEFAULT 0 NOT NULL,
	"next_attempt_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"finished_at" timestamp with time zone,
	"cleaned_at" timestamp with time zone,
	"copy_removed_at" timestamp with time zone,
	CONSTRAINT "repo_moves_phase" CHECK ("repo_moves"."phase" in ('planning', 'planned', 'pushing', 'uploading', 'catchingUp', 'switching', 'waiting', 'paused', 'stopped', 'cancelled', 'done')),
	CONSTRAINT "repo_moves_target" CHECK ("repo_moves"."phase" in ('planning', 'planned') or ("repo_moves"."installation_id" is not null and "repo_moves"."repo_id" is not null and "repo_moves"."owner_id" is not null and "repo_moves"."owner_login" is not null and "repo_moves"."name" is not null and "repo_moves"."branch" is not null and "repo_moves"."private" is not null and "repo_moves"."created_here" is not null))
);
--> statement-breakpoint
ALTER TABLE "project_repos" ADD COLUMN "moved_from" jsonb;--> statement-breakpoint
ALTER TABLE "repo_move_objects" ADD CONSTRAINT "repo_move_objects_project_id_repo_moves_project_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."repo_moves"("project_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "repo_moves" ADD CONSTRAINT "repo_moves_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "repo_moves" ADD CONSTRAINT "repo_moves_by_user_users_id_fk" FOREIGN KEY ("by_user") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "repo_moves_repo" ON "repo_moves" USING btree ("repo_id") WHERE "repo_moves"."phase" not in ('planning', 'planned', 'cancelled', 'done');--> statement-breakpoint
ALTER TABLE "project_repos" ADD CONSTRAINT "project_repos_moved_from" CHECK ("project_repos"."moved_from" is null or "project_repos"."provider" = 'github');