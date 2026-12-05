import { eq } from "drizzle-orm";
import type { BetterSQLite3Database } from "drizzle-orm/better-sqlite3";
import * as schema from "~/db/schema";
import { CourseStatus, UserRole, courses, users } from "~/db/schema";
import { notification, type NotifyInput } from "~/lib/notifications/catalogue";

// ─── Platform Admin changes ───
// What a Platform Admin changes on something that belongs to someone else: a
// course's status, a user's role, a user's name or email. Each change reads
// the old value first, so it can tell the owner what changed — and stay quiet
// when nothing did. Every function takes the database first, so tests can
// hand in an in-memory one.

type Db = BetterSQLite3Database<typeof schema>;

type Failure = { ok: false; status: number; error: string };

export type CourseStatusResult =
  | { ok: true; notification: NotifyInput<"course.status-changed"> | null }
  | Failure;

/** A Platform Admin sets a course's status; its Instructor is told. */
export function changeCourseStatus(
  db: Db,
  adminId: number,
  courseId: number,
  status: CourseStatus,
  now: Date = new Date()
): CourseStatusResult {
  const course = db.select().from(courses).where(eq(courses.id, courseId)).get();
  if (!course) return { ok: false, status: 404, error: "Course not found." };

  db.update(courses)
    .set({ status, updatedAt: now.toISOString() })
    .where(eq(courses.id, courseId))
    .run();

  if (course.status === status) return { ok: true, notification: null };

  return {
    ok: true,
    notification: notification("course.status-changed", adminId, [course.instructorId], {
      courseId: course.id,
      courseTitle: course.title,
      from: course.status,
      to: status,
    }),
  };
}

export type UserRoleResult =
  | { ok: true; notification: NotifyInput<"user.role-changed"> | null }
  | Failure;

/** A Platform Admin sets a user's role; the user is told. */
export function changeUserRole(
  db: Db,
  adminId: number,
  userId: number,
  role: UserRole
): UserRoleResult {
  const user = db.select().from(users).where(eq(users.id, userId)).get();
  if (!user) return { ok: false, status: 404, error: "User not found." };

  db.update(users).set({ role }).where(eq(users.id, userId)).run();

  if (user.role === role) return { ok: true, notification: null };

  return {
    ok: true,
    notification: notification("user.role-changed", adminId, [user.id], {
      userId: user.id,
      role,
    }),
  };
}

export type UserDetailsResult =
  | { ok: true; notification: NotifyInput<"user.details-changed"> | null }
  | Failure;

/** A Platform Admin edits a user's name and email; the user is told what changed. */
export function editUserDetails(
  db: Db,
  adminId: number,
  userId: number,
  name: string,
  email: string
): UserDetailsResult {
  const user = db.select().from(users).where(eq(users.id, userId)).get();
  if (!user) return { ok: false, status: 404, error: "User not found." };

  db.update(users).set({ name, email }).where(eq(users.id, userId)).run();

  const nameChanged = user.name !== name;
  const emailChanged = user.email !== email;
  if (!nameChanged && !emailChanged) return { ok: true, notification: null };

  return {
    ok: true,
    notification: notification("user.details-changed", adminId, [user.id], {
      userId: user.id,
      nameChanged,
      emailChanged,
    }),
  };
}
