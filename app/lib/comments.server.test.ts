import { beforeEach, describe, expect, it } from "vitest";
import { createTestDb, seedBaseData } from "~/test/setup";
import * as schema from "~/db/schema";
import { UserRole } from "~/db/schema";
import { answerQuestion, createComment } from "~/lib/comments.server";
import {
  inMemoryFakeProvider,
  type FakeProvider,
} from "~/lib/notifications/fake.server";
import { notify } from "~/lib/notifications/notify.server";

type TestDb = ReturnType<typeof createTestDb>;

let db: TestDb;
let base: ReturnType<typeof seedBaseData>;
let lesson: typeof schema.lessons.$inferSelect;
let fake: FakeProvider;

beforeEach(() => {
  db = createTestDb();
  base = seedBaseData(db);
  fake = inMemoryFakeProvider();
  const module = db
    .insert(schema.modules)
    .values({ courseId: base.course.id, title: "Basics", position: 1 })
    .returning()
    .get();
  lesson = db
    .insert(schema.lessons)
    .values({ moduleId: module.id, title: "Generics", position: 1 })
    .returning()
    .get();
});

function addUser(name: string, role: UserRole) {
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

/** Posts a comment (or a reply) and sends its Notification, like the route. */
async function post(authorId: number, parentId: number | null, body = "Hi") {
  const result = createComment(db, authorId, lesson.id, parentId, body);
  if (!result.ok) throw new Error(result.error);
  if (result.notification) await notify(result.notification, fake);
  return result.comment;
}

function lessonUrl(commentId: number) {
  return `/courses/test-course/lessons/${lesson.id}#comment-${commentId}`;
}

describe("Question asked", () => {
  it("notifies the course's Instructor with the Student and the lesson, linking to the comment", async () => {
    const liam = addUser("Liam Walsh", UserRole.Student);

    const question = await post(liam.id, null, "How do generics work?");

    const feed = await fake.feed(base.instructor.id);
    expect(feed).toHaveLength(1);
    expect(feed[0]).toMatchObject({
      type: "question.asked",
      actor: liam.id,
      subject: `lesson-${lesson.id}`,
      text: "Liam Walsh asked a question on Generics",
      url: lessonUrl(question.id),
    });
  });

  it("does not notify Platform Admins", async () => {
    const pat = addUser("Pat Admin", UserRole.Admin);
    const liam = addUser("Liam Walsh", UserRole.Student);

    await post(liam.id, null);

    expect(await fake.feed(pat.id)).toEqual([]);
  });

  it("notifies nobody when a Platform Admin comments, because staff comments are not Questions", async () => {
    const pat = addUser("Pat Admin", UserRole.Admin);

    const result = createComment(db, pat.id, lesson.id, null, "Welcome!");

    expect(result).toMatchObject({ ok: true, notification: null });
  });

  it("notifies nobody when the course's Instructor comments", async () => {
    const result = createComment(
      db,
      base.instructor.id,
      lesson.id,
      null,
      "Welcome!"
    );

    expect(result).toMatchObject({ ok: true, notification: null });
  });

  it("does treat another course's Instructor as a Student asking a Question", async () => {
    const ada = addUser("Ada Instructor", UserRole.Instructor);

    await post(ada.id, null);

    expect(await fake.feed(base.instructor.id)).toHaveLength(1);
  });
});

describe("Question answered", () => {
  it("notifies the Student who asked when the course's Instructor replies, linking to the reply", async () => {
    const liam = addUser("Liam Walsh", UserRole.Student);
    const question = await post(liam.id, null);

    const reply = await post(base.instructor.id, question.id, "Like this.");

    const feed = await fake.feed(liam.id);
    expect(feed).toHaveLength(1);
    expect(feed[0]).toMatchObject({
      type: "question.answered",
      actor: base.instructor.id,
      subject: `question-${question.id}`,
      text: "Test Instructor answered your question on Generics",
      url: lessonUrl(reply.id),
    });
  });

  it("notifies the Student who asked when a Platform Admin replies", async () => {
    const pat = addUser("Pat Admin", UserRole.Admin);
    const liam = addUser("Liam Walsh", UserRole.Student);
    const question = await post(liam.id, null);

    await post(pat.id, question.id);

    const feed = await fake.feed(liam.id);
    expect(feed).toHaveLength(1);
    expect(feed[0]).toMatchObject({
      type: "question.answered",
      text: "Pat Admin answered your question on Generics",
    });
  });

  it("notifies the Student again for every staff reply", async () => {
    const pat = addUser("Pat Admin", UserRole.Admin);
    const liam = addUser("Liam Walsh", UserRole.Student);
    const question = await post(liam.id, null);

    await post(base.instructor.id, question.id);
    await post(pat.id, question.id);

    expect(await fake.feed(liam.id)).toHaveLength(2);
  });

  it("notifies nobody when staff reply to a staff comment", async () => {
    const pat = addUser("Pat Admin", UserRole.Admin);
    const announcement = await post(pat.id, null);

    const result = createComment(
      db,
      base.instructor.id,
      lesson.id,
      announcement.id,
      "Thanks!"
    );

    expect(result).toMatchObject({ ok: true, notification: null });
  });
});

describe("Question answered from Unanswered Questions", () => {
  it("notifies the Student who asked, linking to the reply", async () => {
    const liam = addUser("Liam Walsh", UserRole.Student);
    const question = await post(liam.id, null);

    const result = answerQuestion(db, base.instructor.id, question.id, "Like this.");
    if (!result.ok) throw new Error(result.error);
    if (result.notification) await notify(result.notification, fake);

    const feed = await fake.feed(liam.id);
    expect(feed).toHaveLength(1);
    expect(feed[0]).toMatchObject({
      type: "question.answered",
      actor: base.instructor.id,
      subject: `question-${question.id}`,
      text: "Test Instructor answered your question on Generics",
      url: lessonUrl(result.comment.id),
    });
  });

  it("fails when the Question does not exist", () => {
    expect(answerQuestion(db, base.instructor.id, 999, "Like this.")).toEqual({
      ok: false,
      error: "Question not found",
    });
  });
});

describe("Reply", () => {
  it("notifies only the parent comment's author when a Student replies, linking to the reply", async () => {
    const liam = addUser("Liam Walsh", UserRole.Student);
    const priya = addUser("Priya Shah", UserRole.Student);
    const noor = addUser("Noor Ali", UserRole.Student);
    const question = await post(liam.id, null);
    await post(noor.id, question.id);

    const reply = await post(priya.id, question.id, "Same here!");

    const feed = await fake.feed(liam.id);
    expect(feed.map((item) => item.type)).toEqual([
      "comment.replied",
      "comment.replied",
    ]);
    expect(feed.find((item) => item.actor === priya.id)).toMatchObject({
      type: "comment.replied",
      subject: `lesson-${lesson.id}`,
      text: "Priya Shah replied to your comment on Generics",
      url: lessonUrl(reply.id),
    });
    // Taking part in a thread does not subscribe you to it.
    expect(await fake.feed(noor.id)).toEqual([]);
    // The Instructor hears about the Question, not the replies.
    expect(
      (await fake.feed(base.instructor.id)).map((item) => item.type)
    ).toEqual(["question.asked"]);
  });

  it("notifies the Instructor when a Student replies to the Instructor's comment", async () => {
    const liam = addUser("Liam Walsh", UserRole.Student);
    const announcement = await post(base.instructor.id, null);

    await post(liam.id, announcement.id);

    const feed = await fake.feed(base.instructor.id);
    expect(feed).toHaveLength(1);
    expect(feed[0]).toMatchObject({
      type: "comment.replied",
      text: "Liam Walsh replied to your comment on Generics",
    });
  });

  it("notifies nobody when you reply to your own comment", async () => {
    const liam = addUser("Liam Walsh", UserRole.Student);
    const sent: unknown[] = [];
    const question = createComment(db, liam.id, lesson.id, null, "Hi");
    if (!question.ok) throw new Error(question.error);

    const reply = createComment(
      db,
      liam.id,
      lesson.id,
      question.comment.id,
      "Oh, got it"
    );
    if (!reply.ok) throw new Error(reply.error);
    if (reply.notification) {
      await notify(reply.notification, {
        async send(notification) {
          sent.push(notification);
        },
      });
    }

    expect(sent).toEqual([]);
  });
});
