// ─── The Notification catalogue ───
// One entry per Notification type. The catalogue owns everything Cadence says
// in a Notification: the wording, what it groups under (its subject) and the
// record it opens. Providers only ever see the finished text and url, so a
// provider switch moves no copy (ADR 0014).
//
// This file is shared with the client (the feed reads it), so it must stay
// free of server-only imports.
//
// To add a Notification type: add its payload to `NotificationPayloads`, add
// its entry to `catalogue`, and add its Knock workflow folder under
// `knock/workflows/` (a test fails until you do).

export type NotificationPayloads = {
  "refund-request.raised": {
    refundRequestId: number;
    courseId: number;
    courseTitle: string;
    buyerName: string;
    reason: string;
  };
  "refund-request.approved": {
    refundRequestId: number;
    courseTitle: string;
    /** The amount paid, formatted as the refund email formats it. */
    amount: string;
  };
  "refund-request.declined": {
    refundRequestId: number;
    courseTitle: string;
    note: string;
  };
  "course.status-changed": {
    courseId: number;
    courseTitle: string;
    from: CourseStatusName;
    to: CourseStatusName;
  };
  "user.role-changed": {
    userId: number;
    role: UserRoleName;
  };
  "user.details-changed": {
    userId: number;
    nameChanged: boolean;
    emailChanged: boolean;
  };
  "purchase.made": {
    courseId: number;
    courseTitle: string;
    buyerId: number;
    buyerName: string;
  };
  "team-licence.bought": {
    purchaseId: number;
    courseId: number;
    courseTitle: string;
    buyerName: string;
    seatCount: number;
  };
  "seat.claimed": {
    seatId: number;
    courseId: number;
    courseTitle: string;
    studentName: string;
  };
  "question.asked": {
    commentId: number;
    lessonId: number;
    lessonTitle: string;
    courseSlug: string;
    studentName: string;
  };
  "question.answered": {
    questionId: number;
    replyId: number;
    lessonId: number;
    lessonTitle: string;
    courseSlug: string;
    instructorName: string;
  };
  "comment.replied": {
    replyId: number;
    lessonId: number;
    lessonTitle: string;
    courseSlug: string;
    studentName: string;
  };
};

/** A user's role, spelled out so this client-safe file needs no schema import. */
export type UserRoleName = "student" | "instructor" | "admin";

/** A role in glossary language. */
export const roleLabels: Record<UserRoleName, string> = {
  student: "Student",
  instructor: "Instructor",
  admin: "Platform Admin",
};

/** A course's status, spelled out so this client-safe file needs no schema import. */
export type CourseStatusName = "draft" | "published" | "archived";

function courseStatusChange(
  from: CourseStatusName,
  to: CourseStatusName,
  courseTitle: string
): string {
  if (to === "published") return `published ${courseTitle}`;
  if (to === "archived") return `archived ${courseTitle}`;
  if (from === "archived") return `moved ${courseTitle} back to draft`;
  return `unpublished ${courseTitle}`;
}

export type NotificationType = keyof NotificationPayloads;

/** Every Notification is in-app only for now; email and push are out of scope. */
export type NotificationChannel = "in_app";

export type CatalogueEntry<T extends NotificationType> = {
  channel: NotificationChannel;
  /** The single-item text shown in the feed. */
  text: (data: NotificationPayloads[T]) => string;
  /** The key the feed groups similar Notifications under, per day. */
  subject: (data: NotificationPayloads[T]) => string;
  /** The deep link to the exact record the Notification is about. */
  url: (data: NotificationPayloads[T]) => string;
};

