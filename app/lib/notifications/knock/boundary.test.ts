import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";
import { KNOCK_WORKFLOWS_DIRECTORY } from "./workflow-keys";

// Knock stays behind the adapter (ADR 0014): one file on the server, one on
// the client. Everything else talks to the provider interface.
const KNOCK_ADAPTER_FILES = [
  "app/lib/notifications/knock/adapter.server.ts",
  "app/lib/notifications/knock/feed.client.tsx",
];

function sourceFiles(directory: string): string[] {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) return sourceFiles(path);
    return /\.(ts|tsx)$/.test(entry.name) ? [path] : [];
  });
}

describe("the Knock adapter boundary", () => {
  it("is the only place that imports a Knock package", () => {
    const importers = sourceFiles("app")
      .filter((file) =>
        /(from\s+|import\s*\(\s*|require\s*\(\s*)["']@knocklabs\//.test(readFileSync(file, "utf8"))
      )
      .map((file) => relative(".", file));

    expect(importers.sort()).toEqual([...KNOCK_ADAPTER_FILES].sort());
  });

  it("points the Knock CLI at the workflows folder through knock.json", () => {
    const { knockDir } = JSON.parse(readFileSync("knock.json", "utf8"));

    // The CLI reads workflows from `<knockDir>/workflows`.
    expect(join(knockDir, "workflows")).toBe(KNOCK_WORKFLOWS_DIRECTORY);
    expect(existsSync(KNOCK_WORKFLOWS_DIRECTORY)).toBe(true);
  });
});
