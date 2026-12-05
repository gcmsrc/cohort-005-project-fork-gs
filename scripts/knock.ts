import { spawnSync } from "node:child_process";

// ─── The Knock CLI, pinned ───
// Runs Knock's CLI through npx at a pinned version instead of installing it:
// it pulls in thousands of packages (and an install script) that the app
// never needs. `knock.json` points it at the workflow files beside the
// adapter. Used by `npm run knock:push` and `npm run knock:promote`.

const KNOCK_CLI = "@knocklabs/cli@1.6.3";

const result = spawnSync("npx", ["--yes", KNOCK_CLI, ...process.argv.slice(2)], {
  stdio: "inherit",
});
process.exit(result.status ?? 1);
