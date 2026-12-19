import { Category, Level } from "@prisma/client";
import { Hero } from "@/components/layout/hero";
import { CourseCatalogue } from "@/components/courses/course-catalogue";
import { getPublishedCourses } from "@/server/services/course-service";
import type { CourseFilters } from "@/types/course";

function readFilters(
  searchParams: Record<string, string | string[] | undefined>,
): CourseFilters {
  const categoryRaw = searchParams.category;
  const levelRaw = searchParams.level;

  const category =
    typeof categoryRaw === "string" && categoryRaw in Category
      ? (categoryRaw as Category)
      : undefined;
  const level =
    typeof levelRaw === "string" && levelRaw in Level ? (levelRaw as Level) : undefined;

  return { category, level };
}

/**
 * Composes the homepage's course-discovery experience: reads filters from
 * the URL, fetches courses through the shared course service (the same
 * function `/api/courses` calls), and renders the hero + catalogue.
 */
export async function CourseDiscoveryPage({
  searchParams,
}: {
  searchParams: Record<string, string | string[] | undefined>;
}) {
  const filters = readFilters(searchParams);
  const courses = await getPublishedCourses(filters);

  return (
    <>
      <Hero />
      <CourseCatalogue courses={courses} filters={filters} />
    </>
  );
}
