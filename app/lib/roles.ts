// ─── Roles ───
// A user's role and how to say it. Client-safe: no schema import, so the
// Notification catalogue and pages can both use it.

/** A user's role, spelled out so this client-safe file needs no schema import. */
export type UserRoleName = "student" | "instructor" | "admin";

/** A role in glossary language. */
export const roleLabels: Record<UserRoleName, string> = {
  student: "Student",
  instructor: "Instructor",
  admin: "Platform Admin",
};
