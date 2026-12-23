import { z } from "zod";

export const LESSON_TITLE_MIN = 3;
export const LESSON_TITLE_MAX = 150;
export const LESSON_CONTENT_MIN = 10;
export const LESSON_CONTENT_MAX = 20_000;
const MAX_URL_LENGTH = 2048;

const lessonTitleField = z
  .string()
  .trim()
  .min(LESSON_TITLE_MIN, `Lesson title must be at least ${LESSON_TITLE_MIN} characters.`)
  .max(LESSON_TITLE_MAX, `Lesson title must be at most ${LESSON_TITLE_MAX} characters.`);

const lessonContentField = z
  .string()
  .trim()
  .min(
    LESSON_CONTENT_MIN,
    `Lesson content must be at least ${LESSON_CONTENT_MIN} characters.`,
  )
  .max(
    LESSON_CONTENT_MAX,
    `Lesson content must be at most ${LESSON_CONTENT_MAX} characters.`,
  );

/**
 * Only `http:`/`https:` URLs are accepted - rejects `javascript:` and
 * every other scheme outright. The server never fetches this URL (it is
 * only ever rendered as an `href`/`src` on the client), so this check
 * exists purely to stop a stored-XSS-via-scheme-handler vector, not to
 * validate reachability. Empty string or omitted both mean "no video."
 */
const videoUrlField = z
  .union([
    z.literal(""),
    z
      .string()
      .trim()
      .max(MAX_URL_LENGTH, "Video URL is too long.")
      .refine((value) => {
        try {
          const url = new URL(value);
          return url.protocol === "http:" || url.protocol === "https:";
        } catch {
          return false;
        }
      }, "Enter a valid http:// or https:// video URL."),
  ])
  .optional()
  .transform((value) => (value ? value : undefined));

export const createLessonSchema = z
  .object({
    title: lessonTitleField,
    content: lessonContentField,
    videoUrl: videoUrlField,
  })
  .strict();

export type CreateLessonInput = z.infer<typeof createLessonSchema>;

// Position is deliberately absent - the server derives it (append at the
// end on create); reordering is its own dedicated endpoint, never a side
// effect of an ordinary edit. courseId is absent too - it comes from the
// authorised route param, never the request body (see
// docs/API.md "Role and ownership policy").
export const updateLessonSchema = z
  .object({
    title: lessonTitleField,
    content: lessonContentField,
    videoUrl: videoUrlField,
  })
  .partial()
  .strict()
  .refine((data) => Object.keys(data).length > 0, {
    message: "Provide at least one field to update.",
  });

export type UpdateLessonInput = z.infer<typeof updateLessonSchema>;

export const reorderLessonsSchema = z
  .object({
    lessonIds: z
      .array(z.string().min(1))
      .min(1, "Provide at least one lesson id.")
      .max(500, "Too many lesson ids."),
  })
  .strict()
  .refine((data) => new Set(data.lessonIds).size === data.lessonIds.length, {
    message: "The lesson id list contains a duplicate.",
    path: ["lessonIds"],
  });

export type ReorderLessonsInput = z.infer<typeof reorderLessonsSchema>;
