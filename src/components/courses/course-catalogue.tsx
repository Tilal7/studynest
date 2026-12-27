import Link from "next/link";
import type { CourseDiscoveryQuery, CoursePagination } from "@/lib/course-filters";
import type { CourseSummary } from "@/types/course";
import { CatalogueControls } from "./catalogue-controls";
import { CataloguePagination } from "./catalogue-pagination";
import { CourseCard } from "./course-card";
import { Reveal } from "@/components/motion/reveal";

export function CourseCatalogue({
  courses,
  pagination,
  query,
}: {
  courses: CourseSummary[];
  pagination: CoursePagination;
  query: CourseDiscoveryQuery;
}) {
  const hasActiveCriteria = Boolean(query.search || query.category || query.level);

  return (
    <section
      aria-labelledby="catalogue-heading"
      className="mx-auto max-w-6xl px-6 pb-16 pt-4 sm:pt-6"
      id="catalogue"
    >
      <div className="mb-8 flex flex-col gap-4">
        <h2
          id="catalogue-heading"
          className="font-heading text-2xl font-bold text-ink sm:text-3xl"
        >
          Browse the catalogue
        </h2>
        <CatalogueControls />
        <p aria-live="polite" className="text-sm font-medium text-ink-muted">
          {pagination.totalResults === 0
            ? "No courses found"
            : pagination.totalResults === 1
              ? "1 course found"
              : `${pagination.totalResults} courses found`}
        </p>
      </div>

      {courses.length === 0 ? (
        <div className="rounded-xl border border-dashed border-border bg-canvas-raised px-6 py-16 text-center">
          <p className="font-heading text-lg font-semibold text-ink">
            No courses match these filters
          </p>
          <p className="mt-2 text-sm text-ink-muted">
            Try a different search term, a broader category, or clear your filters to see
            the full catalogue.
          </p>
          {hasActiveCriteria && (
            <Link
              href="/"
              className="mt-6 inline-flex items-center rounded-lg bg-forest px-5 py-2.5 font-semibold text-canvas-raised transition-colors hover:bg-forest-dark"
            >
              Clear filters
            </Link>
          )}
        </div>
      ) : (
        <>
          <div className="grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-3">
            {courses.map((course, index) => (
              <Reveal key={course.id} index={index}>
                <CourseCard course={course} />
              </Reveal>
            ))}
          </div>
          <CataloguePagination pagination={pagination} query={query} />
        </>
      )}
    </section>
  );
}
