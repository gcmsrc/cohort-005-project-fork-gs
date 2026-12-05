import { Outlet, useSearchParams } from "react-router";
import { useCallback, useEffect, useState } from "react";
import { PrototypeSwitcher } from "~/components/prototype-switcher";
import {
  useScaleFeed,
  VOLUME_N,
  ScalePanel,
  VariantA_Prebuilt,
  VariantB_Capped,
  VariantB_AllPage,
  VariantC_Batched,
  VariantD_Tabs,
  type FeedReport,
  type Volume,
} from "~/components/prototype-notifications-at-scale";
import type { Route } from "./+types/layout.app";
import { Sidebar } from "~/components/sidebar";
import { DevUI } from "~/components/dev-ui";
import { Toaster } from "sonner";
import { getCurrentUserId, getDevCountry } from "~/lib/session";
import { getCountryTierInfo, COUNTRIES } from "~/lib/ppp";
import { eq, and, or, sql, desc } from "drizzle-orm";
import { db } from "~/db";
import {
  users,
  courses,
  modules,
  lessons,
  lessonProgress,
  teams,
  teamMembers,
  TeamMemberRole,
  LessonProgressStatus,
} from "~/db/schema";

function getAllUsers() {
  return db.select().from(users).all();
}

function getUserById(id: number) {
  return db.select().from(users).where(eq(users.id, id)).get();
}

function getTeamForAdmin(userId: number) {
  const membership = db
    .select()
    .from(teamMembers)
    .where(
      and(
        eq(teamMembers.userId, userId),
        eq(teamMembers.role, TeamMemberRole.Admin)
      )
    )
    .get();

  if (!membership) return undefined;

  return db.select().from(teams).where(eq(teams.id, membership.teamId)).get();
}

function isTeamAdmin(userId: number) {
  return !!getTeamForAdmin(userId);
}

function getCourseLessonIds(courseId: number): number[] {
  const courseModules = db
    .select({ id: modules.id })
    .from(modules)
    .where(eq(modules.courseId, courseId))
    .all();

  if (courseModules.length === 0) return [];

  const courseLessons = db
    .select({ id: lessons.id })
    .from(lessons)
    .where(or(...courseModules.map((m) => eq(lessons.moduleId, m.id)))!)
    .all();

  return courseLessons.map((l) => l.id);
}

function calculateProgress(
  userId: number,
  courseId: number,
  weightByDuration: boolean
) {
  const lessonIds = getCourseLessonIds(courseId);

  if (lessonIds.length === 0) return 0;

  if (weightByDuration) {
    const courseLessons = db
      .select({
        id: lessons.id,
        durationMinutes: lessons.durationMinutes,
      })
      .from(lessons)
      .where(or(...lessonIds.map((id) => eq(lessons.id, id)))!)
      .all();

    const totalDuration = courseLessons.reduce(
      (sum, l) => sum + (l.durationMinutes ?? 1),
      0
    );

    if (totalDuration === 0) return 0;

    const completed = db
      .select()
      .from(lessonProgress)
      .where(
        and(
          eq(lessonProgress.userId, userId),
          eq(lessonProgress.status, LessonProgressStatus.Completed),
          or(...lessonIds.map((id) => eq(lessonProgress.lessonId, id)))!
        )
      )
      .all();

    const completedIds = new Set(completed.map((p) => p.lessonId));

    const completedDuration = courseLessons
      .filter((l) => completedIds.has(l.id))
      .reduce((sum, l) => sum + (l.durationMinutes ?? 1), 0);

    return Math.round((completedDuration / totalDuration) * 100);
  }

  const completedCount = db
    .select({ count: sql<number>`count(*)` })
    .from(lessonProgress)
    .where(
      and(
        eq(lessonProgress.userId, userId),
        eq(lessonProgress.status, LessonProgressStatus.Completed),
        or(...lessonIds.map((id) => eq(lessonProgress.lessonId, id)))!
      )
    )
    .get();

  return Math.round(((completedCount?.count ?? 0) / lessonIds.length) * 100);
}

