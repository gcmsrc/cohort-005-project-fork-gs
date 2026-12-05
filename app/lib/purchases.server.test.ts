import { beforeEach, describe, expect, it } from "vitest";
import { createTestDb, seedBaseData } from "~/test/setup";
import * as schema from "~/db/schema";
import { UserRole } from "~/db/schema";
import {
  inMemoryFakeProvider,
  type FakeProvider,
} from "~/lib/notifications/fake.server";
import { notify } from "~/lib/notifications/notify.server";
import {
  buyTeamLicence,
  claimSeat,
  makeIndividualPurchase,
} from "./purchases.server";

type TestDb = ReturnType<typeof createTestDb>;

let db: TestDb;
let base: ReturnType<typeof seedBaseData>;
let fake: FakeProvider;

beforeEach(() => {
  db = createTestDb();
  base = seedBaseData(db);
  fake = inMemoryFakeProvider();
});

function addUser(name: string, role: UserRole = UserRole.Student) {
  return db
    .insert(schema.users)
    .values({
      name,
      email: `${name.split(" ")[0].toLowerCase()}@example.com`,
      role,
    })
    .returning()
    .get();
}

function buyIndividually(buyerId: number) {
  const result = makeIndividualPurchase(
    db,
    buyerId,
    base.course.id,
    7900,
    "GB"
  );
  if (!result.ok) throw new Error(result.error);
  return result;
}

describe("Individual Purchase made", () => {
  it("notifies the course's Instructor and links to the buyer's row on the Students page", async () => {
    const liam = addUser("Liam Walsh");

    const result = buyIndividually(liam.id);
    await notify(result.notification, fake);

    const feed = await fake.feed(base.instructor.id);
    expect(feed).toHaveLength(1);
    expect(feed[0]).toMatchObject({
      type: "purchase.made",
      actor: liam.id,
      subject: `course-${base.course.id}`,
      text: "Liam Walsh bought Test Course",
      url: `/instructor/${base.course.id}/students?student=${liam.id}`,
      read: false,
    });
    expect(await fake.feed(liam.id)).toEqual([]);
  });

  it("notifies nobody when the Instructor buys their own course", async () => {
    const sent: unknown[] = [];

    const result = buyIndividually(base.instructor.id);
    await notify(result.notification, {
      async send(notification) {
        sent.push(notification);
      },
    });

    expect(sent).toEqual([]);
  });
});

describe("Team Licence bought", () => {
  it("notifies the course's Instructor with the number of Seats and links to the Students page", async () => {
    const tara = addUser("Tara Admin");

    const result = buyTeamLicence(db, tara.id, base.course.id, 3 * 7900, "GB", 3);
    await notify(result.notification, fake);

    const feed = await fake.feed(base.instructor.id);
    expect(feed).toHaveLength(1);
    expect(feed[0]).toMatchObject({
      type: "team-licence.bought",
      actor: tara.id,
      subject: `purchase-${result.purchase.id}`,
      text: "Tara Admin bought 3 Seats on Test Course",
      url: `/instructor/${base.course.id}/students`,
    });
    expect(result.seats).toHaveLength(3);
    expect(await fake.feed(tara.id)).toEqual([]);
  });

  it("says Seat, not Seats, for a Team Licence of one", async () => {
    const tara = addUser("Tara Admin");

    const result = buyTeamLicence(db, tara.id, base.course.id, 7900, "GB", 1);
    await notify(result.notification, fake);

    const [item] = await fake.feed(base.instructor.id);
    expect(item.text).toBe("Tara Admin bought 1 Seat on Test Course");
  });
});

describe("Seat claimed", () => {
  const NOW = new Date(2026, 9, 6, 12, 0, 0);

  it("notifies the Team Admin and links to the Seat on the Team page", async () => {
    const tara = addUser("Tara Admin");
    const liam = addUser("Liam Walsh");
    const licence = buyTeamLicence(db, tara.id, base.course.id, 7900, "GB", 2);
    const seat = licence.seats[1];

    const result = claimSeat(db, seat.code, liam.id, "GB", NOW);
    if (!result.ok) throw new Error(result.error);
    await notify(result.notification, fake);

    expect(result.seat.id).toBe(seat.id);
    expect(result.purchase.id).toBe(licence.purchase.id);
    const feed = await fake.feed(tara.id);
    expect(feed).toHaveLength(1);
    expect(feed[0]).toMatchObject({
      type: "seat.claimed",
      actor: liam.id,
      subject: `course-${base.course.id}`,
      text: "Liam Walsh claimed a Seat on Test Course",
      url: `/team?seat=${seat.id}`,
    });
    expect(await fake.feed(liam.id)).toEqual([]);
    expect(await fake.feed(base.instructor.id)).toEqual([]);
  });

  it("notifies nobody when the Team Admin claims their own Seat", async () => {
    const tara = addUser("Tara Admin");
    const licence = buyTeamLicence(db, tara.id, base.course.id, 7900, "GB", 1);
    const sent: unknown[] = [];

    const result = claimSeat(db, licence.seats[0].code, tara.id, "GB", NOW);
    if (!result.ok) throw new Error(result.error);
    await notify(result.notification, {
      async send(notification) {
        sent.push(notification);
      },
    });

    expect(sent).toEqual([]);
  });

  it("refuses a Seat that is already claimed", () => {
    const tara = addUser("Tara Admin");
    const liam = addUser("Liam Walsh");
    const licence = buyTeamLicence(db, tara.id, base.course.id, 7900, "GB", 1);
    claimSeat(db, licence.seats[0].code, liam.id, "GB", NOW);

    const result = claimSeat(db, licence.seats[0].code, base.user.id, "GB", NOW);

    expect(result).toEqual({
      ok: false,
      error: "Coupon has already been redeemed",
    });
  });
});
