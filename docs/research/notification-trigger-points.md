# Where each Notification fires, who gets it, and where it links

Research for [#12](https://github.com/gcmsrc/cohort-005-project-fork-gs/issues/12), part of the map [#1 Wayfinder: In-app notifications in Cadence](https://github.com/gcmsrc/cohort-005-project-fork-gs/issues/1).

**Question:** For each of the 12 Notifications in [#6](https://github.com/gcmsrc/cohort-005-project-fork-gs/issues/6), what in today's code fires it, who receives it, what its `subject` and copy are built from, and which URL it opens?

**Scope:** In-app feed only. Email and web push are out of scope.

**Sources:** The code at `main` commit `503049d`. Line numbers refer to that commit. Also used: the catalogue in #6, the [event catalogue findings](https://github.com/gcmsrc/cohort-005-project-fork-gs/blob/research/notification-events-v2/docs/research/notification-events.md) (#2), the deep-link targets in the #10 resolution, and the provider seam in ADR 0014 (`notify({ type, actor, recipients, subject, data, url })`). ADR 0014 was still uncommitted in the main working tree when this was written. `app/lib/notifications/` doesn't exist yet. Terms in **bold** are glossary terms.

## Summary

- **Every one of the 12 Notifications has a trigger point in today's code.** None is missing. That includes Notification 12, where a Platform Admin edits a user's name or email (`admin.users.tsx:119-124`, with a form at `:219`).
- **No target page can land on a single record today.** No page reads a `#…` hash or a record query parameter, and no list row has a DOM `id`. Every Notification except 10, 11 and 12 needs the target page to change.
- **React Router already scrolls to a hash.** `<ScrollRestoration />` is mounted at `app/root.tsx:51`, and it scrolls to the element whose `id` matches `location.hash`. So `#comment-<id>` only needs an `id` on the element. A highlight would be extra work. A `?request=` or `?seat=` parameter needs a loader or component that reads it.
- **Three targets don't fit the code yet:**
  - **Refund decisions (2, 3).** #6 links to "their Purchases" and #10 links to "the course, focused on that refund". Neither exists. No Purchases page exists, and the course page (`courses.$slug.tsx:784-789`) shows only the offer to raise a Refund Request, not a decision. The buyer sees their decided Refund Requests on `/settings` (`settings.tsx:191-235`, from `listRefundRequestsForBuyer`, `refunds.server.ts:509-525`). That list covers both Individual Purchases and Team Licences. **Proposed target: `/settings#refund-<refundRequestId>`.**
  - **Team Licence bought (9).** The Students page is a roster of Students, keyed by user (`instructor.$courseId.students.tsx:440`). A Team Admin isn't enrolled when they buy (`courses.$slug.purchase.tsx:375`), and a Seat shows up only once someone claims it. So the page has no row for a Team Licence to focus on. The options are to link to the unfocused Students page, or to add a Purchases section to it.
  - **Individual Purchase made (8).** The roster has a row per Student, not per Purchase. The focus has to be `?student=<buyerId>`, not a Purchase id.
- **Refund Request raised (1) needs a status-aware `?request=`.** `/admin/refunds` lists one status at a time (`admin.refunds.tsx:86`, Open by default). If another Platform Admin has already decided the request, `?request=<id>` on the Open list finds nothing. The loader has to look up the request's status and pick that filter.
- **Several server functions don't return what `notify` needs.** These are listed under each row and in [Plumbing](#plumbing-the-trigger-points-need) below. For example, `approveRefundRequest` and `declineRefundRequest` return only the email, not the buyer's id, and `redeemCoupon` doesn't return the Seat.
- **No query lists every Platform Admin.** One has to be written: `select id from users where role = 'admin'`.

## How to read the table

- **Trigger:** where to call `notify(...)`. This is always after the write succeeds, and always in the route action, because that's where `sendEmail` is called today (`courses.$slug.refund.ts:75`, `admin.refunds.tsx:130`).
- **Actor:** the current user, from `getCurrentUserId(request)`. ADR 0014 says the `notify` wrapper drops the actor from `recipients`. So "actor is excluded" below means the wrapper takes care of it, not the call site.
- **Subject:** the key that similar Notifications are batched under, per day (ADR 0014, #10). The batch's link in #10 tells you the subject. Where #10 doesn't batch a Notification, the subject is the record itself.
- **Anchor needed:** what the target page must support, and in which file.

## The 12 Notifications

### 1. Refund Request raised → every Platform Admin

| | |
| --- | --- |
| **Trigger** | `app/routes/courses.$slug.refund.ts:63-75`, after `raiseRefundRequest` returns `ok` (`:71`). The insert is at `app/lib/refunds.server.ts:379-388`. Call `notify` next to `sendEmail` at `:75`. |
| **Recipients** | Every Platform Admin: `db.select({ id: users.id }).from(users).where(eq(users.role, UserRole.Admin))`. This query doesn't exist yet. Role is `users.role` (`app/db/schema.ts:14`). The actor is the buyer (`currentUserId`, `:33`), who might also be a Platform Admin. |
| **Subject** | The course (`course.id`, `:40`). #10 batches these as "N refunds on {Course}", and the batch opens the pending Refund Requests for that course. |
| **Data** | `{Buyer}`: the buyer's name. `raiseRefundRequest` loads the buyer at `refunds.server.ts:368` but doesn't return them, so the route has to look them up or `RaiseResult` (`:353-355`) has to grow a `buyerName`. `{Course}`: `course.title` (`:40`). `{reason}`: `parsed.data.reason` (`:67`). The id is `result.refundRequestId` (`refunds.server.ts:392`). |
| **URL** | `/admin/refunds?request=<refundRequestId>` |
| **Lands on the record today?** | **No.** The loader reads only `?status` (`admin.refunds.tsx:86`), and the cards have no `id` (`:198-200`, `:291`). |
| **Anchor needed** | `admin.refunds.tsx` must read `?request=<id>`, look up that request's status, show that status's list (because it may already be decided), and scroll to and highlight the card. The batch link needs a course filter as well, for example `?course=<slug>`, which the page doesn't have yet. |

### 2. Refund Request approved → the buyer

| | |
| --- | --- |
| **Trigger** | `app/routes/admin.refunds.tsx:109-117` → `approveRefundRequest` (`refunds.server.ts:614-685`, status update at `:669-678`). Call `notify` next to `sendEmail` at `admin.refunds.tsx:130`, on the `intent === "approve"` branch. |
| **Recipients** | The buyer: `purchase.userId` of the request's Purchase. That's a Student for an Individual Purchase, or a Team Admin for a Team Licence. **It isn't on hand:** `DecisionResult` is `{ ok: true; email }` (`refunds.server.ts:571`), and the email carries only the address (`:771`). `DecisionResult` has to return `buyerId` (and the fields below). The actor is the Platform Admin (`platformAdmin.id`, `admin.refunds.tsx:95`). |
| **Subject** | The Refund Request (`refundRequestId`, `admin.refunds.tsx:107`). #10 doesn't batch this Notification. |
| **Data** | `{Course}`: `course.title`, loaded inside `buildDecisionEmail` (`refunds.server.ts:747-753`). `{Amount}`: `purchase.amountPaid`, formatted with `formatPrice` (`:760`). Both need to be returned from `approveRefundRequest`. |
| **URL** | Proposed: `/settings#refund-<refundRequestId>`. #6 says "their Purchases" and #10 says "the course, focused on that refund", but neither page shows a decision (see [Summary](#summary)). `/settings` lists the buyer's Refund Requests, with status and note, for both kinds of Purchase (`settings.tsx:191-235`). A Team Admin also sees the result on `/team` (`team.tsx:381-408`). |
| **Lands on the record today?** | **No.** The rows on `/settings` have only `key={refundRequest.id}` (`settings.tsx:205`), not an `id`. |
| **Anchor needed** | `id="refund-<id>"` on the row at `settings.tsx:205`. `ScrollRestoration` then scrolls to it. |

### 3. Refund Request declined → the buyer

| | |
| --- | --- |
| **Trigger** | `app/routes/admin.refunds.tsx:118-124` → `declineRefundRequest` (`refunds.server.ts:692-733`, update at `:713-721`). Call `notify` at `admin.refunds.tsx:130` on the `decline` branch. |
| **Recipients** | The buyer (`purchase.userId`). This has the same gap as Notification 2: `DecisionResult` must return `buyerId`. The actor is the Platform Admin. |
| **Subject** | The Refund Request (`refundRequestId`). |
| **Data** | `{Course}`: as in Notification 2. `{note}`: `note` from the form (`admin.refunds.tsx:107`). It's required on decline (`:43-47`, `refunds.server.ts:699-707`), and the trimmed note is stored at `:716`. |
| **URL** | `/settings#refund-<refundRequestId>`, as in Notification 2. The decline note is already shown there (`settings.tsx:227-231`). |
| **Lands on the record today?** | **No.** |
| **Anchor needed** | Same as Notification 2. |

### 4. Question asked → the course's Instructor

| | |
| --- | --- |
| **Trigger** | `app/routes/courses.$slug.lessons.$lessonId.tsx:898-909`, the `create-comment` intent, when `parsed.data.parentId` is absent. `createComment` (`:404-435`) returns the inserted row (`:430-434`), but `:903` throws it away. Keep it to get the comment id. |
| **Recipients** | `course.instructorId`. The `course` row is loaded at `:875`, and `courses.instructorId` is defined at `schema.ts:73`. Platform Admins aren't notified (#6). The actor is excluded, so an Instructor asking on their own course gets nothing. **Also skip it when the author is a Platform Admin.** The Unanswered Questions queue doesn't count a top-level comment as a Question if it was written by a Platform Admin or by the course's Instructor (`instructor.questions.tsx:66-68`). |
| **Subject** | The lesson (`lessonId`, `:873`). #10 batches by lesson, and the batch opens "Instructor Questions for that lesson". |
| **Data** | `{Student}`: the actor's name. That needs a lookup, `getUserById(currentUserId)` (`:172-174`). `{Lesson}`: `getLessonById(lessonId).title` (`:164-166`). This isn't loaded in the action today. |
| **URL** | `/courses/<course.slug>/lessons/<lessonId>#comment-<commentId>` |
| **Lands on the record today?** | **No.** `CommentItem` is rendered with only `key={comment.id}` (`app/components/comment-thread.tsx:375`, and `:329` for replies). No element has an `id`. |
| **Anchor needed** | `id="comment-<id>"` on each `CommentItem` root in `app/components/comment-thread.tsx`, for questions and replies. `ScrollRestoration` handles the scroll. For the batch, `/instructor/questions` has no lesson filter (its loader takes no parameters, `instructor.questions.tsx:172-186`). It would need `?lesson=<id>`. |

### 5. Question answered → the Student who asked

| | |
| --- | --- |
| **Trigger** | There are **two** trigger points, and both must call `notify`. **(a)** `app/routes/instructor.questions.tsx:211-216`: `createComment(access.userId!, question.lessonId, question.id, body)`. This route has its own copy of `createComment` (`:118-157`), which also returns the row. **(b)** `courses.$slug.lessons.$lessonId.tsx:903-908` when `parentId` is set and `access.isStaff` is true (`:895`). `isStaff` means a Platform Admin or the course's own Instructor (`app/lib/access.server.ts:97-99`). |
| **Recipients** | The author of the parent comment. In (a) that's `question.userId` (`instructor.questions.tsx:196`). In (b) it's `getCommentById(parentId).userId`. `createComment` reads the parent at `:418` but doesn't return it, so the action has to read it again. The actor is excluded. It's a "Question answered" only when the parent is a Question, meaning its author isn't a Platform Admin and isn't the course's Instructor (`instructor.questions.tsx:66-68`). A staff reply to a staff comment notifies nobody under this catalogue. |
| **Subject** | The question (`parentId`). #10 doesn't batch this Notification. Every staff reply notifies, every time (#6). |
| **Data** | `{Instructor}`: the actor's name (the author of the staff reply, who may be a Platform Admin). This needs a lookup. `getAccess` loads the user at `access.server.ts:93`, but `Access` doesn't expose the name. `{Lesson}`: in (b) from `getLessonById(lessonId)`. In (a) it needs a lookup of `question.lessonId`, because `getCourseForLesson` (`instructor.questions.tsx:103-116`) doesn't select the lesson title. |
| **URL** | `/courses/<courseSlug>/lessons/<lessonId>#comment-<replyId>`. In (a), `course.courseSlug` is on hand (`:201`). |
| **Lands on the record today?** | **No.** |
| **Anchor needed** | `id="comment-<id>"` in `comment-thread.tsx`, as in Notification 4. |

### 6. Reply → that comment's author

| | |
| --- | --- |
| **Trigger** | `courses.$slug.lessons.$lessonId.tsx:903-908` when `parentId` is set and `access.isStaff` is **false** (a Student replying). Replies are one level deep (`schema.ts:339-340`, enforced at `:425-427`). |
| **Recipients** | The parent comment's author only: `getCommentById(parentId).userId` (`:326-328`). Other people in the thread aren't notified (#6). The actor is excluded, so replying to your own comment notifies nobody. |
| **Subject** | The lesson (`lessonId`). #10 batches replies per lesson, and the batch opens "the lesson's comments". |
| **Data** | `{Student}`: the actor's name (lookup). `{Lesson}`: `getLessonById(lessonId).title`. |
| **URL** | `/courses/<slug>/lessons/<lessonId>#comment-<replyId>`. The batch opens `/courses/<slug>/lessons/<lessonId>#comments` or the same page without a hash. |
| **Lands on the record today?** | **No.** |
| **Anchor needed** | `id="comment-<id>"` in `comment-thread.tsx`. For the batch, the thread's `Card` (`comment-thread.tsx:57`) would need an `id="comments"`. |

### 7. Seat claimed → the Team Admin

| | |
| --- | --- |
| **Trigger** | `app/routes/redeem.$code.tsx:201-205` in the action, after `redeemCoupon` returns `ok`. The writes are at `:98-104` (`coupons.redeemedAt`) and `:106-110` (the Enrollment). `RedeemResult` (`:43-45`) returns only the `enrollment`, so it has to also return the `coupon` and its `purchase`, which are loaded at `:52` and `:84-88`. |
| **Recipients** | The Team Admin. The simplest source is `purchase.userId`, the buyer of the Team Licence. The purchase is already loaded at `:84-88`, and the buyer is made the team's Admin when they buy (`courses.$slug.purchase.tsx:210-219`). Another source is `team_members` where `teamId = coupon.teamId` and `role = 'admin'` (`schema.ts:266-278`). The actor is the claiming Student, so a Team Admin who claims their own Seat gets nothing. |
| **Subject** | The course for that team (`coupon.courseId`). #10 batches "Team for that course". |
| **Data** | `{Student}`: the actor's name (lookup). `{Course}`: `course.title` from `getCourseById` (`:207`). The Seat id is `coupon.id`. |
| **URL** | `/team?seat=<couponId>` (from #10). |
| **Lands on the record today?** | **No.** `/team` reads no query parameters. The course filter is client state (`team.tsx:280-293`), and Seat rows have only `key={coupon.id}` (`:312`). |
| **Anchor needed** | `team.tsx` must read `?seat=<id>`, set the course filter to that Seat's course, and scroll to and highlight the row at `:312`. The batch needs `?course=<courseId>` to start the existing filter. A `#seat-<id>` hash alone isn't enough, because the filter could hide the row. |

### 8. Individual Purchase made → the course's Instructor

| | |
| --- | --- |
| **Trigger** | `app/routes/courses.$slug.purchase.tsx:366-373`, the `confirm-purchase` intent, after `createPurchase` (`:370`) and `enrollUser` (`:371`), before the redirect at `:372`. `createPurchase` returns the row (`:186-190`), but `:370` throws it away. |
| **Recipients** | `course.instructorId`. The full course row is loaded at `:343`. The actor is excluded, so an Instructor buying their own course gets nothing. |
| **Subject** | The course (`course.id`). #10 batches per course, and the batch opens "the course's Students page". |
| **Data** | `{Student}`: the buyer's name (lookup of `currentUserId`, `:349`). `{Course}`: `course.title`. |
| **URL** | `/instructor/<courseId>/students?student=<buyerId>` |
| **Lands on the record today?** | **No.** The roster rows have only `key={student.userId}` (`instructor.$courseId.students.tsx:440`), and the page reads no parameter. |
| **Anchor needed** | `instructor.$courseId.students.tsx` must support `?student=<userId>` (or `id="student-<userId>"` on the `<tr>` at `:439-442` with a `#student-<id>` hash). The roster is per Student, not per Purchase, so #10's "focused on that Purchase" becomes "focused on that Student". |

### 9. Team Licence bought → the course's Instructor

| | |
| --- | --- |
| **Trigger** | `courses.$slug.purchase.tsx:375-379`, after `createTeamPurchase` (`:378`). That returns `{ purchase, team, coupons }` (`:245-256`), which `:378` throws away. |
| **Recipients** | `course.instructorId` (`:343`). The actor is excluded. |
| **Subject** | The Purchase (`purchase.id`). #10 doesn't batch this Notification. |
| **Data** | `{Team Admin}`: the buyer's name (lookup of `currentUserId`). `{n}`: `quantity` (`:376`). `{Course}`: `course.title`. |
| **URL** | `/instructor/<courseId>/students` (unfocused), until the page shows Purchases. |
| **Lands on the record today?** | **No, and there's nothing to land on.** The Team Admin isn't enrolled (comment at `:375`), and Seats join the roster only when they're claimed. The Students page builds its rows from Enrollments and Lapsed buyers (`instructor.$courseId.students.tsx:33-80`), and no row stands for a Team Licence. |
| **Anchor needed** | This needs a decision. Either link to the unfocused Students page, or add a Purchases or Team Licences section to `instructor.$courseId.students.tsx` with `?purchase=<id>` support. |

### 10. A Platform Admin changes a course's status → the course's Instructor

| | |
| --- | --- |
| **Trigger** | `app/routes/admin.courses.tsx:141-144`, the `update-status` intent, after `updateCourseStatus` (`:76-83`). The form posts from `:201`. This isn't the Instructor's own status change, which is at `instructor.$courseId.tsx:695-698` and out of scope. |
| **Recipients** | `courses.instructorId` of `parsed.data.courseId`. `updateCourseStatus` returns the updated row (`.returning()`, `:81`), so the id is on hand after the write. The actor is excluded, which covers a Platform Admin who is also the course's Instructor. |
| **Subject** | The course (`courseId`). #10 doesn't batch this Notification. |
| **Data** | `{Course}`: `course.title`. The `{published/archived/unpublished}` verb needs the **old** status, but the route doesn't read it before the update. The route must load the course first. Note that `admin.courses.tsx` has no `getCourseById`. Map the change to a verb: anything to Published is "published", anything to Archived is "archived", and Published to Draft is "unpublished". Archived to Draft has no verb in #6's copy. If the status didn't change, don't notify. |
| **URL** | `/instructor/<courseId>`, the same link the admin list uses (`admin.courses.tsx:216`). |
| **Lands on the record today?** | **Yes.** It's the course's own page, and it shows the status selector (`instructor.$courseId.tsx:1913`). |
| **Anchor needed** | None. |

### 11. A Platform Admin changes your role → that user

| | |
| --- | --- |
| **Trigger** | `app/routes/admin.users.tsx:126-130`, the `update-role` intent → `updateUserRole` (`:60-67`). The form posts from `:245`. |
| **Recipients** | `parsed.data.userId` (`:127`). It's on hand. The actor is excluded, so a Platform Admin changing their own role gets nothing. |
| **Subject** | The user (`userId`). |
| **Data** | `{Role}`: `parsed.data.role`. To skip a no-op change, read the old role first with `getUserById` (`:42-44`). |
| **URL** | `/settings` |
| **Lands on the record today?** | **Yes**, since it's the user's own page. **But `/settings` doesn't show the role.** The loader returns `role` (`settings.tsx:60`), and it's only used to decide whether to show the bio field (`:166`). The user can't see what changed. |
| **Anchor needed** | No anchor, but `settings.tsx` should show the role. |

### 12. A Platform Admin edits your name or email → that user

| | |
| --- | --- |
| **Trigger** | `app/routes/admin.users.tsx:119-124`, the `update-user` intent → `updateUser` (`:46-58`). The form posts from `:219`. **This trigger point exists.** #12 had wondered whether it might not. |
| **Recipients** | `parsed.data.userId` (`:120`). The actor is excluded. |
| **Subject** | The user (`userId`). |
| **Data** | `{name/email}`: compare the old row, which is already loaded at `:121` (`getUserById(userId)`, read today only to keep `bio`), with `name` and `email` from the form. The result is "name", "email" or both. If neither changed, don't notify. Sending email to the old and new addresses is out of scope here. |
| **URL** | `/settings` |
| **Lands on the record today?** | **Yes.** `/settings` shows the name and email fields (`settings.tsx:146`, `:156`). |
| **Anchor needed** | None. |

## Plumbing the trigger points need

These changes are needed before the `notify` calls can be written. None of them changes behaviour.

| Where | Change |
| --- | --- |
| New, for example in `app/lib/notifications/` | A query for every Platform Admin's id (`users.role = 'admin'`). |
| `refunds.server.ts:353-355` (`RaiseResult`) | Return the buyer's name, or have the route look it up. |
| `refunds.server.ts:571` (`DecisionResult`) | Return `buyerId`, `courseTitle`, `amountPaid` and the stored note alongside `email`. |
| `courses.$slug.lessons.$lessonId.tsx:903` | Keep the row `createComment` returns. Read the parent comment and the lesson title. |
| `instructor.questions.tsx:211` | Keep the returned row. Look up the lesson title and the actor's name. |
| `redeem.$code.tsx:43-45` (`RedeemResult`) | Return the `coupon` and its `purchase`. |
| `courses.$slug.purchase.tsx:370`, `:378` | Keep the returned `purchase` (and `coupons`). |
| `admin.courses.tsx:141-143` | Read the course's old status before updating it. |
| `admin.users.tsx:126-129` | Read the old role before updating it. |

## Pages that need to support a deep link

| Page | Needs | For |
| --- | --- | --- |
| `app/components/comment-thread.tsx` (lesson page) | `id="comment-<id>"` on every `CommentItem` (`:329`, `:375`), and optionally `id="comments"` on the thread `Card` (`:57`) | 4, 5, 6 |
| `app/routes/admin.refunds.tsx` | `?request=<id>`: look up the request's status, pick that filter, and scroll to and highlight the card (`:198-200`). Optionally `?course=` for the batch. | 1 |
| `app/routes/settings.tsx` | `id="refund-<id>"` on the Refund Request row (`:205`). Also show the role. | 2, 3, 11 |
| `app/routes/team.tsx` | `?seat=<id>`: set the course filter (`:280`) and highlight the row (`:312`). `?course=<id>` for the batch. | 7 |
| `app/routes/instructor.$courseId.students.tsx` | `?student=<userId>` or `#student-<userId>` on the row (`:439-442`) | 8 |
| `app/routes/instructor.$courseId.students.tsx` (or a new section) | Somewhere that shows a Team Licence. Nothing exists. | 9 (needs a decision) |
| `app/routes/instructor.questions.tsx` | `?lesson=<id>` filter for the "Question asked" batch | 4 (batch only) |