export const catalogue: { [T in NotificationType]: CatalogueEntry<T> } = {
  "refund-request.raised": {
    channel: "in_app",
    text: (data) =>
      `${data.buyerName} asked for a refund on ${data.courseTitle}: "${data.reason}"`,
    subject: (data) => `course-${data.courseId}`,
    url: (data) => `/admin/refunds?request=${data.refundRequestId}`,
  },
  "refund-request.approved": {
    channel: "in_app",
    text: (data) =>
      `Your refund for ${data.courseTitle} was approved. ${data.amount} is on its way back to you.`,
    subject: (data) => `refund-request-${data.refundRequestId}`,
    url: (data) => `/settings#refund-${data.refundRequestId}`,
  },
  "refund-request.declined": {
    channel: "in_app",
    text: (data) =>
      `Your refund request for ${data.courseTitle} was declined: "${data.note}"`,
    subject: (data) => `refund-request-${data.refundRequestId}`,
    url: (data) => `/settings#refund-${data.refundRequestId}`,
  },
  "course.status-changed": {
    channel: "in_app",
    text: (data) =>
      `A Platform Admin ${courseStatusChange(data.from, data.to, data.courseTitle)}`,
    subject: (data) => `course-${data.courseId}`,
    url: (data) => `/instructor/${data.courseId}`,
  },
  "user.role-changed": {
    channel: "in_app",
    text: (data) => `Your role was changed to ${roleLabels[data.role]}`,
    subject: (data) => `user-${data.userId}`,
    url: () => "/settings",
  },
  "user.details-changed": {
    channel: "in_app",
    text: (data) =>
      data.nameChanged && data.emailChanged
        ? "Your name and email were changed by a Platform Admin"
        : `Your ${data.nameChanged ? "name" : "email"} was changed by a Platform Admin`,
    subject: (data) => `user-${data.userId}`,
    url: () => "/settings",
  },
  "purchase.made": {
    channel: "in_app",
    text: (data) => `${data.buyerName} bought ${data.courseTitle}`,
    subject: (data) => `course-${data.courseId}`,
    url: (data) =>
      `/instructor/${data.courseId}/students?student=${data.buyerId}`,
  },
  "team-licence.bought": {
    channel: "in_app",
    text: (data) =>
      `${data.buyerName} bought ${data.seatCount} ${data.seatCount === 1 ? "Seat" : "Seats"} on ${data.courseTitle}`,
    // No page shows a single Team Licence, so this opens the course's Students
    // page with nothing focused: the accepted exception to "opens its exact
    // record".
    subject: (data) => `purchase-${data.purchaseId}`,
    url: (data) => `/instructor/${data.courseId}/students`,
  },
  "seat.claimed": {
    channel: "in_app",
    text: (data) =>
      `${data.studentName} claimed a Seat on ${data.courseTitle}`,
    subject: (data) => `course-${data.courseId}`,
    url: (data) => `/team?seat=${data.seatId}`,
  },
  "question.asked": {
    channel: "in_app",
    text: (data) =>
      `${data.studentName} asked a question on ${data.lessonTitle}`,
    subject: (data) => `lesson-${data.lessonId}`,
    url: (data) =>
      lessonCommentUrl(data.courseSlug, data.lessonId, data.commentId),
  },
  "question.answered": {
    channel: "in_app",
    text: (data) =>
      `${data.instructorName} answered your question on ${data.lessonTitle}`,
    subject: (data) => `question-${data.questionId}`,
    url: (data) =>
      lessonCommentUrl(data.courseSlug, data.lessonId, data.replyId),
  },
  "comment.replied": {
    channel: "in_app",
    text: (data) =>
      `${data.studentName} replied to your comment on ${data.lessonTitle}`,
    subject: (data) => `lesson-${data.lessonId}`,
    url: (data) =>
      lessonCommentUrl(data.courseSlug, data.lessonId, data.replyId),
  },
};

/** The lesson page, scrolled to one comment or reply. */
function lessonCommentUrl(
  courseSlug: string,
  lessonId: number,
  commentId: number
): string {
  return `/courses/${courseSlug}/lessons/${lessonId}#comment-${commentId}`;
}

export const notificationTypes = Object.keys(catalogue) as NotificationType[];

/**
 * What application code hands to `notify`: Cadence names only — a type from
 * the catalogue, Cadence user ids, a subject, the typed payload and the url.
 */
export type NotifyInput<T extends NotificationType = NotificationType> = {
  type: T;
  actor: number;
  recipients: number[];
  subject: string;
  data: NotificationPayloads[T];
  url: string;
};

/** Builds a `notify` call, taking the subject and url from the catalogue. */
export function notification<T extends NotificationType>(
  type: T,
  actor: number,
  recipients: number[],
  data: NotificationPayloads[T]
): NotifyInput<T> {
  const entry: CatalogueEntry<T> = catalogue[type];
  return {
    type,
    actor,
    recipients,
    subject: entry.subject(data),
    data,
    url: entry.url(data),
  };
}

/** The single-item text for a Notification, built from its payload. */
export function notificationText<T extends NotificationType>(
  type: T,
  data: NotificationPayloads[T]
): string {
  const entry: CatalogueEntry<T> = catalogue[type];
  return entry.text(data);
}
