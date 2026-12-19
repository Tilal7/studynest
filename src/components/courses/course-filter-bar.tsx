import Link from "next/link";
import { Category, Level } from "@prisma/client";
import { categoryMeta, levelLabel } from "@/lib/category-meta";
import { cn } from "@/lib/cn";
import type { CourseFilters } from "@/types/course";

function buildHref(current: CourseFilters, patch: Partial<CourseFilters>) {
  const next = { ...current, ...patch };
  const params = new URLSearchParams();
  if (next.category) params.set("category", next.category);
  if (next.level) params.set("level", next.level);
  const qs = params.toString();
  return qs ? `/?${qs}` : "/";
}

function Pill({
  href,
  active,
  children,
}: {
  href: string;
  active: boolean;
  children: React.ReactNode;
}) {
  return (
    <Link
      href={href}
      aria-current={active ? "true" : undefined}
      className={cn(
        "rounded-full border px-4 py-1.5 text-sm font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-forest",
        active
          ? "border-forest bg-forest text-canvas-raised"
          : "border-border bg-canvas-raised text-ink-muted hover:border-forest hover:text-forest",
      )}
    >
      {children}
    </Link>
  );
}

export function CourseFilterBar({ filters }: { filters: CourseFilters }) {
  return (
    <div className="flex flex-col gap-4" id="catalogue">
      <div className="flex flex-col gap-2">
        <span className="text-xs font-semibold uppercase tracking-wide text-ink-muted">
          Category
        </span>
        <div
          className="flex flex-wrap gap-2"
          role="group"
          aria-label="Filter by category"
        >
          <Pill
            href={buildHref(filters, { category: undefined })}
            active={!filters.category}
          >
            All categories
          </Pill>
          {Object.values(Category).map((category) => (
            <Pill
              key={category}
              href={buildHref(filters, { category })}
              active={filters.category === category}
            >
              {categoryMeta[category].label}
            </Pill>
          ))}
        </div>
      </div>

      <div className="flex flex-col gap-2">
        <span className="text-xs font-semibold uppercase tracking-wide text-ink-muted">
          Level
        </span>
        <div className="flex flex-wrap gap-2" role="group" aria-label="Filter by level">
          <Pill href={buildHref(filters, { level: undefined })} active={!filters.level}>
            All levels
          </Pill>
          {Object.values(Level).map((level) => (
            <Pill
              key={level}
              href={buildHref(filters, { level })}
              active={filters.level === level}
            >
              {levelLabel[level]}
            </Pill>
          ))}
        </div>
      </div>
    </div>
  );
}
