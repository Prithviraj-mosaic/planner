#!/usr/bin/env node
import { existsSync } from "node:fs";
import { text } from "node:stream/consumers";
import { fileURLToPath } from "node:url";
import { PRODUCT_NAME } from "@planner/schema/product";
import { AlreadyRunning, DEFAULT_PORT, dataFolder } from "@planner/server";
import { Command, InvalidArgumentError } from "commander";
import type { BackupOptions } from "./backup.ts";
import type { CheckCommand } from "./check.ts";

const webFolder = fileURLToPath(new URL("../../web/dist", import.meta.url));

function toPort(value: string): number {
  const port = Number(value);
  if (!Number.isInteger(port) || port < 0 || port > 65535) {
    throw new InvalidArgumentError("Use a number from 0 to 65535.");
  }
  return port;
}

type StartCommand = {
  port: number;
  canvasAt?: string;
};

const program = new Command(PRODUCT_NAME).description(
  "A visual planner for coding agents.",
);

// server.START.1, agent.LOCAL.1
program
  .command("start")
  .description("Run the server and the canvas on this computer.")
  .option("-p, --port <number>", "the port to use", toPort, DEFAULT_PORT)
  .option(
    "--canvas-at <host>",
    "the canvas is served at this address instead, while developing",
  )
  .action(async (options: StartCommand) => {
    if (!options.canvasAt && !existsSync(webFolder)) {
      program.error('The canvas is not built yet. Run "pnpm build" first.');
    }
    try {
      const { start } = await import("@planner/server/start");
      const server = await start({
        folder: dataFolder(),
        port: options.port,
        ...(options.canvasAt
          ? { canvasHost: options.canvasAt }
          : { webFolder }),
      });
      for (const signal of ["SIGINT", "SIGTERM"] as const) {
        process.once(signal, async () => {
          await server.close();
          process.exit(0);
        });
      }
      console.log(`${PRODUCT_NAME} is running at ${server.canvas}`);
      console.log("Open that address in your browser. Press Ctrl+C to stop.");
    } catch (error) {
      if (error instanceof AlreadyRunning) {
        console.log(error.message);
        return;
      }
      if ((error as NodeJS.ErrnoException).code === "EADDRINUSE") {
        program.error(
          `Port ${options.port} is used by another program. Choose another with --port.`,
        );
      }
      throw error;
    }
  });

// agent.INIT.1
program
  .command("init [folder]")
  .description("Connect a Git repository to a project and its coding tools.")
  .option("--for <tools>", "claude, codex or claude,codex (default: claude)")
  .option("--project <name>", "use this project instead of making one")
  .action(async (folder = ".", options: { project?: string; for?: string }) => {
    const { init } = await import("./init.ts");
    for (const line of await init(folder, options.project, options.for))
      console.log(line);
  });

// agent.DOCTOR.1
program
  .command("doctor [folder]")
  .description(
    "Check the server and repository setup without changing anything.",
  )
  .option("--for <tools>", "check only claude, codex or claude,codex")
  .action(async (folder = ".", options: { for?: string }) => {
    const { doctor } = await import("./doctor.ts");
    const report = await doctor(folder, options.for);
    console.log(report.lines.join("\n"));
    if (!report.ok) process.exitCode = 1;
  });

// backup.DATA.1
program
  .command("backup [file]")
  .description("Write every record to one file.")
  .option("--include-key", "also include the private key that signs approvals")
  .action(async (file: string | undefined, options: BackupOptions) => {
    const { backup } = await import("./backup.ts");
    for (const line of await backup(file, options)) console.log(line);
  });
program
  .command("restore <file>")
  .description("Load a backup into an empty data folder.")
  .action(async (file: string) => {
    const { restore } = await import("./backup.ts");
    for (const line of await restore(file)) console.log(line);
  });

// trace.CHECK.1
program
  .command("check [folder]")
  .description("Compare the code with the approved plans. Needs no server.")
  .option("--report <file...>", "JUnit reports of the tests that ran")
  .option("--trust <commit>", "trust only the keys in this commit")
  .option("--summary <file>", "also add the result to this Markdown file")
  .option("--code-at <url>", "where the summary links to for code")
  .action(async (folder = ".", options: CheckCommand) => {
    const { check } = await import("./check.ts");
    if (!(await check(folder, options))) process.exitCode = 1;
  });

// agent.CONNECT.1
program
  .command("mcp")
  .description("Connect a coding tool, which starts this on its own.")
  .action(async () => {
    const [{ serveAgent }, { findPlanner }] = await Promise.all([
      import("@planner/server/agentConnection"),
      import("./connection.ts"),
    ]);
    serveAgent(findPlanner);
  });

const hook = program
  .command("hook")
  .description("What coding tools run on their own.");

// agent.HOOK.1
hook
  .command("pre-edit")
  .description("Decide on an edit, given as JSON on standard input.")
  .action(async () => {
    const { preEdit } = await import("./hook.ts");
    const answer = await preEdit(await text(process.stdin));
    if (answer) console.log(JSON.stringify(answer));
  });

// agent.CODEX.1, agent.CODEX.2
hook
  .command("codex")
  .description("Decide on a Codex apply_patch edit given on standard input.")
  .option("--config", "print the hook for .codex/hooks.json and exit")
  .action(async ({ config }) => {
    const { codexHook, preCodex } = await import("./codex.ts");
    if (config) {
      console.log(
        JSON.stringify({ hooks: { PreToolUse: [codexHook] } }, null, 2),
      );
      return;
    }
    // Let the launcher refuse before Codex's own hook timeout expires.
    const timeout = setTimeout(() => process.exit(1), 15_000).unref();
    const answer = await preCodex(await text(process.stdin));
    clearTimeout(timeout);
    if (answer) console.log(JSON.stringify(answer));
  });

try {
  await program.parseAsync();
} catch (error) {
  program.error(error instanceof Error ? error.message : String(error));
}
