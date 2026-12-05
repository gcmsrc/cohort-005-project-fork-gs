import { beforeEach, describe, expect, it } from "vitest";
import { createTestDb, seedBaseData } from "~/test/setup";
import * as schema from "~/db/schema";
import { UserRole } from "~/db/schema";
import { raiseRefundRequest } from "~/lib/refunds.server";
import { inMemoryFakeProvider, type FakeProvider } from "./fake.server";
import { notify } from "./notify.server";

type TestDb = ReturnType<typeof createTestDb>;

const NOW = new Date(2026, 9, 6, 12, 0, 0);

let db: TestDb;
let base: ReturnType<typeof seedBaseData>;
let fake: FakeProvider;

beforeEach(() => {
  db = createTestDb();
  base = seedBaseData(db);
  fake = inMemoryFakeProvider();
});

function addUser(name: string, role: UserRole) {
  return db
    .insert(schema.users)
    .values({ name, email: `${name.split(" ")[0].toLowerCase()}@example.com`, role })
    .returning()
    .get();
}

function buyCourse(userId: number) {
  const purchase = db
    .insert(schema.purchases)
    .values({
      userId,
      courseId: base.course.id,
      amountPaid: 7900,
      createdAt: new Date(2026, 9, 3, 12).toISOString(),
    })
    .returning()
    .get();
  db.insert(schema.enrollments)
    .values({ userId, courseId: base.course.id })
    .run();
  return purchase;
}

function raise(buyerId: number, reason: string) {
  const purchase = buyCourse(buyerId);
  const result = raiseRefundRequest(db, purchase.id, buyerId, reason, NOW);
  if (!result.ok) throw new Error(result.error);
  return result;
}

describe("Refund Request raised", () => {
  it("notifies every Platform Admin with the buyer, the course and the quoted reason", async () => {
    const pat = addUser("Pat Admin", UserRole.Admin);
    const robin = addUser("Robin Admin", UserRole.Admin);
    const liam = addUser("Liam Walsh", UserRole.Student);

    const result = raise(liam.id, "The course was not what I expected.");
    await notify(result.notification, fake);

    for (const admin of [pat, robin]) {
      const feed = await fake.feed(admin.id);
      expect(feed).toHaveLength(1);
      expect(feed[0]).toMatchObject({
        type: "refund-request.raised",
        actor: liam.id,
        subject: `course-${base.course.id}`,
        text: 'Liam Walsh asked for a refund on Test Course: "The course was not what I expected."',
        url: `/admin/refunds?request=${result.refundRequestId}`,
        read: false,
      });
    }
  });

  it("notifies nobody who is not a Platform Admin", async () => {
    addUser("Pat Admin", UserRole.Admin);
    const liam = addUser("Liam Walsh", UserRole.Student);

    const result = raise(liam.id, "The course was not what I expected.");
    await notify(result.notification, fake);

    expect(await fake.feed(liam.id)).toEqual([]);
    expect(await fake.feed(base.instructor.id)).toEqual([]);
    expect(await fake.feed(base.user.id)).toEqual([]);
  });

  it("does not notify a Platform Admin of their own Refund Request, but does notify the others", async () => {
    const pat = addUser("Pat Admin", UserRole.Admin);
    const robin = addUser("Robin Admin", UserRole.Admin);

    const result = raise(pat.id, "Bought this by mistake, sorry.");
    await notify(result.notification, fake);

    expect(await fake.feed(pat.id)).toEqual([]);
    expect(await fake.feed(robin.id)).toHaveLength(1);
  });

  it("sends nothing when the only Platform Admin raised it", async () => {
    const pat = addUser("Pat Admin", UserRole.Admin);
    const sent: unknown[] = [];

    const result = raise(pat.id, "Bought this by mistake, sorry.");
    await notify(result.notification, {
      async send(notification) {
        sent.push(notification);
      },
    });

    expect(sent).toEqual([]);
  });
});

describe("notify", () => {
  it("logs a provider that throws instead of failing the action", async () => {
    addUser("Pat Admin", UserRole.Admin);
    const liam = addUser("Liam Walsh", UserRole.Student);
    const logged: unknown[][] = [];
    const originalError = console.error;
    console.error = (...args: unknown[]) => logged.push(args);

    try {
      const result = raise(liam.id, "The course was not what I expected.");
      await expect(
        notify(result.notification, {
          async send() {
            throw new Error("Knock is down");
          },
        })
      ).resolves.toBeUndefined();
    } finally {
      console.error = originalError;
    }

    expect(logged).toHaveLength(1);
    expect(String(logged[0][1])).toContain("Knock is down");
  });

  it("logs a provider that cannot be picked instead of failing the action", async () => {
    addUser("Pat Admin", UserRole.Admin);
    const liam = addUser("Liam Walsh", UserRole.Student);
    const logged: unknown[][] = [];
    const originalError = console.error;
    console.error = (...args: unknown[]) => logged.push(args);

    try {
      const result = raise(liam.id, "The course was not what I expected.");
      await expect(
        notify(result.notification, () => {
          throw new Error("Could not read .env");
        })
      ).resolves.toBeUndefined();
    } finally {
      console.error = originalError;
    }

    expect(logged).toHaveLength(1);
    expect(String(logged[0][1])).toContain("Could not read .env");
  });

  it("sends nothing when the write caused no Notification", async () => {
    const sent: unknown[] = [];

    await notify(null, {
      async send(notification) {
        sent.push(notification);
      },
    });

    expect(sent).toEqual([]);
  });
});
