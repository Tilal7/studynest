import { Hero } from "@/components/layout/hero";
import { CourseCatalogue } from "@/components/courses/course-catalogue";
import { searchPublishedCourses } from "@/server/services/course-service";
import { normalizeBrowserCourseDiscoveryQuery } from "@/lib/course-filters";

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

  return (
    <>
      <Hero />
      <CourseCatalogue courses={courses} pagination={pagination} query={query} />
    </>
  );
}
