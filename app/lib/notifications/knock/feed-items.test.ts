import { describe, expect, it } from "vitest";
import { notification, notificationText } from "../catalogue";
import { inMemoryFakeProvider } from "../fake.server";
import { notify } from "../notify.server";
import { fromKnockFeedItem, toKnockTriggerData } from "./feed-items";

const PAT = 1;
const LIAM = 3;

const raised = notification("refund-request.raised", LIAM, [PAT], {
  refundRequestId: 41,
  courseId: 7,
  courseTitle: "Intro to Rust",
  buyerName: "Liam Walsh",
  reason: "Not for me.",
});

/** What the Knock adapter triggers the workflow with for `raised`. */
const triggerData = toKnockTriggerData({
  type: raised.type,
  actor: raised.actor,
  recipients: [PAT],
  subject: raised.subject,
  text: notificationText(raised.type, raised.data),
  url: raised.url,
  data: raised.data,
});

function knockItem(overrides: Partial<Parameters<typeof fromKnockFeedItem>[0]> = {}) {
  return {
    id: "knock-message-1",
    inserted_at: "2026-10-06T12:00:00.000Z",
    read_at: null,
    archived_at: null,
    data: triggerData,
    ...overrides,
  };
}

describe("a Notification delivered through Knock", () => {
  it("reads back exactly as the fake shows it: same text, link, subject, type, actor and payload", async () => {
    const fake = inMemoryFakeProvider();
    await notify(raised, fake);
    const [fromFake] = await fake.feed(PAT);

    const fromKnock = fromKnockFeedItem(knockItem());

    const { id: _fakeId, insertedAt: _fakeAt, ...fakeContent } = fromFake;
    expect(fromKnock).toEqual({
      ...fakeContent,
      id: "knock-message-1",
      insertedAt: "2026-10-06T12:00:00.000Z",
    });
    expect(fromKnock).toMatchObject({
      text: 'Liam Walsh asked for a refund on Intro to Rust: "Not for me."',
      url: "/admin/refunds?request=41",
    });
  });

  it("puts the catalogue's text and link where every workflow template reads them", () => {
    expect(triggerData).toMatchObject({
      text: 'Liam Walsh asked for a refund on Intro to Rust: "Not for me."',
      url: "/admin/refunds?request=41",
    });
  });

  it("is read once Knock has a read time for it", () => {
    expect(fromKnockFeedItem(knockItem({ read_at: "2026-10-06T13:00:00.000Z" }))?.read).toBe(true);
  });

  it("is left out of the feed when it is archived or was not sent by Cadence", () => {
    expect(fromKnockFeedItem(knockItem({ archived_at: "2026-10-07T00:00:00.000Z" }))).toBeNull();
    expect(fromKnockFeedItem(knockItem({ data: { text: "Hello from the dashboard" } }))).toBeNull();
    expect(fromKnockFeedItem(knockItem({ data: null }))).toBeNull();
  });
});
