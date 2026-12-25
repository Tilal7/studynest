/**
 * The single, shared progress formula - every read path (dashboard,
 * course-detail, lesson player) and every mutation response (enrol,
 * mark/unmark complete) calls this instead of deriving its own
 * percentage, so the number can never drift between pages. See
 * docs/DATABASE.md "Progress derivation".
 *
 * Deliberately takes plain counts, not Prisma rows - keeps this module
 * free of any database dependency so it's trivial to unit test and
 * impossible to accidentally read `Enrollment.progress` (the legacy
 * column) from inside it.
 */
export function calculateProgress(
  completedLessonCount: number,
  totalLessonCount: number,
): number {
  if (totalLessonCount <= 0) return 0;
  const raw = (completedLessonCount / totalLessonCount) * 100;
  return Math.min(100, Math.max(0, Math.round(raw)));
}

/** Arithmetic mean of per-course progress across the given enrolments - NOT a proportion of all lessons completed across courses (a 1-lesson course at 100% and a 40-lesson course at 0% averages to 50%, not ~2%). Empty input is defined as 0%, matching the dashboard's "no courses yet" empty state. */
export function calculateAverageProgress(perCourseProgress: number[]): number {
  if (perCourseProgress.length === 0) return 0;
  const sum = perCourseProgress.reduce((total, value) => total + value, 0);
  return Math.round(sum / perCourseProgress.length);
}
