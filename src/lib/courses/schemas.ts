import { z } from "zod";
import { Category, Level } from "@prisma/client";

export const COURSE_TITLE_MIN = 5;
export const COURSE_TITLE_MAX = 100;
export const COURSE_DESCRIPTION_MIN = 20;
export const COURSE_DESCRIPTION_MAX = 2000;
// $10,000.00 - generous for a course platform, documented in docs/API.md
// "Price representation" as a deliberate, not arbitrary, ceiling.
export const MAX_PRICE_CENTS = 1_000_000;

const titleField = z
  .string()
  .trim()
  .min(COURSE_TITLE_MIN, `Title must be at least ${COURSE_TITLE_MIN} characters.`)
  .max(COURSE_TITLE_MAX, `Title must be at most ${COURSE_TITLE_MAX} characters.`);

const descriptionField = z
  .string()
  .trim()
  .min(
    COURSE_DESCRIPTION_MIN,
    `Description must be at least ${COURSE_DESCRIPTION_MIN} characters.`,
  )
  .max(
    COURSE_DESCRIPTION_MAX,
    `Description must be at most ${COURSE_DESCRIPTION_MAX} characters.`,
  );

const categoryField = z.enum(Category, { message: "Choose a valid category." });
const levelField = z.enum(Level, { message: "Choose a valid difficulty level." });

// priceCents is the only accepted representation - see docs/API.md
// "Price representation". Integer, non-negative, finite, bounded.
const priceCentsField = z
  .number()
  .int("Price must be a whole number of cents - fractional cents are not supported.")
  .finite("Price must be a finite number.")
  .min(0, "Price cannot be negative.")
  .max(
    MAX_PRICE_CENTS,
    `Price cannot exceed $${(MAX_PRICE_CENTS / 100).toLocaleString()}.`,
  );

/**
 * `.strict()` on every course schema below means an unexpected field
 * (e.g. a forged `instructorId`, `status`, `id`, or `publishedAt`) fails
 * validation loudly rather than being silently dropped - clients can
 * only ever write the fields explicitly listed here.
 */
export const createCourseSchema = z
  .object({
    title: titleField,
    description: descriptionField,
    category: categoryField,
    level: levelField,
    priceCents: priceCentsField,
  })
  .strict();

export type CreateCourseInput = z.infer<typeof createCourseSchema>;

export const updateCourseSchema = z
  .object({
    title: titleField,
    description: descriptionField,
    category: categoryField,
    level: levelField,
    priceCents: priceCentsField,
  })
  .partial()
  .strict()
  .refine((data) => Object.keys(data).length > 0, {
    message: "Provide at least one field to update.",
  });

export type UpdateCourseInput = z.infer<typeof updateCourseSchema>;

export const publicationActionSchema = z
  .object({
    action: z.enum(["PUBLISH", "UNPUBLISH"], { message: "Invalid publication action." }),
  })
  .strict();

export type PublicationAction = z.infer<typeof publicationActionSchema>["action"];
