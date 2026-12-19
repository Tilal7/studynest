import type { CourseFilters, CourseSummary } from "@/types/course";
import { CourseFilterBar } from "./course-filter-bar";
import { CourseCard } from "./course-card";
import { Reveal } from "@/components/motion/reveal";

export function CourseCatalogue({
  courses,
  filters,
}: {
  courses: CourseSummary[];
  filters: CourseFilters;
}) {
  return (
    <section
      aria-labelledby="catalogue-heading"
      className="mx-auto max-w-6xl px-6 pb-16 pt-4 sm:pt-6"
    >
      <div className="mb-8 flex flex-col gap-4">
        <h2
          id="catalogue-heading"
          className="font-heading text-2xl font-bold text-ink sm:text-3xl"
        >
          Browse the catalogue
        </h2>
        <CourseFilterBar filters={filters} />
      </div>

      {courses.length === 0 ? (
        <div className="rounded-xl border border-dashed border-border bg-canvas-raised px-6 py-16 text-center">
          <p className="font-heading text-lg font-semibold text-ink">
            No courses match these filters
          </p>
          <p className="mt-2 text-sm text-ink-muted">
            Try a different category or level, or browse the full catalogue.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-3">
          {courses.map((course, index) => (
            <Reveal key={course.id} index={index}>
              <CourseCard course={course} />
            </Reveal>
          ))}
        </div>
      )}
    </section>
  );
}
