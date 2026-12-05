import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { notification } from "./catalogue";
import {
  folderFakeProvider,
  inMemoryFakeProvider,
  type FakeProvider,
} from "./fake.server";
import { archiveOlderThan, notify } from "./notify.server";

const PAT = 1;
const ROBIN = 2;
const LIAM = 3;

function raised(refundRequestId: number) {
  return notification("refund-request.raised", LIAM, [PAT, ROBIN], {
    refundRequestId,
    courseId: 7,
    courseTitle: "Intro to Rust",
    buyerName: "Liam Walsh",
    reason: "Not for me.",
  });
}

async function sendOn(fake: FakeProvider, date: Date, refundRequestId: number) {
  vi.setSystemTime(date);
  await notify(raised(refundRequestId), fake);
}

afterEach(() => {
  vi.useRealTimers();
});

describe.each([
  ["in memory", () => inMemoryFakeProvider()],
  ["in a folder", () => folderFakeProvider(mkdtempSync(join(tmpdir(), "notifications-")))],
])("archiving old Notifications on the fake provider (%s)", (_, makeFake) => {
  it("archives every recipient's Notifications older than 30 days and keeps the newer ones", async () => {
    vi.useFakeTimers();
    const fake = makeFake();
    await sendOn(fake, new Date(2026, 8, 1, 9), 1);
    await sendOn(fake, new Date(2026, 9, 1, 9), 2);

    await archiveOlderThan(30, fake, new Date(2026, 9, 6, 12));

    for (const admin of [PAT, ROBIN]) {
      const feed = await fake.feed(admin);
      expect(feed.map((item) => item.url)).toEqual(["/admin/refunds?request=2"]);
    }
  });

  it("keeps a Notification that is exactly 30 days old", async () => {
    vi.useFakeTimers();
    const fake = makeFake();
    await sendOn(fake, new Date(2026, 8, 6, 12), 1);

    await archiveOlderThan(30, fake, new Date(2026, 9, 6, 12));

    expect(await fake.feed(PAT)).toHaveLength(1);
  });
});
