// Added by "planner init". Running it again replaces this file.
// It refuses the edit, write and patch tools without an approved plan.
import { spawn } from "node:child_process";
import { homedir } from "node:os";

const EDITS = ["edit", "write", "patch"];
const FAILED =
  "The planner command was not found or failed, so this edit was refused. Stop and ask the person to check that planner doctor works in a new terminal.";

/** Asks the planner command. Only a clear yes allows the edit. */
function ask(question) {
  return new Promise((resolve) => {
    let output = "";
    // On Windows the command is a .bat file, which only a shell can start. The
    // home folder keeps a file in the repository from being run instead.
    const planner = spawn("planner hook opencode", {
      shell: true,
      cwd: homedir(),
      windowsHide: true,
      stdio: ["pipe", "pipe", "ignore"],
    });
    const refuse = () => resolve({ allowed: false, reason: FAILED });
    const timer = setTimeout(() => {
      refuse();
      planner.kill();
    }, 30_000);
    planner.on("error", refuse);
    planner.stdin.on("error", () => {});
    planner.stdout.on("data", (data) => {
      output += data;
    });
    planner.on("close", (code) => {
      clearTimeout(timer);
      try {
        const answer = JSON.parse(output);
        if (code !== 0) refuse();
        else if (answer.allowed === true) resolve({ allowed: true });
        else resolve({ allowed: false, reason: answer.reason || FAILED });
      } catch {
        refuse();
      }
    });
    planner.stdin.end(JSON.stringify(question));
  });
}

// agent.OPENCODE.1, agent.OPENCODE.2
export default {
  id: "planner",
  async setup(ctx) {
    await ctx.tool.hook("execute.before", async (event) => {
      if (!EDITS.includes(event.tool)) return;
      const folder = ctx.location.directory;
      const { allowed, reason } = await ask({ folder, input: event.input });
      // An error here stops the tool, and the agent reads its text.
      if (!allowed) throw new Error(reason);
    });
  },
};
