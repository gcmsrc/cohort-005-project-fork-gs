import { archiveOlderThan } from "../app/lib/notifications/notify.server";

// ─── Archive old Notifications ───
// `npm run notifications:archive`: archives every user's Notifications older
// than 30 days, on Knock when KNOCK_SECRET_API_KEY is set (in the environment
// or `.env`), otherwise in the fake's `.notifications/`. Cadence has no
// scheduler, so run it by hand (or from cron on the host).

const DAYS = 30;

await archiveOlderThan(DAYS);
console.log(`Archived Notifications older than ${DAYS} days.`);
