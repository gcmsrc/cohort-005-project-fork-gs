import { asc, eq, inArray } from "drizzle-orm";
import type { BetterSQLite3Database } from "drizzle-orm/better-sqlite3";
import * as schema from "~/db/schema";
import { UserRole, users } from "~/db/schema";

// ─── Users ───
// Queries about users that more than one module needs. Every function takes
// the database first, so tests can hand in an in-memory one.

type Db = BetterSQLite3Database<typeof schema>;

/** The id of every Platform Admin. */
export function listPlatformAdminIds(db: Db): number[] {
  return db
    .select({ id: users.id })
    .from(users)
    .where(eq(users.role, UserRole.Admin))
    .orderBy(asc(users.id))
    .all()
    .map((user) => user.id);
}

/** The name and email of each of these users, for the Notification provider. */
export function findNotificationUsers(
  db: Db,
  ids: number[]
): { id: number; name: string; email: string }[] {
  if (ids.length === 0) return [];
  return db
    .select({ id: users.id, name: users.name, email: users.email })
    .from(users)
    .where(inArray(users.id, ids))
    .all();
}
