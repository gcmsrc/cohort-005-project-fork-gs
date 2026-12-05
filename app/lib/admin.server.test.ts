import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { createTestDb, seedBaseData } from "~/test/setup";
import * as schema from "~/db/schema";
import { CourseStatus, UserRole } from "~/db/schema";
import { inMemoryFakeProvider, type FakeProvider } from "~/lib/notifications/fake.server";
import { notify } from "~/lib/notifications/notify.server";
import { changeCourseStatus, changeUserRole, editUserDetails } from "./admin.server";

type TestDb = ReturnType<typeof createTestDb>;

let db: TestDb;
let base: ReturnType<typeof seedBaseData>;
let fake: FakeProvider;
let admin: typeof schema.users.$inferSelect;

beforeEach(() => {
  db = createTestDb();
  base = seedBaseData(db);
  fake = inMemoryFakeProvider();
  admin = db
    .insert(schema.users)
    .values({ name: "Pat Admin", email: "pat@example.com", role: UserRole.Admin })
    .returning()
    .get();
});

function setStatus(status: CourseStatus) {
  db.update(schema.courses).set({ status }).run();
}

describe("course status changed by a Platform Admin", () => {
  it.each([
    [CourseStatus.Draft, CourseStatus.Published, "A Platform Admin published Test Course"],
    [CourseStatus.Archived, CourseStatus.Published, "A Platform Admin published Test Course"],
    [CourseStatus.Published, CourseStatus.Archived, "A Platform Admin archived Test Course"],
    [CourseStatus.Draft, CourseStatus.Archived, "A Platform Admin archived Test Course"],
    [CourseStatus.Published, CourseStatus.Draft, "A Platform Admin unpublished Test Course"],
    [CourseStatus.Archived, CourseStatus.Draft, "A Platform Admin moved Test Course back to draft"],
  ])("notifies the Instructor when it goes from %s to %s", async (from, to, text) => {
    setStatus(from);

    const result = changeCourseStatus(db, admin.id, base.course.id, to);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    if (result.notification) await notify(result.notification, fake);

    const feed = await fake.feed(base.instructor.id);
    expect(feed).toHaveLength(1);
    expect(feed[0]).toMatchObject({
      type: "course.status-changed",
      actor: admin.id,
      subject: `course-${base.course.id}`,
      text,
      url: `/instructor/${base.course.id}`,
    });
  });

  it("saves the new status", () => {
    changeCourseStatus(db, admin.id, base.course.id, CourseStatus.Archived);

    const course = db.select().from(schema.courses).get();
    expect(course?.status).toBe(CourseStatus.Archived);
  });

  it("notifies nobody when the status did not change", () => {
    setStatus(CourseStatus.Published);

    const result = changeCourseStatus(db, admin.id, base.course.id, CourseStatus.Published);

    expect(result).toMatchObject({ ok: true, notification: null });
  });

  it("does not notify a Platform Admin who changes the status of their own course", async () => {
    db.update(schema.courses).set({ instructorId: admin.id }).run();

    const result = changeCourseStatus(db, admin.id, base.course.id, CourseStatus.Archived);
    if (!result.ok) throw new Error(result.error);
    if (result.notification) await notify(result.notification, fake);

    expect(await fake.feed(admin.id)).toEqual([]);
  });

  it("fails for a course that does not exist", () => {
    expect(changeCourseStatus(db, admin.id, 9999, CourseStatus.Archived)).toMatchObject({
      ok: false,
      status: 404,
    });
  });
});

describe("role changed by a Platform Admin", () => {
  it("tells the user their new role, linking to Settings", async () => {
    const result = changeUserRole(db, admin.id, base.user.id, UserRole.Instructor);
    if (!result.ok) throw new Error(result.error);
    if (result.notification) await notify(result.notification, fake);

    const feed = await fake.feed(base.user.id);
    expect(feed).toHaveLength(1);
    expect(feed[0]).toMatchObject({
      type: "user.role-changed",
      actor: admin.id,
      subject: `user-${base.user.id}`,
      text: "Your role was changed to Instructor",
      url: "/settings",
    });
  });

  it("names the Platform Admin role in glossary language", async () => {
    const result = changeUserRole(db, admin.id, base.user.id, UserRole.Admin);
    if (!result.ok) throw new Error(result.error);
    if (result.notification) await notify(result.notification, fake);

    const feed = await fake.feed(base.user.id);
    expect(feed[0].text).toBe("Your role was changed to Platform Admin");
  });

  it("saves the new role", () => {
    changeUserRole(db, admin.id, base.user.id, UserRole.Instructor);

    const user = db.select().from(schema.users).where(eq(schema.users.id, base.user.id)).get();
    expect(user?.role).toBe(UserRole.Instructor);
  });

  it("notifies nobody when the role did not change", () => {
    const result = changeUserRole(db, admin.id, base.user.id, UserRole.Student);

    expect(result).toMatchObject({ ok: true, notification: null });
  });

  it("does not notify a Platform Admin who changes their own role", async () => {
    const result = changeUserRole(db, admin.id, admin.id, UserRole.Instructor);
    if (!result.ok) throw new Error(result.error);
    if (result.notification) await notify(result.notification, fake);

    expect(await fake.feed(admin.id)).toEqual([]);
  });
});

describe("name or email edited by a Platform Admin", () => {
  async function edit(userId: number, name: string, email: string) {
    const result = editUserDetails(db, admin.id, userId, name, email);
    if (!result.ok) throw new Error(result.error);
    if (result.notification) await notify(result.notification, fake);
    return result;
  }

  it.each([
    ["Tess User", "test@example.com", "Your name was changed by a Platform Admin"],
    ["Test User", "tess@example.com", "Your email was changed by a Platform Admin"],
    ["Tess User", "tess@example.com", "Your name and email were changed by a Platform Admin"],
  ])("tells the user what changed when saved as %s <%s>", async (name, email, text) => {
    await edit(base.user.id, name, email);

    const feed = await fake.feed(base.user.id);
    expect(feed).toHaveLength(1);
    expect(feed[0]).toMatchObject({
      type: "user.details-changed",
      actor: admin.id,
      subject: `user-${base.user.id}`,
      text,
      url: "/settings",
    });
  });

  it("saves the new name and email", async () => {
    await edit(base.user.id, "Tess User", "tess@example.com");

    const user = db.select().from(schema.users).where(eq(schema.users.id, base.user.id)).get();
    expect(user).toMatchObject({ name: "Tess User", email: "tess@example.com" });
  });

  it("notifies nobody when neither the name nor the email changed", async () => {
    const result = await edit(base.user.id, "Test User", "test@example.com");

    expect(result.notification).toBeNull();
  });

  it("does not notify a Platform Admin who edits their own details", async () => {
    await edit(admin.id, "Pat Admin-Smith", "pat@example.com");

    expect(await fake.feed(admin.id)).toEqual([]);
  });
});
