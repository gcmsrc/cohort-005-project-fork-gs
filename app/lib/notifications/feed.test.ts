import { describe, expect, it } from "vitest";
import { archiveItems, dayLabel, groupFeed, markItemsRead } from "./feed";
import { notification, notificationText, type NotificationPayloads, type NotificationType } from "./catalogue";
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

/** A feed item of any type, worded and linked by the catalogue. */
function feedItem<T extends NotificationType>(
  type: T,
  data: NotificationPayloads[T],
  insertedAt: Date
): FeedItem {
  const id = nextId++;
  const sent = notification(type, 0, [1], data);
  return {
    id: `n-${id}`,
    type,
    actor: 100 + id,
    subject: sent.subject,
    text: notificationText(type, data),
    url: sent.url,
    insertedAt: insertedAt.toISOString(),
    read: false,
    data,
  };
}

const today = (hour: number) => new Date(2026, 11, 5, hour);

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

  it("keeps different types on the same subject apart", () => {
    const course = { courseId: 7, courseTitle: "Intro to Rust" };
    const items = [
      feedItem("purchase.made", { ...course, buyerId: 1, buyerName: "Ann" }, today(15)),
      feedItem("seat.claimed", { ...course, seatId: 3, studentName: "Bo" }, today(14)),
    ];

    expect(groupFeed(items)).toHaveLength(2);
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

describe("folded rows for each kind of subject", () => {
  const course = { courseId: 7, courseTitle: "Intro to Rust" };
  const lesson = {
    lessonId: 42,
    lessonTitle: "Ownership",
    courseSlug: "intro-to-rust",
  };

  it("counts the Seats claimed on a course and opens the Team page for that course", () => {
    const [group] = groupFeed([
      feedItem("seat.claimed", { ...course, seatId: 1, studentName: "Priya Shah" }, today(15)),
      feedItem("seat.claimed", { ...course, seatId: 2, studentName: "Sam Lee" }, today(14)),
      feedItem("seat.claimed", { ...course, seatId: 3, studentName: "Ada Byron" }, today(13)),
    ]);

    expect(group.text).toBe(
      "Priya Shah and 2 others claimed 3 Seats on Intro to Rust"
    );
    expect(group.url).toBe("/team?course=7");
  });

  it("names who bought a course and opens the course's Students page", () => {
    const [group] = groupFeed([
      feedItem("purchase.made", { ...course, buyerId: 1, buyerName: "Priya Shah" }, today(15)),
      feedItem("purchase.made", { ...course, buyerId: 2, buyerName: "Sam Lee" }, today(14)),
    ]);

    expect(group.text).toBe("Priya Shah and 1 other bought Intro to Rust");
    expect(group.url).toBe("/instructor/7/students");
  });

  it("counts the Questions asked on a lesson and opens its Unanswered Questions", () => {
    const [group] = groupFeed([
      feedItem("question.asked", { ...lesson, commentId: 1, studentName: "Priya Shah" }, today(15)),
      feedItem("question.asked", { ...lesson, commentId: 2, studentName: "Priya Shah" }, today(14)),
    ]);

    expect(group.text).toBe("Priya Shah asked 2 questions on Ownership");
    expect(group.url).toBe("/instructor/questions?lesson=42");
  });

  it("counts the replies to your comments on a lesson and opens the lesson's comments", () => {
    const [group] = groupFeed([
      feedItem("comment.replied", { ...lesson, replyId: 8, studentName: "Priya Shah" }, today(15)),
      feedItem("comment.replied", { ...lesson, replyId: 9, studentName: "Sam Lee" }, today(14)),
    ]);

    expect(group.text).toBe(
      "Priya Shah and 1 other replied 2 times to your comments on Ownership"
    );
    expect(group.url).toBe("/courses/intro-to-rust/lessons/42#comments");
  });

  it("counts the answers to one Question and opens that Question", () => {
    const question = { ...lesson, questionId: 5, instructorName: "Sarah Chen" };
    const [group] = groupFeed([
      feedItem("question.answered", { ...question, replyId: 8 }, today(15)),
      feedItem("question.answered", { ...question, replyId: 9 }, today(14)),
    ]);

    expect(group.text).toBe(
      "Sarah Chen answered your question on Ownership 2 times"
    );
    expect(group.url).toBe("/courses/intro-to-rust/lessons/42#comment-5");
  });

  it("says where a course's status ended up after several changes", () => {
    const [group] = groupFeed([
      feedItem("course.status-changed", { ...course, from: "draft", to: "published" }, today(15)),
      feedItem("course.status-changed", { ...course, from: "published", to: "draft" }, today(14)),
    ]);

    expect(group.text).toBe(
      "A Platform Admin changed the status of Intro to Rust 2 times; it is now published"
    );
    expect(group.url).toBe("/instructor/7");
  });

  it("says what your role ended up as after several changes", () => {
    const [group] = groupFeed([
      feedItem("user.role-changed", { userId: 3, role: "admin" }, today(15)),
      feedItem("user.role-changed", { userId: 3, role: "instructor" }, today(14)),
    ]);

    expect(group.text).toBe(
      "Your role was changed 2 times; it is now Platform Admin"
    );
    expect(group.url).toBe("/settings");
  });

  it("says which of your details a Platform Admin changed across several edits", () => {
    const [group] = groupFeed([
      feedItem("user.details-changed", { userId: 3, nameChanged: true, emailChanged: false }, today(15)),
      feedItem("user.details-changed", { userId: 3, nameChanged: false, emailChanged: true }, today(14)),
    ]);

    expect(group.text).toBe(
      "Your name and email were changed 2 times by a Platform Admin"
    );
    expect(group.url).toBe("/settings");
  });

  it("shows the newest decision when one Refund Request is decided more than once in a day", () => {
    const refund = { refundRequestId: 4, courseTitle: "Intro to Rust" };
    const newest = feedItem("refund-request.approved", { ...refund, amount: "$79.00" }, today(15));
    const [group] = groupFeed([
      newest,
      feedItem("refund-request.approved", { ...refund, amount: "$79.00" }, today(14)),
    ]);

    expect(group.text).toBe(newest.text);
    expect(group.url).toBe("/settings#refund-4");
  });

  it("names the Team Admin when one Team Licence shows up twice in a day", () => {
    const licence = { ...course, purchaseId: 6, buyerName: "Tess Admin", seatCount: 5 };
    const [group] = groupFeed([
      feedItem("team-licence.bought", licence, today(15)),
      feedItem("team-licence.bought", licence, today(14)),
    ]);

    expect(group.actorNames).toEqual(["Tess Admin"]);
    expect(group.url).toBe("/instructor/7/students");
  });
});
