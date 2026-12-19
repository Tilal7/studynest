import { z } from "zod";
import { Category, Level } from "@prisma/client";

const categoryEnum = z.enum(Category);
const levelEnum = z.enum(Level);

export const courseFiltersSchema = z.object({
  category: categoryEnum.optional(),
  level: levelEnum.optional(),
});

export type CourseFiltersInput = z.infer<typeof courseFiltersSchema>;

/**
 * Parses query parameters for `/api/courses`, returning `{ ok: false }`
 * with a message instead of throwing, so the route handler can respond
 * with a clean 400 rather than leaking a Zod error shape to the client.
 */
export function parseCourseFilters(
  searchParams: URLSearchParams,
): { ok: true; value: CourseFiltersInput } | { ok: false; message: string } {
  const raw = {
    category: searchParams.get("category") ?? undefined,
    level: searchParams.get("level") ?? undefined,
  };

  const result = courseFiltersSchema.safeParse(raw);
  if (!result.success) {
    return { ok: false, message: "Invalid category or level filter." };
  }

  return { ok: true, value: result.data };
}
