import { tmpdir } from "node:os";
import { join } from "node:path";

/** Data of the test server. It is emptied at the start of each run. */
export const dataFolder = join(tmpdir(), "planner-e2e");
export const address = "http://127.0.0.1:4318";

/** For a change that a test makes itself. The planner page sends this too. */
export const fromPage = { origin: address };
