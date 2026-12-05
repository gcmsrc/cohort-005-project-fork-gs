import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { notificationTypes } from "./catalogue";
import { KNOCK_WORKFLOWS_DIRECTORY, workflowKeys } from "./knock/workflow-keys";

describe("the Notification catalogue", () => {
  it.each(notificationTypes)(
    "has a Knock workflow folder for %s",
    (type) => {
      const folder = join(KNOCK_WORKFLOWS_DIRECTORY, workflowKeys[type]);
      expect(existsSync(join(folder, "workflow.json"))).toBe(true);
    }
  );

  it.each(notificationTypes)(
    "names the %s workflow after its type, with dots turned into dashes",
    (type) => {
      expect(workflowKeys[type]).toBe(type.replaceAll(".", "-"));
    }
  );

  it.each(notificationTypes)(
    "gives %s a single in-app feed step with the placeholder template",
    (type) => {
      const folder = join(KNOCK_WORKFLOWS_DIRECTORY, workflowKeys[type]);
      const workflow = JSON.parse(
        readFileSync(join(folder, "workflow.json"), "utf8")
      );
      expect(workflow.steps).toHaveLength(1);
      expect(workflow.steps[0].type).toBe("channel");
      expect(workflow.steps[0].template.action_url).toBe("{{ data.url }}");
      const body = readFileSync(
        join(folder, workflow.steps[0].template["markdown_body@"]),
        "utf8"
      );
      expect(body.trim()).toBe("{{ data.text }}");
    }
  );
});