function getCompletedLessonCount(userId: number, courseId: number) {
  const lessonIds = getCourseLessonIds(courseId);
  if (lessonIds.length === 0) return 0;

  const result = db
    .select({ count: sql<number>`count(*)` })
    .from(lessonProgress)
    .where(
      and(
        eq(lessonProgress.userId, userId),
        eq(lessonProgress.status, LessonProgressStatus.Completed),
        or(...lessonIds.map((id) => eq(lessonProgress.lessonId, id)))!
      )
    )
    .get();

  return result?.count ?? 0;
}

function getTotalLessonCount(courseId: number) {
  return getCourseLessonIds(courseId).length;
}

function getRecentlyProgressedCourses(userId: number, limit: number = 3) {
  return db
    .select({
      courseId: courses.id,
      courseTitle: courses.title,
      courseSlug: courses.slug,
      coverImageUrl: courses.coverImageUrl,
      lastActivityId: sql<number>`max(${lessonProgress.id})`,
    })
    .from(lessonProgress)
    .innerJoin(lessons, eq(lessonProgress.lessonId, lessons.id))
    .innerJoin(modules, eq(lessons.moduleId, modules.id))
    .innerJoin(courses, eq(modules.courseId, courses.id))
    .where(eq(lessonProgress.userId, userId))
    .groupBy(courses.id)
    .orderBy(desc(sql`max(${lessonProgress.id})`))
    .limit(limit)
    .all();
}

export async function loader({ request }: Route.LoaderArgs) {
  const users = getAllUsers();
  const currentUserId = await getCurrentUserId(request);
  const currentUser = currentUserId ? getUserById(currentUserId) : null;
  const devCountry = await getDevCountry(request);
  const countryTierInfo = getCountryTierInfo(devCountry);

  const recentCourses = currentUserId
    ? getRecentlyProgressedCourses(currentUserId).map((course) => {
        const completedLessons = getCompletedLessonCount(
          currentUserId,
          course.courseId
        );
        const totalLessons = getTotalLessonCount(course.courseId);
        const progress = calculateProgress(currentUserId, course.courseId, false);
        return {
          courseId: course.courseId,
          title: course.courseTitle,
          slug: course.courseSlug,
          coverImageUrl: course.coverImageUrl,
          completedLessons,
          totalLessons,
          progress,
        };
      })
    : [];

  return {
    users: users.map((u) => ({ id: u.id, name: u.name, role: u.role })),
    currentUser: currentUser
      ? {
          id: currentUser.id,
          name: currentUser.name,
          role: currentUser.role,
          avatarUrl: currentUser.avatarUrl ?? null,
        }
      : null,
    recentCourses,
    devCountry,
    countryTierInfo,
    countries: COUNTRIES,
    isTeamAdmin: currentUserId ? isTeamAdmin(currentUserId) : false,
  };
}

