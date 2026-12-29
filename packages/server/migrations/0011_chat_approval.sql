ALTER TABLE "approvals" ADD COLUMN "chat_tool" text;--> statement-breakpoint
ALTER TABLE "projects" ADD COLUMN "chat_approval" boolean DEFAULT false NOT NULL;