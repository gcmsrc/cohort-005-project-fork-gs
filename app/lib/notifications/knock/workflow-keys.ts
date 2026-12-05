import type { NotificationType } from "../catalogue";

// ─── Knock workflow keys ───
// Knock-side config, owned by the Knock adapter: each Notification type
// triggers the Knock workflow of the same name, with dots turned into dashes.
// The Record makes a catalogue type without a workflow key fail typecheck,
// and `catalogue.test.ts` fails if its workflow folder is missing.

export const workflowKeys: Record<NotificationType, string> = {
  "refund-request.raised": "refund-request-raised",
  "refund-request.approved": "refund-request-approved",
  "refund-request.declined": "refund-request-declined",
  "course.status-changed": "course-status-changed",
  "user.role-changed": "user-role-changed",
  "user.details-changed": "user-details-changed",
  "purchase.made": "purchase-made",
  "team-licence.bought": "team-licence-bought",
  "seat.claimed": "seat-claimed",
  "question.asked": "question-asked",
  "question.answered": "question-answered",
  "comment.replied": "comment-replied",
};

/**
 * Knock's pulled workflow files, one folder per workflow key (relative to the
 * repo root, like Knock's `knockDir`). Every workflow is the same single
 * in-app feed step rendering `{{ data.text }}` and linking to `{{ data.url }}`
 * — the wording lives in the catalogue, not here (ADR 0014).
 */
export const KNOCK_WORKFLOWS_DIRECTORY = "app/lib/notifications/knock/workflows";
