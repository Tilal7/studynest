import { redirect } from "next/navigation";
import { Hero } from "@/components/layout/hero";
import { CourseCatalogue } from "@/components/courses/course-catalogue";
import { searchPublishedCourses } from "@/server/services/course-service";
import {
  buildCourseDiscoverySearchParams,
  normalizeBrowserCourseDiscoveryQuery,
} from "@/lib/course-filters";

/**
 * Composes the homepage's course-discovery experience: normalises the
 * URL's query state (leniently - never throwing on a malformed/stale
 * URL, see `normalizeBrowserCourseDiscoveryQuery`), fetches courses
 * through `searchPublishedCourses` - the exact same function
 * `GET /api/courses` calls - and renders the hero + catalogue. The
 * Server Component calls the service directly; it never makes an HTTP
 * request to its own API route.
 */
export async function CourseDiscoveryPage({
  searchParams,
}: {
  searchParams: Record<string, string | string[] | undefined>;
}) {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(searchParams)) {
    if (typeof value === "string") params.set(key, value);
  }

  const query = normalizeBrowserCourseDiscoveryQuery(params);
  const { courses, pagination } = await searchPublishedCourses(query);

  // `searchPublishedCourses` clamps a valid-but-out-of-range page (e.g.
  // `?page=50` when only 3 pages exist) down to the last real page, but
  // that clamp happens AFTER parsing the URL, so the address bar still
  // shows the originally-requested page unless corrected here. A
  // redirect to the canonical page keeps the visible URL honest about
  // what's actually on screen - refreshing, sharing, or pressing Back
  // all see the real page, not the stale request. This only fires when
  // a real clamp occurred (never for a zero-result query, where the
  // service leaves `page` exactly as requested), so a once-canonical URL
  // never redirects again - no loop.
  if (query.page !== pagination.page) {
    const canonical = buildCourseDiscoverySearchParams({
      ...query,
      page: pagination.page,
    });
    const qs = canonical.toString();
    redirect(qs ? `/?${qs}` : "/");
  }

  return (
    <>
      <Hero />
      <CourseCatalogue courses={courses} pagination={pagination} query={query} />
    </>
  );
}
