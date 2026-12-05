import crypto from "crypto";
import { and, eq } from "drizzle-orm";
import {
  coupons,
  courses,
  enrollments,
  purchases,
  teamMembers,
  teams,
  TeamMemberRole,
  users,
} from "~/db/schema";
import { getSeatAvailability, type Db } from "~/lib/refunds.server";
import { notification, type NotifyInput } from "~/lib/notifications/catalogue";

// ─── Purchases ───
// Buying a course: an Individual Purchase or a Team Licence. Every function takes the database
// first, so tests can hand in an in-memory one. Uses positional parameters
// (project convention).

type Purchase = typeof purchases.$inferSelect;
type Enrollment = typeof enrollments.$inferSelect;
type Seat = typeof coupons.$inferSelect;
type Team = typeof teams.$inferSelect;

function getCourse(db: Db, courseId: number) {
  return db.select().from(courses).where(eq(courses.id, courseId)).get();
}

function getUser(db: Db, userId: number) {
  return db.select().from(users).where(eq(users.id, userId)).get();
}

export function isEnrolled(db: Db, userId: number, courseId: number) {
  const existing = db
    .select({ id: enrollments.id })
    .from(enrollments)
    .where(
      and(eq(enrollments.userId, userId), eq(enrollments.courseId, courseId))
    )
    .get();
  return !!existing;
}

function createPurchase(
  db: Db,
  userId: number,
  courseId: number,
  amountPaid: number,
  country: string | null
): Purchase {
  return db
    .insert(purchases)
    .values({ userId, courseId, amountPaid, country })
    .returning()
    .get();
}

export type IndividualPurchaseResult =
  | {
      ok: true;
      purchase: Purchase;
      enrollment: Enrollment;
      notification: NotifyInput<"purchase.made">;
    }
  | { ok: false; error: string };

/**
 * A Student buys a course for themselves: records the Individual Purchase,
 * enrolls them, and tells the course's Instructor.
 */
export function makeIndividualPurchase(
  db: Db,
  buyerId: number,
  courseId: number,
  amountPaid: number,
  country: string | null
): IndividualPurchaseResult {
  const course = getCourse(db, courseId);
  if (!course) return { ok: false, error: "Course not found" };
  const buyer = getUser(db, buyerId);
  if (!buyer) return { ok: false, error: "User not found" };
  if (isEnrolled(db, buyerId, courseId)) {
    return { ok: false, error: "You are already enrolled in this course" };
  }

  const purchase = createPurchase(db, buyerId, courseId, amountPaid, country);
  const enrollment = db
    .insert(enrollments)
    .values({ userId: buyerId, courseId })
    .returning()
    .get();

  return {
    ok: true,
    purchase,
    enrollment,
    notification: notification("purchase.made", buyer.id, [course.instructorId], {
      courseId: course.id,
      courseTitle: course.title,
      buyerId: buyer.id,
      buyerName: buyer.name,
    }),
  };
}

// ─── Team Licences and Seats ───

export const SEAT_ON_HOLD =
  "This seat can't be claimed right now. Ask the person who shared it with you.";
export const SEAT_REFUNDED =
  "This seat is no longer available. Ask the person who shared it with you.";

export function getSeatByCode(db: Db, code: string): Seat | undefined {
  return db.select().from(coupons).where(eq(coupons.code, code)).get();
}

export type ClaimSeatResult =
  | {
      ok: true;
      seat: Seat;
      purchase: Purchase;
      enrollment: Enrollment;
      notification: NotifyInput<"seat.claimed">;
    }
  | { ok: false; error: string };

/**
 * A Student claims a Seat on a Team Licence by its code: marks the Seat
 * claimed, enrolls them, and tells the Team Admin who bought the Team Licence.
 */
