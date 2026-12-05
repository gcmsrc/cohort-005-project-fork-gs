import { describe, expect, it } from "vitest";
import { archiveItems, dayLabel, groupFeed, markItemsRead } from "./feed";
import type { FeedItem } from "./types";

let nextId = 1;

function refundRaised(
  insertedAt: Date,
  overrides: Partial<{
    buyerName: string;
    courseId: number;
    courseTitle: string;
    read: boolean;
  }> = {}
): FeedItem {
  const id = nextId++;
  const courseId = overrides.courseId ?? 7;
  const buyerName = overrides.buyerName ?? "Priya Shah";
  const courseTitle = overrides.courseTitle ?? "Intro to Rust";
  return {
    id: `n-${id}`,
    type: "refund-request.raised",
    actor: 100 + id,
    subject: `course-${courseId}`,
    text: `${buyerName} asked for a refund on ${courseTitle}: "Too fast"`,
    url: `/admin/refunds?request=${id}`,
    insertedAt: insertedAt.toISOString(),
    read: overrides.read ?? false,
    data: {
      refundRequestId: id,
      courseId,
      courseTitle,
      buyerName,
      reason: "Too fast",
    },
  };
}

describe("grouping the feed per subject per day", () => {
  it("folds Notifications of the same type on the same subject on the same day into one row", () => {
    const items = [
      refundRaised(new Date(2026, 11, 5, 15)),
      refundRaised(new Date(2026, 11, 5, 11)),
      refundRaised(new Date(2026, 11, 5, 9)),
    ];

    const groups = groupFeed(items);

    expect(groups).toHaveLength(1);
    expect(groups[0].ids).toEqual(items.map((item) => item.id));
  });

  it("keeps the same subject on different calendar days apart", () => {
    const items = [
      refundRaised(new Date(2026, 11, 5, 0, 10)),
      refundRaised(new Date(2026, 11, 4, 23, 50)),
    ];

    expect(groupFeed(items).map((group) => group.ids)).toEqual([
      [items[0].id],
      [items[1].id],
    ]);
  });

  it("keeps different subjects on the same day apart, newest group first", () => {
    const items = [
      refundRaised(new Date(2026, 11, 5, 15), { courseId: 1 }),
      refundRaised(new Date(2026, 11, 5, 14), { courseId: 2 }),
      refundRaised(new Date(2026, 11, 5, 13), { courseId: 1 }),
    ];

    expect(groupFeed(items).map((group) => group.ids)).toEqual([
      [items[0].id, items[2].id],
      [items[1].id],
    ]);
  });
});

describe("the folded row", () => {
  it("reads as the catalogue's folded text, naming the newest actor and counting the others", () => {
    const items = [
      refundRaised(new Date(2026, 11, 5, 15), { buyerName: "Priya Shah" }),
      refundRaised(new Date(2026, 11, 5, 14), { buyerName: "Sam Lee" }),
      refundRaised(new Date(2026, 11, 5, 13), { buyerName: "Sam Lee" }),
      refundRaised(new Date(2026, 11, 5, 12), { buyerName: "Ada Byron" }),
    ];

    const [group] = groupFeed(items);

    expect(group.text).toBe(
      "Priya Shah and 2 others asked for 4 refunds on Intro to Rust"
    );
  });

  it("says 'and 1 other' when two people are involved", () => {
    const [group] = groupFeed([
      refundRaised(new Date(2026, 11, 5, 15), { buyerName: "Priya Shah" }),
      refundRaised(new Date(2026, 11, 5, 14), { buyerName: "Sam Lee" }),
    ]);

    expect(group.text).toBe(
      "Priya Shah and 1 other asked for 2 refunds on Intro to Rust"
    );
  });

  it("names only the one person when they raised every Refund Request", () => {
    const [group] = groupFeed([
      refundRaised(new Date(2026, 11, 5, 15), { buyerName: "Priya Shah" }),
      refundRaised(new Date(2026, 11, 5, 14), { buyerName: "Priya Shah" }),
    ]);

    expect(group.text).toBe("Priya Shah asked for 2 refunds on Intro to Rust");
  });

  it("shows the people involved for the avatar stack, newest first, each once", () => {
    const [group] = groupFeed([
      refundRaised(new Date(2026, 11, 5, 15), { buyerName: "Priya Shah" }),
      refundRaised(new Date(2026, 11, 5, 14), { buyerName: "Sam Lee" }),
      refundRaised(new Date(2026, 11, 5, 13), { buyerName: "Priya Shah" }),
    ]);

    expect(group.actorNames).toEqual(["Priya Shah", "Sam Lee"]);
  });

  it("opens the pending Refund Requests for that course", () => {
    const [group] = groupFeed([
      refundRaised(new Date(2026, 11, 5, 15), { courseId: 7 }),
      refundRaised(new Date(2026, 11, 5, 14), { courseId: 7 }),
    ]);

    expect(group.url).toBe("/admin/refunds?course=7");
  });

  it("leaves a lone Notification unfolded: its own text and its own record", () => {
    const item = refundRaised(new Date(2026, 11, 5, 15));

    const [group] = groupFeed([item]);

    expect(group.text).toBe(item.text);
    expect(group.url).toBe(item.url);
  });
});

describe("day headers", () => {
  // Saturday 5 December 2026, mid-afternoon.
  const now = new Date(2026, 11, 5, 15);
  const at = (date: Date) => date.toISOString();

  it("reads Today for anything since midnight", () => {
    expect(dayLabel(at(new Date(2026, 11, 5, 0, 1)), now)).toBe("Today");
  });

  it("reads Yesterday for the day before", () => {
    expect(dayLabel(at(new Date(2026, 11, 4, 23, 59)), now)).toBe("Yesterday");
  });

  it("names the weekday within the last week", () => {
    expect(dayLabel(at(new Date(2026, 11, 3, 10)), now)).toBe("Thursday");
    expect(dayLabel(at(new Date(2026, 10, 29, 10)), now)).toBe("Sunday");
  });

  it("gives the date from a week back", () => {
    expect(dayLabel(at(new Date(2026, 10, 28, 10)), now)).toBe("28 November");
  });

  it("adds the year for an earlier year", () => {
    expect(dayLabel(at(new Date(2025, 11, 31, 10)), now)).toBe(
      "31 December 2025"
    );
  });
});

describe("acting on a folded row", () => {
  const items = () => [
    refundRaised(new Date(2026, 11, 5, 15), { courseId: 1 }),
    refundRaised(new Date(2026, 11, 5, 14), { courseId: 2 }),
    refundRaised(new Date(2026, 11, 5, 13), { courseId: 1 }),
  ];

  it("marks every Notification in the group read, and no other", () => {
    const loaded = items();
    const [folded] = groupFeed(loaded);

    const after = markItemsRead(loaded, folded.ids);

    expect(after.map((item) => item.read)).toEqual([true, false, true]);
    expect(groupFeed(after).map((group) => group.unread)).toEqual([
      false,
      true,
    ]);
  });

  it("archives every Notification in the group, and no other", () => {
    const loaded = items();
    const [folded] = groupFeed(loaded);

    const after = archiveItems(loaded, folded.ids);

    expect(after.map((item) => item.id)).toEqual([loaded[1].id]);
  });
});
