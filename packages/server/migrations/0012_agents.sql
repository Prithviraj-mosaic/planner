-- agent.CONNECT.5, agent.LOCAL.4
-- Agents keep their ID and name, so what they wrote keeps its author. The
-- token hashes and the browser sign-ins are removed with their tables.
CREATE TABLE "agents" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
INSERT INTO "agents" ("id", "name", "created_at") SELECT "id", "name", "created_at" FROM "agent_tokens";--> statement-breakpoint
ALTER TABLE "glossary_suggestions" DROP CONSTRAINT "glossary_suggestions_agent_id_agent_tokens_id_fk";--> statement-breakpoint
ALTER TABLE "glossary_suggestions" ADD CONSTRAINT "glossary_suggestions_agent_id_agents_id_fk" FOREIGN KEY ("agent_id") REFERENCES "public"."agents"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
DROP TABLE "agent_tokens";--> statement-breakpoint
DROP TABLE "sessions";
