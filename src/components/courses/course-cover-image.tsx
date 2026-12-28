"use client";

import { useState } from "react";
import type { Category } from "@prisma/client";
import type { CourseCoverDTO } from "@/types/course";
import { categoryMeta } from "@/lib/category-meta";
import { CategoryIcon } from "./category-icon";
import { cn } from "@/lib/cn";

/**
 * The one place every course surface renders a cover image or its
 * branded placeholder - homepage cards, catalogue results, the course
 * detail page, student/instructor dashboards, and the admin course
 * table all import this component rather than each growing its own
 * `<img>`/fallback logic. A plain `<img>`, not `next/image`: the image
 * optimiser sits behind a shared, URL-keyed cache that has no concept of
 * this route's per-request draft/published authorisation check (see
 * docs/UPLOADS.md "Controlled image delivery"), so it is bypassed
 * entirely here in favour of a direct request to the authorising route
 * handler every time.
 */
export function CourseCoverImage({
  slug,
  cover,
  category,
  className,
}: {
  slug: string;
  cover: CourseCoverDTO | null;
  category: Category;
  className?: string;
}) {
  const [failed, setFailed] = useState(false);

  if (!cover || failed) {
    return <CategoryPlaceholder category={category} className={className} />;
  }

  return (
    // eslint-disable-next-line @next/next/no-img-element -- deliberately not next/image: see the module doc comment above (the optimiser bypasses this route's per-request draft/published authorisation check).
    <img
      // The storage key changes on every replacement, so this URL is
      // itself a cache-busting version - no separate query parameter
      // needed to force a browser refresh after a cover is replaced.
      src={`/api/courses/${slug}/cover/${cover.key}`}
      // Decorative: every card/page that shows this image also renders
      // the course title as real text immediately beside it, so the
      // image conveys no information a screen-reader user would
      // otherwise miss - an empty alt is the correct accessible choice
      // here, not a missing one.
      alt=""
      loading="lazy"
      onError={() => setFailed(true)}
      className={cn("aspect-video w-full object-cover", className)}
    />
  );
}

/** Coherent, category-tinted placeholder for a course with no cover set - never a broken-image icon, never a generic grey box. */
export function CategoryPlaceholder({
  category,
  className,
}: {
  category: Category;
  className?: string;
}) {
  const meta = categoryMeta[category];
  return (
    <div
      aria-hidden="true"
      className={cn("flex aspect-video w-full items-center justify-center", className)}
      style={{ backgroundColor: meta.accentSoft }}
    >
      <span style={{ color: meta.accent }}>
        <CategoryIcon category={category} className="h-10 w-10" />
      </span>
    </div>
  );
}
