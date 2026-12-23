import type { PublicationStatus } from "@prisma/client";
import { cn } from "@/lib/cn";

export function CourseStatusBadge({ status }: { status: PublicationStatus }) {
  const isPublished = status === "PUBLISHED";
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold",
        isPublished ? "bg-forest/10 text-forest" : "bg-amber/20 text-amber-dark",
      )}
    >
      <span
        aria-hidden="true"
        className={cn(
          "h-1.5 w-1.5 rounded-full",
          isPublished ? "bg-forest" : "bg-amber-dark",
        )}
      />
      {isPublished ? "Published" : "Draft"}
    </span>
  );
}
