CREATE TABLE "ai_calls" (
	"task_id" uuid NOT NULL,
	"call" text NOT NULL,
	"request_id" text,
	"project_id" text NOT NULL,
	"seq" bigint,
	"at" timestamp with time zone NOT NULL,
	CONSTRAINT "ai_calls_task_id_call_pk" PRIMARY KEY("task_id","call")
);
--> statement-breakpoint
CREATE TABLE "ai_tasks" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"workroom_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"project_id" text NOT NULL,
	"kind" text NOT NULL,
	"tool" text NOT NULL,
	"state" text NOT NULL,
	"reason" jsonb,
	"token_hash" "bytea",
	"draft_id" text,
	"memory_mb" integer NOT NULL,
	"turn" integer DEFAULT 0 NOT NULL,
	"state_at" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone NOT NULL,
	"started_at" timestamp with time zone,
	"ended_at" timestamp with time zone,
	CONSTRAINT "ai_tasks_kind" CHECK ("ai_tasks"."kind" in ('chat', 'terminal', 'probe')),
	CONSTRAINT "ai_tasks_tool" CHECK ("ai_tasks"."tool" in ('pi', 'claude-code', 'codex', 'probe')),
	CONSTRAINT "ai_tasks_state" CHECK ("ai_tasks"."state" in ('queued', 'starting', 'running', 'idle', 'ending', 'ended')),
	CONSTRAINT "ai_tasks_memory" CHECK ("ai_tasks"."memory_mb" > 0)
);
--> statement-breakpoint
CREATE TABLE "ai_workrooms" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"user_id" uuid NOT NULL,
	"project_id" text NOT NULL,
	"state" text NOT NULL,
	"reason" jsonb,
	"executor" text NOT NULL,
	"grant_hash" "bytea",
	"memory_mb" integer NOT NULL,
	"tools_memory_mb" integer NOT NULL,
	"state_at" timestamp with time zone NOT NULL,
	"opened_at" timestamp with time zone,
	"idle_since" timestamp with time zone,
	"page_restarts" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"created_at" timestamp with time zone NOT NULL,
	"closed_at" timestamp with time zone,
	CONSTRAINT "ai_workrooms_state" CHECK ("ai_workrooms"."state" in ('queued', 'opening', 'open', 'closing', 'closed', 'failed')),
	CONSTRAINT "ai_workrooms_executor" CHECK ("ai_workrooms"."executor" in ('host', 'gvisor')),
	CONSTRAINT "ai_workrooms_memory" CHECK ("ai_workrooms"."tools_memory_mb" > 0 and "ai_workrooms"."tools_memory_mb" <= "ai_workrooms"."memory_mb")
);
--> statement-breakpoint
ALTER TABLE "ai_calls" ADD CONSTRAINT "ai_calls_task_id_ai_tasks_id_fk" FOREIGN KEY ("task_id") REFERENCES "public"."ai_tasks"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ai_tasks" ADD CONSTRAINT "ai_tasks_workroom_id_ai_workrooms_id_fk" FOREIGN KEY ("workroom_id") REFERENCES "public"."ai_workrooms"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "ai_calls_request" ON "ai_calls" USING btree ("task_id","request_id") WHERE "ai_calls"."request_id" is not null;--> statement-breakpoint
CREATE INDEX "ai_tasks_workroom" ON "ai_tasks" USING btree ("workroom_id","state");--> statement-breakpoint
CREATE INDEX "ai_tasks_user" ON "ai_tasks" USING btree ("user_id","state");--> statement-breakpoint
CREATE INDEX "ai_tasks_ended" ON "ai_tasks" USING btree ("ended_at");--> statement-breakpoint
CREATE UNIQUE INDEX "ai_workrooms_one" ON "ai_workrooms" USING btree ("user_id","project_id") WHERE "ai_workrooms"."state" not in ('closed', 'failed');--> statement-breakpoint
CREATE INDEX "ai_workrooms_live" ON "ai_workrooms" USING btree ("state","state_at") WHERE "ai_workrooms"."state" not in ('closed', 'failed');--> statement-breakpoint
CREATE INDEX "ai_workrooms_user" ON "ai_workrooms" USING btree ("user_id","created_at");--> statement-breakpoint
CREATE INDEX "ai_workrooms_project" ON "ai_workrooms" USING btree ("project_id");--> statement-breakpoint
CREATE INDEX "ai_workrooms_closed" ON "ai_workrooms" USING btree ("closed_at");