export function claimSeat(
  db: Db,
  code: string,
  userId: number,
  userCountry: string,
  now: Date
): ClaimSeatResult {
  const seat = getSeatByCode(db, code);
  if (!seat) {
    return { ok: false, error: "Coupon not found" };
  }

  if (seat.redeemedByUserId !== null) {
    return { ok: false, error: "Coupon has already been redeemed" };
  }

  const availability = getSeatAvailability(db, seat);
  if (availability === "on_hold") {
    return { ok: false, error: SEAT_ON_HOLD };
  }
  if (availability === "refunded") {
    return { ok: false, error: SEAT_REFUNDED };
  }

  if (isEnrolled(db, userId, seat.courseId)) {
    return { ok: false, error: "You are already enrolled in this course" };
  }

  const purchase = db
    .select()
    .from(purchases)
    .where(eq(purchases.id, seat.purchaseId))
    .get();
  if (!purchase) {
    return { ok: false, error: "Coupon not found" };
  }

  if (purchase.country && purchase.country !== userCountry) {
    return {
      ok: false,
      error:
        "This coupon can only be redeemed from the same country as the purchaser",
    };
  }

  const course = getCourse(db, seat.courseId);
  const student = getUser(db, userId);
  if (!course || !student) {
    return { ok: false, error: "Coupon not found" };
  }

  const claimedSeat = db
    .update(coupons)
    .set({ redeemedByUserId: userId, redeemedAt: now.toISOString() })
    .where(eq(coupons.id, seat.id))
    .returning()
    .get();

  const enrollment = db
    .insert(enrollments)
    .values({ userId, courseId: seat.courseId })
    .returning()
    .get();

  return {
    ok: true,
    seat: claimedSeat,
    purchase,
    enrollment,
    notification: notification("seat.claimed", student.id, [purchase.userId], {
      seatId: seat.id,
      courseId: course.id,
      courseTitle: course.title,
      studentName: student.name,
    }),
  };
}

function getTeamForAdmin(db: Db, userId: number): Team | undefined {
  const membership = db
    .select()
    .from(teamMembers)
    .where(
      and(
        eq(teamMembers.userId, userId),
        eq(teamMembers.role, TeamMemberRole.Admin)
      )
    )
    .get();

  if (!membership) return undefined;

  return db.select().from(teams).where(eq(teams.id, membership.teamId)).get();
}

function getOrCreateTeamForUser(db: Db, userId: number): Team {
  const existingTeam = getTeamForAdmin(db, userId);
  if (existingTeam) return existingTeam;

  const team = db.insert(teams).values({}).returning().get();
  db.insert(teamMembers)
    .values({ teamId: team.id, userId, role: TeamMemberRole.Admin })
    .run();
  return team;
}

function createSeats(
  db: Db,
  teamId: number,
  courseId: number,
  purchaseId: number,
  quantity: number
): Seat[] {
  const created: Seat[] = [];
  for (let i = 0; i < quantity; i++) {
    const seat = db
      .insert(coupons)
      .values({
        teamId,
        courseId,
        code: crypto.randomBytes(12).toString("base64url"),
        purchaseId,
      })
      .returning()
      .get();
    created.push(seat);
  }
  return created;
}

export type TeamLicenceResult = {
  purchase: Purchase;
  team: Team;
  seats: Seat[];
  notification: NotifyInput<"team-licence.bought">;
};

/**
 * A Team Admin buys a Team Licence: records the Purchase, makes the buyer a
 * Team Admin, creates the Seats, and tells the course's Instructor. The buyer
 * is not enrolled.
 */
export function buyTeamLicence(
  db: Db,
  buyerId: number,
  courseId: number,
  amountPaid: number,
  country: string | null,
  quantity: number
): TeamLicenceResult {
  const course = getCourse(db, courseId);
  if (!course) throw new Error("Course not found");
  const buyer = getUser(db, buyerId);
  if (!buyer) throw new Error("User not found");

  const purchase = createPurchase(db, buyerId, courseId, amountPaid, country);
  const team = getOrCreateTeamForUser(db, buyerId);
  const seats = createSeats(db, team.id, courseId, purchase.id, quantity);

  return {
    purchase,
    team,
    seats,
    notification: notification(
      "team-licence.bought",
      buyer.id,
      [course.instructorId],
      {
        purchaseId: purchase.id,
        courseId: course.id,
        courseTitle: course.title,
        buyerName: buyer.name,
        seatCount: seats.length,
      }
    ),
  };
}
