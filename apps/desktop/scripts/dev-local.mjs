// `npm run dev:local`: the desktop app on this checkout's web app, which runs
// on dev Convex. Starts `pnpm --filter web dev` (port 43123) when it isn't
// already running, waits for it, then opens the app with Developer → Server
// set to "this checkout". Ctrl-C stops both.
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import path from "node:path";

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, "../../..");
const url = "http://127.0.0.1:43123/sign-in";

const up = () => fetch(url, { redirect: "manual" }).then(() => true, () => false);

let web = null;
if (!(await up())) {
  console.log("Starting the web app (pnpm --filter web dev)…");
  web = spawn("pnpm", ["--filter", "web", "dev"], { cwd: root, stdio: "inherit" });
  for (let tries = 0; !(await up()); tries += 1) {
    if (tries > 120) {
      console.error("The web app didn't start on 127.0.0.1:43123.");
      web.kill();
      process.exit(1);
    }
    await new Promise((resolve) => setTimeout(resolve, 1000));
  }
}

const electron = spawn("npx", ["electron", "."], {
  cwd: path.resolve(here, ".."),
  stdio: "inherit",
  env: { ...process.env, NIDUS_SERVER: "local" },
});
electron.on("exit", (code) => {
  web?.kill();
  process.exit(code ?? 0);
});
process.on("SIGINT", () => {
  electron.kill();
  web?.kill();
});
