import { beforeEach, describe, expect, it } from "vitest";
import { createTestDb, seedBaseData } from "~/test/setup";
import * as schema from "~/db/schema";
import { UserRole } from "~/db/schema";
import {
  approveRefundRequest,
  declineRefundRequest,
  raiseRefundRequest,
} from "~/lib/refunds.server";
import { inMemoryFakeProvider, type FakeProvider } from "./fake.server";
import { notify } from "./notify.server";

type TestDb = ReturnType<typeof createTestDb>;

const NOW = new Date(2026, 9, 6, 12, 0, 0);

let db: TestDb;
let base: ReturnType<typeof seedBaseData>;
let fake: FakeProvider;
let pat: typeof schema.users.$inferSelect;

beforeEach(() => {
  db = createTestDb();
  base = seedBaseData(db);
  fake = inMemoryFakeProvider();
  pat = addUser("Pat Admin", UserRole.Admin);
});

function addUser(name: string, role: UserRole) {
  return db
    .insert(schema.users)
    .values({ name, email: `${name.split(" ")[0].toLowerCase()}@example.com`, role })
    .returning()
    .get();
}

function buy(userId: number, amountPaid: number) {
  return db
    .insert(schema.purchases)
    .values({
      userId,
      courseId: base.course.id,
      amountPaid,
      createdAt: new Date(2026, 9, 3, 12).toISOString(),
    })
    .returning()
    .get();
}

function buyForSelf(userId: number) {
  const purchase = buy(userId, 7900);
  db.insert(schema.enrollments)
    .values({ userId, courseId: base.course.id })
    .run();
  return purchase;
}

function buySeats(userId: number, seats: number) {
  const team = db.insert(schema.teams).values({}).returning().get();
  const purchase = buy(userId, 7900 * seats);
  for (let i = 0; i < seats; i++) {
    db.insert(schema.coupons)
      .values({
        teamId: team.id,
        courseId: base.course.id,
        code: `SEAT-${purchase.id}-${i}`,
        purchaseId: purchase.id,
      })
      .run();
  }
  return purchase;
}

function raise(purchaseId: number, buyerId: number) {
  const result = raiseRefundRequest(db, purchaseId, buyerId, "Not for me.", NOW);
  if (!result.ok) throw new Error(result.error);
  return result.refundRequestId;
}

function approve(refundRequestId: number, note: string | null = null) {
  const result = approveRefundRequest(db, refundRequestId, pat.id, note, NOW);
  if (!result.ok) throw new Error(result.error);
  return result;
}

function decline(refundRequestId: number, note: string) {
  const result = declineRefundRequest(db, refundRequestId, pat.id, note, NOW);
  if (!result.ok) throw new Error(result.error);
  return result;
}

describe("Refund Request approved", () => {
  it("tells the Student their refund was approved, with the course and the amount", async () => {
    const liam = addUser("Liam Walsh", UserRole.Student);
    const refundRequestId = raise(buyForSelf(liam.id).id, liam.id);

    await notify(approve(refundRequestId).notification, fake);

    const feed = await fake.feed(liam.id);
    expect(feed).toHaveLength(1);
    expect(feed[0]).toMatchObject({
      type: "refund-request.approved",
      actor: pat.id,
      subject: `refund-request-${refundRequestId}`,
      text: "Your refund for Test Course was approved. $79.00 is on its way back to you.",
      url: `/settings#refund-${refundRequestId}`,
      read: false,
    });
  });
});

describe("Refund Request declined", () => {
  it("tells the Student their refund request was declined, quoting the Platform Admin's note", async () => {
    const liam = addUser("Liam Walsh", UserRole.Student);
    const refundRequestId = raise(buyForSelf(liam.id).id, liam.id);

    await notify(
      decline(refundRequestId, "  You have watched most of it.  ").notification,
      fake
    );

    const feed = await fake.feed(liam.id);
    expect(feed).toHaveLength(1);
    expect(feed[0]).toMatchObject({
      type: "refund-request.declined",
      actor: pat.id,
      subject: `refund-request-${refundRequestId}`,
      text: 'Your refund request for Test Course was declined: "You have watched most of it."',
      url: `/settings#refund-${refundRequestId}`,
    });
  });
});

describe("a decision on a Team Licence", () => {
  it("tells the Team Admin their refund was approved, with the whole amount paid", async () => {
    const tara = addUser("Tara Team", UserRole.Student);
    const refundRequestId = raise(buySeats(tara.id, 3).id, tara.id);

    await notify(approve(refundRequestId).notification, fake);

    expect(await fake.feed(tara.id)).toMatchObject([
      {
        type: "refund-request.approved",
        text: "Your refund for Test Course was approved. $237.00 is on its way back to you.",
        url: `/settings#refund-${refundRequestId}`,
      },
    ]);
  });

  it("tells the Team Admin their refund request was declined, quoting the note", async () => {
    const tara = addUser("Tara Team", UserRole.Student);
    const refundRequestId = raise(buySeats(tara.id, 3).id, tara.id);

    await notify(decline(refundRequestId, "Seats were in use.").notification, fake);

    expect(await fake.feed(tara.id)).toMatchObject([
      {
        type: "refund-request.declined",
        text: 'Your refund request for Test Course was declined: "Seats were in use."',
      },
    ]);
  });
});

describe("a Platform Admin deciding their own Refund Request", () => {
  it("is not notified when they approve it", async () => {
    const refundRequestId = raise(buyForSelf(pat.id).id, pat.id);

    await notify(approve(refundRequestId).notification, fake);

    expect(await fake.feed(pat.id)).toEqual([]);
  });

  it("is not notified when they decline it", async () => {
    const refundRequestId = raise(buyForSelf(pat.id).id, pat.id);

    await notify(decline(refundRequestId, "Changed my mind.").notification, fake);

    expect(await fake.feed(pat.id)).toEqual([]);
  });
});

describe("the refund decision", () => {
  it("returns the buyer, course, amount and stored note beside the unchanged email", () => {
    const liam = addUser("Liam Walsh", UserRole.Student);
    const refundRequestId = raise(buyForSelf(liam.id).id, liam.id);

    const result = approve(refundRequestId, "Sorry it didn't work out.");

    expect(result).toMatchObject({
      buyerId: liam.id,
      courseTitle: "Test Course",
      amount: "$79.00",
      note: "Sorry it didn't work out.",
      email: {
        to: "liam@example.com",
        subject: "Refund approved — Test Course",
        body: [
          "Hi Liam Walsh,",
          "",
          'We have approved your refund request for "Test Course".',
          "$79.00, the full amount you paid, is on its way back to you.",
          "",
          "Sorry it didn't work out.",
          "",
          "— The Cadence team",
        ].join("\n"),
      },
    });
  });
});
