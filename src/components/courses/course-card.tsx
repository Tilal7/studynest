import Link from "next/link";
import type { CourseSummary } from "@/types/course";
import { categoryMeta, levelLabel } from "@/lib/category-meta";
import { formatPriceCents } from "@/lib/money";
import { CategoryIcon } from "./category-icon";
import { CourseCoverImage } from "./course-cover-image";

export function CourseCard({ course }: { course: CourseSummary }) {
  const meta = categoryMeta[course.category];

  return (
    <Link
      href={`/courses/${course.slug}`}
      className="flex h-full flex-col overflow-hidden rounded-xl border border-border bg-canvas-raised shadow-sm transition-shadow hover:shadow-md focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-forest"
    >
      <CourseCoverImage
        slug={course.slug}
        cover={course.cover}
        category={course.category}
      />
      <div className="flex items-center gap-3 border-b border-border px-5 py-4">
        <span
          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg"
          style={{ backgroundColor: meta.accentSoft, color: meta.accent }}
        >
          <CategoryIcon category={course.category} className="h-5 w-5" />
        </span>
        <div className="flex flex-col">
          <span className="text-sm font-semibold" style={{ color: meta.accent }}>
            {meta.label}
          </span>
          <span className="text-xs text-ink-muted">{levelLabel[course.level]}</span>
        </div>
      </div>

      <div className="flex flex-1 flex-col gap-3 px-5 py-5">
        <h3 className="font-heading text-lg font-bold leading-snug text-ink">
          {course.title}
        </h3>
        <p className="line-clamp-3 flex-1 text-sm leading-relaxed text-ink-muted">
          {course.description}
        </p>

        <div className="flex items-center justify-between border-t border-border pt-4 text-sm">
          <span className="font-medium text-ink">{course.instructorName}</span>
          <span className="text-ink-muted">
            {course.lessonCount} {course.lessonCount === 1 ? "lesson" : "lessons"}
          </span>
        </div>

        <div className="font-heading text-base font-bold text-forest">
          {formatPriceCents(course.priceCents)}
        </div>
      </div>
    </Link>
  );
}
