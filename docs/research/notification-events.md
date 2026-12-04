# Events in Cadence that could trigger a Notification

Research for [#2](https://github.com/gcmsrc/cohort-005-project-fork-gs/issues/2), part of the map [#1 Wayfinder: In-app notifications in Cadence](https://github.com/gcmsrc/cohort-005-project-fork-gs/issues/1).

**Question:** What happens in Cadence today that someone *other than the actor* would want to hear about? For each candidate: trigger point, recipient role(s), why they'd care, and a suggested channel fit.

**Scope:** A catalogue, not a decision. A later grilling ticket picks what ships. The channel column is a starting suggestion only.

**Sources:** All claims come from the code at commit `3089991` (`app/routes`, `app/lib`, `app/db/schema.ts`) and from `GLOSSARY.md`. `docs/adr/` doesn't exist yet, so no ADRs apply. Line numbers refer to that commit.

## Roles, mapped to the code

The roles on the map aren't defined in `GLOSSARY.md` yet (it only covers Refunds). This is how they map to the schema:

| Role | In the code |
| --- | --- |
| **Student** | `users.role = UserRole.Student` (`app/db/schema.ts:12`). Any user who buys or redeems is a learner on that course. |
| **Instructor** | `users.role = UserRole.Instructor` (`schema.ts:13`). Owns a course through `courses.instructorId` (`schema.ts:73`). |
| **Platform Admin** | `users.role = UserRole.Admin` (`schema.ts:14`). Counts as staff on every course (`app/lib/access.server.ts:99`). |
| **Team Admin** | `team_members.role = TeamMemberRole.Admin` (`schema.ts:41`, `:271`). Created when a user makes a team purchase (`app/routes/courses.$slug.purchase.tsx:210-219`). This role is per team and is unrelated to `UserRole`. |

"Seat" and "Team Licence" aren't in the schema either. A Team Licence is a team Purchase (`purchases`) plus N `coupons` rows, and each coupon is one Seat. A Seat is claimed when `coupons.redeemedAt` is set (`app/lib/refunds.server.ts:127-137`).

## Channel heuristics used below

- **In-app:** the default for anything the recipient can act on or would like to see next time they visit.
- **Web push:** for time-sensitive items where acting quickly matters, or where someone is waiting on the recipient.
- **Email:** for money, receipts and confirmations people keep for records, and for people who may not come back to the app soon. The code already builds one email (the Refund Request confirmation) and only logs it (`courses.$slug.refund.ts:87-111`, `:219-228`).

## Catalogue: events with a trigger point in the code today

| # | Event | Trigger point | Recipient(s) | Why they'd care | Channel fit |
| --- | --- | --- | --- | --- | --- |
| 1 | **Refund Request raised** | `app/routes/courses.$slug.refund.ts:209-217` (insert `refunds` with `RefundStatus.Open`) | **Platform Admin** ("the team" decides, per GLOSSARY). Possibly the course's **Instructor** (they lose the revenue). The **Student** already gets a confirmation email (`:219-228`). | An Open Refund Request needs a decision, and the Student is waiting. | Admin: in-app + web push. Instructor: in-app (FYI). Student: email (already planned) + in-app copy |
| 2 | **Purchase made (individual)** | `app/routes/courses.$slug.purchase.tsx:370-371` (`createPurchase` + `enrollUser`) | **Instructor** of the course. **Student** for the receipt. | Instructor: a sale and a new learner. Student: proof of purchase. | Instructor: in-app. Student: email receipt |
| 3 | **Team Licence bought (team Purchase + Seats created)** | `app/routes/courses.$slug.purchase.tsx:378` → `createTeamPurchase` `:245-256`. Team and Team Admin created in `getOrCreateTeamForUser` `:210-219`, coupons in `generateCoupons` `:222-243` | **Team Admin** (the buyer, for the receipt and Seat links). **Instructor** of the course. | Team Admin: needs the codes to hand out. Instructor: a bulk sale. | Team Admin: email receipt + in-app. Instructor: in-app |
| 4 | **Seat claimed (coupon redeemed → Enrollment)** | `app/routes/redeem.$code.tsx:84-96` (`coupons.redeemedAt` set, `enrollments` insert), action at `:163` | **Team Admin** of the coupon's team. **Instructor** (new learner). | Team Admin: tracks who took a Seat and how many are left (today only visible by visiting `/team`, `app/routes/team.tsx:73`). A claimed Seat also blocks a Refund (`refunds.server.ts:59-66`). | Team Admin: in-app. Instructor: in-app (could be batched/digest) |
| 5 | **Enrollment created** (shared by #2 and #4) | `app/routes/courses.$slug.purchase.tsx:145-178` (`enrollUser`, with a stub `// Would send welcome email here` at `:174`). `redeem.$code.tsx:92-96` | **Student** (welcome). **Instructor**. | The code already plans a welcome message. Instructors want to see new learners. | Student: email (welcome) + in-app. Instructor: in-app digest |
| 6 | **Question asked on a lesson** (top-level comment) | `app/routes/courses.$slug.lessons.$lessonId.tsx:898-909` → `createComment` `:404-436` with `parentId = null` | **Instructor** of the course. **Platform Admin** (admins see every course's queue, `app/routes/instructor.questions.tsx:166-167`). | The Instructor's "Unanswered Questions" queue (`instructor.questions.tsx:42`) is pull-only today, so nothing tells them a question arrived. | Instructor: in-app + web push. Admin: in-app |
| 7 | **Reply to a question by staff** (Instructor/Admin answers) | `app/routes/instructor.questions.tsx:188-223` (`createComment(..., question.id, ...)` at `:211`). Also the lesson page reply path `courses.$slug.lessons.$lessonId.tsx:898-909` when `parentId` is set and the author is staff | **Student** who asked (the parent comment's `userId`) | Their question was answered. They asked and are waiting. | In-app + web push. Email if the Student hasn't been back |
| 8 | **Reply to a comment by another learner** | `courses.$slug.lessons.$lessonId.tsx:898-909` with `parentId` set (replies are one level deep, `schema.ts:333-334`) | **Student** (or Instructor) who wrote the parent comment. Possibly other repliers in the thread. | Someone replied to them. This is the usual "reply" notification. | In-app |
| 9 | **Comment deleted by staff** (moderation) | `courses.$slug.lessons.$lessonId.tsx:937` → `deleteComment` `:458-476` with `isStaff` true and `existing.userId !== userId` | **Student** whose comment was removed | They learn why their post disappeared. | In-app |
| 10 | **Quiz attempt submitted** | `courses.$slug.lessons.$lessonId.tsx:952-974` → `computeResult` inserts `quizAttempts` at `:602-611` (`passed = score > 0.7`, `:598`) | **Instructor** (optional, for a failing trend). The **Student** is the actor and already sees the result inline. | Low value per event. Better aggregated (e.g. "5 learners failed Quiz X"). | Instructor: in-app digest only |
| 11 | **Lesson marked complete** | `courses.$slug.lessons.$lessonId.tsx:947-950` → `markLessonComplete` `:218-242` | **Instructor** (progress). Derived milestones for the **Student** (see #D3). | Per-lesson events are noise. Milestones matter more. | Instructor: digest at most |
| 12 | **Course rated** | `app/routes/courses.$slug.tsx:601` → `rateCourse` `:334-366` (insert or update `courseRatings`) | **Instructor** of the course | Feedback on their course. Low ratings are actionable. | In-app |
| 13 | **New lesson added to a course** | `app/routes/instructor.$courseId.tsx:753-764` → `createLesson` `:265-290`. Also content edits in `instructor.$courseId.lessons.$lessonId.tsx:207` | **Students** enrolled in the course | New content to watch ("new content alerts" is in `_internal/feature-ideas.md:36`). | In-app. Email digest optional |
| 14 | **Course status changed by its Instructor** (Draft → Published, → Archived) | `app/routes/instructor.$courseId.tsx:695-698` → `updateCourseStatus` `:154-161` | Published: **Platform Admin** (oversight). Archived: enrolled **Students** | Students lose a course from the catalogue. Admins see what goes live. | Admin: in-app. Students: in-app + email (archive) |
| 15 | **Course status changed by a Platform Admin** | `app/routes/admin.courses.tsx:141-144` → `updateCourseStatus` `:76-83` | The course's **Instructor** (and enrolled **Students** if archived) | Someone else changed their course's visibility. | Instructor: in-app + email |
| 16 | **Course price or PPP setting changed** | `instructor.$courseId.tsx:700-714` (`updateCoursePrice` `:176-183`), `:716-720` (`updateCoursePppEnabled` `:185-192`) | **Platform Admin** (oversight). No clear Student recipient: there is no wishlist or follow model. | Pricing affects revenue and Refund amounts (a Refund is what was paid, `refunds.server.ts:101-102`, so existing buyers aren't affected). | Admin: in-app (low priority) |
| 17 | **New course created** | `app/routes/instructor.new.tsx:112` → insert `courses` as `CourseStatus.Draft` | **Platform Admin** | Oversight of new drafts. | In-app (low priority) |
| 18 | **User's role changed by a Platform Admin** | `app/routes/admin.users.tsx:126-130` → `updateUserRole` `:60-67` | The affected user (e.g. **Student** promoted to **Instructor**) | Their permissions changed, and new areas (`/instructor`) opened up. | In-app + email |
| 19 | **User's name or email edited by a Platform Admin** | `admin.users.tsx:119-124` → `updateUser` `:46-58` | The affected user | Account security: someone else changed their email. | Email (to old and new address) + in-app |
| 20 | **New user signed up** | `app/routes/signup.tsx:77-81` (insert at `:78`) (insert `users` as `UserRole.Student`) | The **Student** (welcome). **Platform Admin** maybe. | Onboarding. Admin interest is low. | Student: email welcome. Admin: none or digest |

## Glossary events with no trigger point yet

These are in `GLOSSARY.md` but **nothing in `app/` writes them yet**. A grep for `RefundStatus.Approved`, `RefundStatus.Declined` and `resolvedAt` writes finds none. The schema is ready for decisions (`refunds.status`, `amountRefunded`, `resolvedAt`, `resolvedByUserId` at `schema.ts:239-251`), but the Refund money states aren't modelled.

| # | Event | Where it would live | Recipient(s) | Why they'd care | Channel fit |
| --- | --- | --- | --- | --- | --- |
| G1 | **Refund Request approved** (→ Approved Refund Request, Pending Refund) | Would update `refunds.status`, `amountRefunded`, `resolvedAt`, `resolvedByUserId` (`schema.ts:239-251`). No admin route exists yet. | **Student** who raised it. **Instructor** (revenue). | The Student was told "we will email you again when it is done" (`courses.$slug.refund.ts:106`). | Student: email + in-app. Instructor: in-app |
| G2 | **Refund Request declined** | As G1, with `RefundStatus.Declined` | **Student** | Per GLOSSARY they may raise a new Refund Request, so they need to know. | Email + in-app |
| G3 | **Refund issued** (Pending Refund → Issued Refund) | Not modelled: no column or state for Pending/Issued/Failed in `refunds` | **Student** | The money is on its way. | Email (financial record) + in-app |
| G4 | **Refund failed** (→ Failed Refund) | Not modelled | **Platform Admin** (must fix it). **Student** (money hasn't arrived). | Needs action. The Refund Request stays approved (GLOSSARY). | Admin: in-app + web push + email. Student: email |

## Derived or time-based events (would need a scheduler)

None of these has a write to hook into. Each would come from a scheduled job or a provider workflow reading existing data.

| # | Event | Data it reads | Recipient(s) | Why | Channel fit |
| --- | --- | --- | --- | --- | --- |
| D1 | **Refund Window about to close** | `REFUND_WINDOW_DAYS = 14` and `lastDayInWindow` (`refunds.server.ts:14`, `:68-71`) | **Student** | Last chance to raise a Refund Request. Commercially debatable. | Email or in-app |
| D2 | **Question unanswered too long** | `STALE_AFTER_DAYS = 3` (`instructor.questions.tsx:160`, `:233`) | **Instructor**. Escalate to **Platform Admin**. | The queue already flags these visually. A nudge would close the loop. | In-app + email reminder |
| D3 | **Course completed / progress milestone** | `lessonProgress` completions vs course lessons. Note that `enrollments.completedAt` (`schema.ts:134`) is read (`dashboard.tsx:213`) but **never written** anywhere in `app/` | **Student** (congratulations). **Instructor**. | Motivation. "Completion congratulations" is in `_internal/feature-ideas.md:36`. | In-app + email |
| D4 | **Unclaimed Seats / all Seats claimed** | `coupons.redeemedAt` per team (`team.tsx` loader `:73-110`) | **Team Admin** | A reminder to hand out paid Seats, or "your licence is fully used, buy more". | In-app + email |
| D5 | **Inactive learner reminder** | `lessonProgress`, `videoWatchEvents` timestamps | **Student** | "Progress reminders" (`_internal/feature-ideas.md:36`). | Email |

## Observations for the grilling ticket

- **Most valuable, cross-party events:** Refund Request raised (#1) and decided (G1/G2), question asked (#6) and answered (#7), Seat claimed (#4), and Purchase or Team Licence bought (#2/#3). In each one, a person is waiting on another person or money moves.
- **The Refund lifecycle is half-built.** Only "raised" exists in code. Approve/decline, and the Pending/Issued/Failed Refund states, need building before those Notifications can fire. The decision UI would itself be the trigger point.
- **Drift worth knowing:** `courses.$slug.refund.ts:143` blocks only an *Open* Refund Request, so a Student can re-raise after a decline (this matches GLOSSARY). But `refunds.server.ts:50-57` treats *any* earlier Refund Request as final, and the course page offer uses that rule. This affects whether a "declined, you may try again" Notification is accurate.
- **Seats have no addressee before they're claimed.** Coupons are share links (`/redeem/$code`) with no invitee email in the schema (`schema.ts:277-294`), so a "you've been given a Seat" Notification has nobody to send to unless invitations are added.
- **Glossary gap:** Student, Instructor, Platform Admin, Team Admin, Seat, Team Licence, Enrollment, Purchase and Notification aren't defined in `GLOSSARY.md` yet. The `domain-modeling` skill should add them before the catalogue is finalised.
- **Noise risk:** lesson completions (#11), quiz attempts (#10), enrollments (#5) and ratings (#12) are high-volume for Instructors and suit a digest better than per-event alerts.