export default function AppLayout({ loaderData }: Route.ComponentProps) {
  const {
    users,
    currentUser,
    recentCourses,
    devCountry,
    countryTierInfo,
    countries,
    isTeamAdmin: userIsTeamAdmin,
  } = loaderData;

  // PROTOTYPE: notification feed at scale (?variant=A|B|C|D, ?n=tens|hundreds|thousands)
  const [searchParams, setSearchParams] = useSearchParams();
  // Sticky across click-through navigations, which drop the search params.
  const [sticky, setSticky] = useState({ variant: "A", volume: "thousands" as Volume });
  const variantParam = searchParams.get("variant");
  const volumeParam = searchParams.get("n") as Volume | null;
  useEffect(() => {
    setSticky((s) => ({
      variant: variantParam ?? s.variant,
      volume: volumeParam && volumeParam in VOLUME_N ? volumeParam : s.volume,
    }));
  }, [variantParam, volumeParam]);
  const variant = variantParam ?? sticky.variant;
  const volume = volumeParam && volumeParam in VOLUME_N ? volumeParam : sticky.volume;
  const feed = useScaleFeed(currentUser, userIsTeamAdmin, volume);
  const [report, setReportRaw] = useState<FeedReport | null>(null);
  // Variants report after every render; only store real changes, or the
  // parent re-render would loop forever.
  const setReport = useCallback(
    (r: FeedReport) =>
      setReportRaw((prev) =>
        JSON.stringify(prev) === JSON.stringify(r) ? prev : r
      ),
    []
  );
  const [seeAll, setSeeAll] = useState(false);
  const [pageTwoBug, setPageTwoBug] = useState(false);
  const [autoArchive, setAutoArchive] = useState(false);
  useEffect(() => {
    setReportRaw(null);
    setSeeAll(false);
  }, [variant]);
  const showFeed = currentUser !== null;
  const setParam = (k: string, v: string) =>
    setSearchParams(
      (prev) => {
        const p = new URLSearchParams(prev);
        p.set(k, v);
        return p;
      },
      { replace: true, preventScrollReset: true }
    );

  const bell = !showFeed ? null : variant === "A" ? (
    <VariantA_Prebuilt feed={feed} report={setReport} pageTwoBug={pageTwoBug} />
  ) : variant === "B" ? (
    <VariantB_Capped feed={feed} report={setReport} onSeeAll={() => setSeeAll(true)} />
  ) : variant === "C" ? (
    <VariantC_Batched feed={feed} report={setReport} autoArchive={autoArchive} />
  ) : (
    <VariantD_Tabs feed={feed} report={setReport} />
  );

  return (
    <div className="flex h-screen overflow-hidden">
      <Sidebar
        currentUser={currentUser}
        recentCourses={recentCourses}
        isTeamAdmin={userIsTeamAdmin}
        headerSlot={bell}
      />
      <main className="flex-1 overflow-y-auto">
        {showFeed && variant === "B" && seeAll ? (
          <VariantB_AllPage feed={feed} report={setReport} onClose={() => setSeeAll(false)} />
        ) : (
          <Outlet />
        )}
      </main>
      {showFeed && (
        <ScalePanel variant={variant} feed={feed} report={report}>
          {variant === "A" && (
            <label className="flex items-center gap-1.5">
              <input type="checkbox" checked={pageTwoBug} onChange={(e) => setPageTwoBug(e.target.checked)} />
              Simulate suspected page-2 filter bug
            </label>
          )}
          {variant === "C" && (
            <label className="flex items-center gap-1.5">
              <input type="checkbox" checked={autoArchive} onChange={(e) => setAutoArchive(e.target.checked)} />
              Run the 30-day auto-archive job
            </label>
          )}
        </ScalePanel>
      )}
      <PrototypeSwitcher
        current={variant}
        variants={[
          { key: "A", name: "Knock prebuilt" },
          { key: "B", name: "Capped + See all" },
          { key: "C", name: "Batched by day" },
          { key: "D", name: "Category tabs" },
        ]}
      >
        {(Object.keys(VOLUME_N) as Volume[]).map((v) => (
          <button
            key={v}
            onClick={() => setParam("n", v)}
            className={
              "rounded-full px-2 py-0.5 text-xs hover:bg-white/15 " +
              (v === volume ? "bg-white/20 font-semibold" : "")
            }
            title={`${VOLUME_N[v]} Notifications`}
          >
            {v}
          </button>
        ))}
        <button
          onClick={feed.simulateNew}
          className="rounded-full px-2 py-0.5 text-xs hover:bg-white/15"
          title="Fake an incoming Notification for this user"
        >
          + new
        </button>
      </PrototypeSwitcher>
      <DevUI
        users={users}
        currentUser={currentUser}
        devCountry={devCountry}
        countryTierInfo={countryTierInfo}
        countries={countries}
      />
      <Toaster position="bottom-right" richColors closeButton />
    </div>
  );
}
