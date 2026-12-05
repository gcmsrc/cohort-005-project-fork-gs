import { eq } from "drizzle-orm";
import type { BetterSQLite3Database } from "drizzle-orm/better-sqlite3";
import * as schema from "~/db/schema";
import {
  comments,
  courses,
  lessons,
  modules,
  users,
  UserRole,
} from "~/db/schema";
import { MAX_COMMENT_LENGTH, MIN_COMMENT_LENGTH } from "~/lib/comments";
import { notification, type NotifyInput } from "~/lib/notifications/catalogue";

// ─── Comments ───
// Posting a comment or a reply on a lesson, and working out who to notify.
// Used by the lesson page and the Unanswered Questions page.
//
// Every function takes the database first, so tests can hand in an in-memory
// one. Uses positional parameters (project convention).

type Db = BetterSQLite3Database<typeof schema>;
type Comment = typeof comments.$inferSelect;

export type CommentNotification =
  | NotifyInput<"question.asked">
  | NotifyInput<"question.answered">
  | NotifyInput<"comment.replied">;

export type CreateCommentResult =
  | { ok: true; comment: Comment; notification: CommentNotification | null }
  | { ok: false; error: string };

type LessonCourse = {
  lessonTitle: string;
  courseSlug: string;
  instructorId: number;
};

function getCourseForLesson(db: Db, lessonId: number): LessonCourse | undefined {
  return db
    .select({
      lessonTitle: lessons.title,
      courseSlug: courses.slug,
      instructorId: courses.instructorId,
    })
    .from(lessons)
    .innerJoin(modules, eq(lessons.moduleId, modules.id))
    .innerJoin(courses, eq(modules.courseId, courses.id))
    .where(eq(lessons.id, lessonId))
    .get();
}

/**
 * Posts a top-level comment (`parentId` null) or a reply on a lesson. Replies
 * are one level deep. Returns the new comment and the Notification it causes,
 * if any, for the route to send.
 */
export function createComment(
  db: Db,
  authorId: number,
  lessonId: number,
  parentId: number | null,
  body: string
): CreateCommentResult {
  const trimmed = body.trim();
  if (trimmed.length < MIN_COMMENT_LENGTH) {
    return { ok: false, error: "Comment cannot be empty" };
  }
  if (trimmed.length > MAX_COMMENT_LENGTH) {
    return {
      ok: false,
      error: `Comment must be ${MAX_COMMENT_LENGTH} characters or fewer`,
    };
  }

  const course = getCourseForLesson(db, lessonId);
  if (!course) {
    return { ok: false, error: "Lesson not found" };
  }

  let parent: ParentComment | null = null;
  if (parentId !== null) {
    parent =
      db
        .select({
          id: comments.id,
          lessonId: comments.lessonId,
          parentId: comments.parentId,
          author: { id: users.id, role: users.role },
        })
        .from(comments)
        .innerJoin(users, eq(comments.userId, users.id))
        .where(eq(comments.id, parentId))
        .get() ?? null;
    if (!parent) {
      return { ok: false, error: "Parent comment not found" };
    }
    if (parent.lessonId !== lessonId) {
      return {
        ok: false,
        error: "Parent comment belongs to a different lesson",
      };
    }
    if (parent.parentId !== null) {
      return { ok: false, error: "Replies can only be one level deep" };
    }
  }

  const author = db.select().from(users).where(eq(users.id, authorId)).get();
  if (!author) {
    return { ok: false, error: "User not found" };
  }

  const comment = db
    .insert(comments)
    .values({ userId: authorId, lessonId, parentId, body: trimmed })
    .returning()
    .get();

  return {
    ok: true,
    comment,
    notification: commentNotification(course, author, parent, comment),
  };
}

/**
 * Answers a Question from the Unanswered Questions page: a reply to it, on the
 * Question's own lesson. The route checks the author may answer for the
 * course before calling this.
 */
export function answerQuestion(
  db: Db,
  authorId: number,
  questionId: number,
  body: string
): CreateCommentResult {
  const question = db
    .select({ lessonId: comments.lessonId })
    .from(comments)
    .where(eq(comments.id, questionId))
    .get();
  if (!question) {
    return { ok: false, error: "Question not found" };
  }
  return createComment(db, authorId, question.lessonId, questionId, body);
}

type ParentComment = {
  id: number;
  lessonId: number;
  parentId: number | null;
  author: Person;
};

type Person = { id: number; role: UserRole };

/**
 * Who a new comment notifies. Staff are Platform Admins and the course's own
 * Instructor; a top-level comment by anyone else is a Question (the same rule
 * as the Unanswered Questions queue).
 */
function commentNotification(
  course: LessonCourse,
  author: Person & { name: string },
  parent: ParentComment | null,
  comment: Comment
): CommentNotification | null {
  const isStaff = (person: Person) =>
    person.role === UserRole.Admin || person.id === course.instructorId;
  const lesson = {
    lessonId: comment.lessonId,
    lessonTitle: course.lessonTitle,
    courseSlug: course.courseSlug,
  };

  if (parent === null) {
    if (isStaff(author)) return null;
    return notification("question.asked", author.id, [course.instructorId], {
      ...lesson,
      commentId: comment.id,
      studentName: author.name,
    });
  }

  if (isStaff(author)) {
    // A staff reply to a staff comment answers no Question.
    if (isStaff(parent.author)) return null;
    return notification("question.answered", author.id, [parent.author.id], {
      ...lesson,
      questionId: parent.id,
      replyId: comment.id,
      instructorName: author.name,
    });
  }

  // Only the parent's author hears about a reply, not everyone in the thread.
  // Replying to yourself notifies nobody: `notify` drops the actor.
  return notification("comment.replied", author.id, [parent.author.id], {
    ...lesson,
    replyId: comment.id,
    studentName: author.name,
  });
}
