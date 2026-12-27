import { join } from "node:path";
import { start } from "../packages/server/src/start.ts";

// A second planner that other devices can reach. 127.0.0.2 stands in for the
// network, so no firewall has to be opened. Its folder is the first argument.
const server = await start({
  folder: process.argv[2] ?? "",
  port: 0,
  webFolder: join(import.meta.dirname, "../packages/web/dist"),
  network: "127.0.0.2",
});
console.log(server.url);
