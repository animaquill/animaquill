ALTER TABLE "users" DROP CONSTRAINT "users_kind_github_id";--> statement-breakpoint
ALTER TABLE "login_attempts" ADD COLUMN "connect_user_id" uuid;--> statement-breakpoint
ALTER TABLE "login_attempts" ADD CONSTRAINT "login_attempts_connect_user_id_users_id_fk" FOREIGN KEY ("connect_user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "users" ADD CONSTRAINT "users_github_has_id" CHECK ("users"."kind" = 'local' or "users"."github_id" is not null);