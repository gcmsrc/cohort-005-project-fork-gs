# Events in Cadence that could trigger a Notification

Research for [#2](https://github.com/gcmsrc/cohort-005-project-fork-gs/issues/2), part of the map [#1 Wayfinder: In-app notifications in Cadence](https://github.com/gcmsrc/cohort-005-project-fork-gs/issues/1).

**Question:** What happens in Cadence today that someone *other than the actor* would want to hear about? For each candidate: trigger point, recipient role(s), why they'd care, and a suggested channel fit.

**Scope:** A catalogue, not a decision. A later grilling ticket picks what ships. The channel column is a starting suggestion only.

**Sources:** All claims come from the code at `main` commit `503049d` (`app/routes`, `app/lib`, `app/db/schema.ts`), `GLOSSARY.md` and `docs/adr/`. Line numbers refer to that commit. Terms in **bold** are glossary terms.

> This version replaces an earlier one written against the stale commit `3089991`. On `main`, Refund Requests are decided by a Platform Admin, the glossary defines every role, and ADRs 0001–0004 govern refunds and Seats.

## Roles, mapped to the code

| Glossary role | In the code |
| --- | --- |
| **Student** | `users.role = UserRole.Student` (`app/db/schema.ts:12`) |
| **Instructor** | `users.role = UserRole.Instructor` (`schema.ts:13`). Owns a course through `courses.instructorId` (`schema.ts:73`). |
| **Platform Admin** | `users.role = UserRole.Admin` (`schema.ts:14`). "Only a Platform Admin decides Refund Requests" (GLOSSARY). Enforced by `requirePlatformAdmin` in `app/routes/admin.refunds.tsx:56-71`. |
| **Team Admin** | `team_members.role = TeamMemberRole.Admin` (`schema.ts:41`, `:274`). Created when a **Team Licence** is bought (`app/routes/courses.$slug.purchase.tsx:210-219`). "Has no say over Refund Requests" (GLOSSARY), but as the buyer they *raise* them on their own Team Licence. |

A **Seat** is a `coupons` row (`schema.ts:280-301`). It's **Claimed** when `redeemedAt` is set (`:293`) and can never be claimed once `refundedAt` is set (`:296`). `getSeatAvailability` returns `available` / `claimed` / `on_hold` / `refunded` (`app/lib/refunds.server.ts:104-121`).

## Email in Cadence today

On `main` there's a real mailer. `sendEmail` (`app/lib/mailer.server.ts:67-72`) sends through Postmark when `POSTMARK_SERVER_TOKEN` is set, and otherwise writes to `.outbox/` (`:62-65`). It's called in exactly two places, both about Refund Requests:

- `app/routes/courses.$slug.refund.ts:75`: the "Refund requested" email to the buyer.
- `app/routes/admin.refunds.tsx:130`: the "Refund approved" or "Refund declined" email to the buyer.

The only other email is the never-sent welcome stub at `courses.$slug.purchase.tsx:173-175` (`// Would send welcome email here`). A Notification provider would either replace these direct calls or sit alongside them.

## Channel heuristics used below

- **In-app:** the default for anything the recipient can act on or would like to see next time they visit.
- **Web push:** for time-sensitive items where acting quickly matters, or where someone is waiting on the recipient.
- **Email:** for money, receipts and confirmations people keep for records, and for people who may not come back to the app soon.

## Catalogue: events with a trigger point in the code

### Refund Requests

| # | Event | Trigger point | Recipient(s) | Why they'd care | Channel fit |
| --- | --- | --- | --- | --- | --- |
| R1 | **Refund Request raised** (on an **Individual Purchase** or a **Team Licence**) | `app/routes/courses.$slug.refund.ts:63-75` → `raiseRefundRequest` (`app/lib/refunds.server.ts:357-409`, insert at `:379-388`) | **Platform Admins** (only they decide). The buyer (**Student** or **Team Admin**) already gets a confirmation email (`refunds.server.ts:394-407`, sent at `refund.ts:75`). Maybe the course's **Instructor** (their revenue is at stake). | An **Open Refund Request** waits in the `/admin/refunds` queue (`app/components/sidebar.tsx:103-104`), and nothing tells a Platform Admin it's there. The buyer is waiting. | Platform Admin: in-app + web push. Buyer: email (exists) + in-app copy. Instructor: in-app |
| R2 | **Seats put on hold** (side effect of R1 on a Team Licence) | No write: derived from the Open Refund Request (`refunds.server.ts:116-118`). A Student who tries to claim is refused with `SEAT_ON_HOLD` (`app/routes/redeem.$code.tsx:38-39`, `:62-64`). | **Team Admin** (already knows, since they raised it). Students holding an **Unclaimed Seat** link can't be addressed. | Explains why colleagues' links stop working (ADR 0003). | In-app note to Team Admin, at most |
| R3 | **Refund Request approved** (→ **Approved Refund Request**, **Refund**) | `app/routes/admin.refunds.tsx:109-117` → `approveRefundRequest` (`refunds.server.ts:614-685`, status update at `:669-678`). Email sent at `admin.refunds.tsx:130`, built by `buildDecisionEmail` (`refunds.server.ts:736-781`). | The buyer (**Student** or **Team Admin**). The course's **Instructor**. Other **Platform Admins** (the queue changed). | Buyer: the money is coming back, and for an Individual Purchase their **Enrollment** ends (ADR 0002, delete at `:658-665`) unless they hold a **Claimed Seat** (ADR 0004, `:645-656`). Instructor: revenue lost, and the Student becomes **Lapsed** on their roster (`app/lib/enrollments.ts:2`, `app/routes/instructor.$courseId.students.tsx:299`). | Buyer: email (exists) + in-app. Instructor: in-app. Other Admins: none, or the queue count |
| R4 | **Unclaimed Seats end** (side effect of R3 on a Team Licence) | `refunds.server.ts:638-643` sets `coupons.refundedAt`. Claiming is then refused with `SEAT_REFUNDED` (`redeem.$code.tsx:40-41`, `:65-67`). | **Team Admin** (covered by R3's email). Holders of unclaimed links can't be addressed. | Seats "can never be claimed" (GLOSSARY, ADR 0003). | Fold into R3 |
| R5 | **Refund Request declined** (→ **Declined Refund Request**) | `admin.refunds.tsx:118-124` → `declineRefundRequest` (`refunds.server.ts:692-733`, update at `:713-721`). A note is required (`:701-707`). Email at `admin.refunds.tsx:130`. | The buyer (**Student** or **Team Admin**). For a Team Licence, the Seats come off hold. | They keep everything and "may raise a new Refund Request" (GLOSSARY). `checkRefundRequest` allows a re-raise because it only blocks Open or Approved requests (`refunds.server.ts:282-295`). The note tells them whether it's worth trying again. | Email (exists) + in-app |
| R6 | **Refund Request refused for a rule break** (window closed, **Watch Limit**, completion share, **Claimed Seat**) | `checkRefundRequest` → `findRuleBreaks` (`refunds.server.ts:297-302`). The buyer gets an error inline. | Nobody else: the actor sees the error. | Not a Notification candidate. Listed so nobody looks for it. | none |

### Purchases, Seats and Enrollments

| # | Event | Trigger point | Recipient(s) | Why they'd care | Channel fit |
| --- | --- | --- | --- | --- | --- |
| P1 | **Individual Purchase** made | `app/routes/courses.$slug.purchase.tsx:370-371` (`createPurchase` `:180-190` + `enrollUser` `:145-178`) | The course's **Instructor**. The buyer (**Student**) for a receipt. | Instructor: a sale and a new Student. Student: proof of purchase, which also starts the 14-day Refund Window (`app/lib/refund-rules.ts:5`). | Instructor: in-app. Student: email receipt |
| P2 | **Team Licence** bought (Seats created) | `courses.$slug.purchase.tsx:378` → `createTeamPurchase` `:245-256`. Team Admin created in `getOrCreateTeamForUser` `:210-219`, Seats in `generateCoupons` `:222-243`. | **Team Admin** (the buyer). The course's **Instructor**. | Team Admin: needs the Seat links to hand out. Instructor: a bulk sale. | Team Admin: email receipt + in-app. Instructor: in-app |
| P3 | **Seat claimed** (→ **Claimed Seat** + **Enrollment**) | `app/routes/redeem.$code.tsx:98-104` (sets `coupons.redeemedAt`) and `:106-110` (insert `enrollments`). Action at `:185`. | **Team Admin** of the team. The course's **Instructor**. | Team Admin: tracks who took a Seat, which is today only visible on `/team` (`app/routes/team.tsx:83`, availability at `:157`). A Claimed Seat also makes the Team Licence unrefundable (GLOSSARY, ADR 0003). | Team Admin: in-app. Instructor: in-app or digest |
| P4 | **Enrollment** created (shared by P1 and P3) | `courses.$slug.purchase.tsx:167-171` (with the welcome-email stub at `:173-175`). `redeem.$code.tsx:106-110` | **Student** (welcome). **Instructor**. | The code already plans a welcome message. | Student: email + in-app. Instructor: digest |
| P5 | **Enrollment** ended → Student **Lapsed** | Only through R3 (`refunds.server.ts:658-665`) | **Student** (covered by R3). **Instructor** (their roster shows them as Lapsed). | ADR 0001: their progress is kept, so they can pick up where they left off if they come back. | Fold into R3 |

### Questions and comments

| # | Event | Trigger point | Recipient(s) | Why they'd care | Channel fit |
| --- | --- | --- | --- | --- | --- |
| Q1 | **Question asked** on a lesson (top-level comment) | `app/routes/courses.$slug.lessons.$lessonId.tsx:898-909` → `createComment` `:404-436` with `parentId = null` | The course's **Instructor**. **Platform Admins** (they see every course's queue, `app/routes/instructor.questions.tsx:176`). | The Unanswered Questions queue (`instructor.questions.tsx:42`) is pull-only. | Instructor: in-app + web push. Platform Admin: in-app |
| Q2 | **Question answered** by the Instructor or a Platform Admin | `instructor.questions.tsx:188-223` (`createComment(..., question.id, ...)` at `:211`). Also the lesson page reply path (`courses.$slug.lessons.$lessonId.tsx:898-909`) when the author is staff. | The **Student** who asked | They asked and are waiting. | In-app + web push. Email if they haven't been back |
| Q3 | **Reply** from another Student | `courses.$slug.lessons.$lessonId.tsx:898-909` with `parentId` set (replies are one level deep, `schema.ts:339-340`) | The parent comment's author | Someone replied to them. | In-app |
| Q4 | **Comment removed by staff** | `courses.$slug.lessons.$lessonId.tsx:935` → `deleteComment` `:459-477`, when `isStaff` is true and the author isn't the actor | The comment's author | Explains a missing post. | In-app |

### Learning activity (high volume)

| # | Event | Trigger point | Recipient(s) | Why | Channel fit |
| --- | --- | --- | --- | --- | --- |
| L1 | Quiz attempt submitted | `courses.$slug.lessons.$lessonId.tsx:952-975` → insert `quizAttempts` at `:602-611` (`passed = score > 0.7`, `:599`) | **Instructor** | Only useful when aggregated ("5 Students failed Quiz X"). | Digest only |
| L2 | Lesson marked complete | `courses.$slug.lessons.$lessonId.tsx:947-950` → `markLessonComplete` `:218-242` | **Instructor**. Milestones for the Student (D3). | Per-lesson events are noise. | Digest at most |
| L3 | Course rated | `app/routes/courses.$slug.tsx:478` → `rateCourse` `:330` | **Instructor** | Feedback. A low rating is something they can act on. | In-app |

### Courses and accounts

| # | Event | Trigger point | Recipient(s) | Why | Channel fit |
| --- | --- | --- | --- | --- | --- |
| C1 | New lesson added | `app/routes/instructor.$courseId.tsx:753-764` → `createLesson` `:265`. Also edits at `instructor.$courseId.lessons.$lessonId.tsx:207` | Enrolled **Students** | New content ("new content alerts", `_internal/feature-ideas.md:36`). | In-app. Email digest optional |
| C2 | Course status changed by its Instructor (Draft / Published / Archived) | `instructor.$courseId.tsx:695-698` → `updateCourseStatus` `:154-161` | Published: **Platform Admins**. Archived: enrolled **Students** | Oversight, and losing a course. | Admin: in-app. Students: in-app + email |
| C3 | Course status changed by a Platform Admin | `app/routes/admin.courses.tsx:141-144` → `updateCourseStatus` `:76-83` | The course's **Instructor** (and Students if archived) | Someone else changed their course. | In-app + email |
| C4 | Price or PPP setting changed | `instructor.$courseId.tsx:700-714`, `:716-720` | **Platform Admins** | Revenue oversight. Existing buyers aren't affected, because a Refund is what they paid (ADR 0009, GLOSSARY "Refund"). | In-app (low) |
| C5 | New course created | `app/routes/instructor.new.tsx:112` (insert as Draft) | **Platform Admins** | Oversight. | In-app (low) |
| A1 | Role changed by a Platform Admin | `app/routes/admin.users.tsx:126-130` → `updateUserRole` `:60-67` | The affected user | Their permissions changed. | In-app + email |
| A2 | Name or email edited by a Platform Admin | `admin.users.tsx:119-124` → `updateUser` `:46-58` | The affected user | Account security. | Email (old and new address) + in-app |
| A3 | Sign-up | `app/routes/signup.tsx:78` (insert as `UserRole.Student`) | The new **Student** | Welcome. | Email |

## In the glossary but not in the code

**Pending Refund**, **Issued Refund** and **Failed Refund** are defined in `GLOSSARY.md`, but the `refunds` table has no column or state for them (`schema.ts:232-257`: `status` is Open/Approved/Declined only). The approval email already says the money "is on its way back to you" (`refunds.server.ts:760`). These events would need modelling before they can fire:

| # | Event | Recipient(s) | Why | Channel fit |
| --- | --- | --- | --- | --- |
| G1 | **Issued Refund** (money confirmed sent) | Buyer | A financial record. | Email + in-app |
| G2 | **Failed Refund** | **Platform Admins** (must fix it). Buyer. | Needs action. "The Refund Request stays approved" (GLOSSARY, ADR 0002). | Admin: in-app + web push + email. Buyer: email |

## Derived or time-based events (would need a scheduler)

| # | Event | Data it reads | Recipient(s) | Channel fit |
| --- | --- | --- | --- | --- |
| D1 | Refund Window about to close | `REFUND_WINDOW_DAYS = 14` (`refund-rules.ts:5`), `lastDayOfWindow` (`refunds.server.ts:52`) | Buyer | Email or in-app (commercially debatable) |
| D2 | Question unanswered too long | `STALE_AFTER_DAYS = 3` (`instructor.questions.tsx:160`, `:233`) | **Instructor**, escalating to **Platform Admins** | In-app + email reminder |
| D3 | Course completed / progress milestone | `lessonProgress`. `enrollments.completedAt` (`schema.ts:134`) is read (`app/routes/dashboard.tsx:213`) but never written in `app/` | **Student**, **Instructor** | In-app + email |
| D4 | Unclaimed Seats still waiting, or all Seats claimed | `coupons.redeemedAt` / `refundedAt` per Team Licence (`listTeamLicences`, `refunds.server.ts:528`) | **Team Admin** | In-app + email |
| D5 | Open Refund Request waiting too long | `refunds.requestedAt` (`schema.ts:247`) for Open requests (`listRefundRequestsForReview`, `refunds.server.ts:463`) | **Platform Admins** | In-app + email |
| D6 | Inactive Student | `lessonProgress`, `videoWatchEvents` timestamps | **Student** | Email |

## Observations for the grilling ticket

- **Most valuable, cross-party events:** R1 (raised → Platform Admins), R3 and R5 (decided → buyer), Q1 and Q2 (question asked and answered), P3 (Seat claimed → Team Admin), and P1 and P2 (Purchases → Instructor). In each one, a person is waiting on another person or money moves.
- **Refund emails already exist.** R1, R3 and R5 already send email through `sendEmail`. The integration question is whether the provider takes over those emails or they stay on Postmark next to an in-app feed.
- **Refund Requests are raised by two roles.** The buyer of an Individual Purchase is a **Student**; the buyer of a Team Licence is a **Team Admin**. Refund Notifications go to "the buyer" whichever role that is. The decision always comes from a **Platform Admin**.
- **Seats have nobody to notify before they're claimed.** Seat links carry no invitee email (`schema.ts:280-301`), so R2 and R4 can't reach the Students holding links, and "you've been given a Seat" has no recipient unless invitations are added.
- **Noise risk:** L1, L2, P4 and L3 are high-volume for Instructors and suit a digest better than per-event alerts.
