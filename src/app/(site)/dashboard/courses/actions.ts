"use server";

import { redirect } from "next/navigation";
import { ZodError } from "zod";
import { getCurrentUser } from "@/server/auth/current-user";
import {
  createCourse,
  updateCourse,
  deleteCourse,
  setCoursePublication,
} from "@/server/services/course-service";
import { attachProcessedCoverToNewCourse } from "@/server/services/course-cover-service";
import {
  processUploadedCoverImage,
  type ProcessedCoverImage,
} from "@/server/media/image-processing";
import {
  createLesson,
  updateLesson,
  deleteLesson,
  reorderLessons,
  getLessonsForActor,
} from "@/server/services/lesson-service";
import { createCourseSchema, updateCourseSchema } from "@/lib/courses/schemas";
import { createLessonSchema, updateLessonSchema } from "@/lib/courses/lesson-schemas";
import { parsePriceInputToCents } from "@/lib/money";
import { ServiceError } from "@/lib/api/service-error";
import type {
  CourseFormState,
  CourseFieldKey,
  LessonFormState,
  LessonFieldKey,
} from "./form-state";

function readCourseFormValues(formData: FormData) {
  return {
    title: String(formData.get("title") ?? ""),
    description: String(formData.get("description") ?? ""),
    category: String(formData.get("category") ?? ""),
    level: String(formData.get("level") ?? ""),
    price: String(formData.get("price") ?? ""),
  };
}

function courseFieldErrorsFromZod(
  error: ZodError,
): Partial<Record<CourseFieldKey, string>> {
  const fieldErrors: Partial<Record<CourseFieldKey, string>> = {};
  for (const issue of error.issues) {
    const key = issue.path[0];
    if (
      key === "title" ||
      key === "description" ||
      key === "category" ||
      key === "level" ||
      key === "priceCents"
    ) {
      fieldErrors[key] = issue.message;
    }
  }
  return fieldErrors;
}

export async function createCourseAction(
  _prevState: CourseFormState,
  formData: FormData,
): Promise<CourseFormState> {
  const values = readCourseFormValues(formData);
  const priceCents = parsePriceInputToCents(values.price);

  if (priceCents === null) {
    return {
      status: "error",
      fieldErrors: { priceCents: "Enter a valid price, e.g. 49.00." },
      values,
    };
  }

  const parsed = createCourseSchema.safeParse({
    title: values.title,
    description: values.description,
    category: values.category,
    level: values.level,
    priceCents,
  });
  if (!parsed.success) {
    return {
      status: "error",
      fieldErrors: courseFieldErrorsFromZod(parsed.error),
      values,
    };
  }

  // An optional cover, chosen in the same form (`CourseCoverField`).
  // Validated and decoded BEFORE the course row is created - an invalid
  // image must never silently create an unintended course. An absent
  // or genuinely empty (no file chosen) field is "no cover", not an
  // error.
  const coverField = formData.get("cover");
  let processedCover: ProcessedCoverImage | null = null;
  if (coverField instanceof File && coverField.size > 0) {
    try {
      const buffer = Buffer.from(await coverField.arrayBuffer());
      processedCover = await processUploadedCoverImage(buffer);
    } catch (error) {
      if (error instanceof ServiceError) {
        return { status: "error", fieldErrors: { cover: error.message }, values };
      }
      throw error;
    }
  }

  const user = await getCurrentUser();
  let course;
  try {
    course = await createCourse(user, parsed.data);
  } catch (error) {
    if (error instanceof ServiceError) {
      return { status: "error", message: error.message, values };
    }
    throw error;
  }

  // The course already exists at this point regardless of what happens
  // below - a disk/DB problem attaching the cover must never be
  // reported as the course itself having failed to create.
  let coverAttachFailed = false;
  if (processedCover) {
    const attached = await attachProcessedCoverToNewCourse(
      course.id,
      course.instructorId,
      processedCover,
    );
    coverAttachFailed = attached === null;
  }

  if (coverAttachFailed) {
    redirect(
      `/dashboard/courses/${course.slug}/edit?created=1&error=${encodeURIComponent(
        "Your course was created, but the cover image could not be saved. Please try uploading it again below.",
      )}`,
    );
  }
  redirect(`/dashboard/courses/${course.slug}/edit?created=1`);
}

export async function updateCourseAction(
  slug: string,
  _prevState: CourseFormState,
  formData: FormData,
): Promise<CourseFormState> {
  const values = readCourseFormValues(formData);
  const priceCents = parsePriceInputToCents(values.price);

  if (priceCents === null) {
    return {
      status: "error",
      fieldErrors: { priceCents: "Enter a valid price, e.g. 49.00." },
      values,
    };
  }

  const parsed = updateCourseSchema.safeParse({
    title: values.title,
    description: values.description,
    category: values.category,
    level: values.level,
    priceCents,
  });
  if (!parsed.success) {
    return {
      status: "error",
      fieldErrors: courseFieldErrorsFromZod(parsed.error),
      values,
    };
  }

  const user = await getCurrentUser();
  try {
    await updateCourse(user, slug, parsed.data);
  } catch (error) {
    if (error instanceof ServiceError) {
      return { status: "error", message: error.message, values };
    }
    throw error;
  }
  redirect(`/dashboard/courses/${slug}/edit?saved=1`);
}

export async function setPublicationAction(formData: FormData): Promise<void> {
  const slug = String(formData.get("slug") ?? "");
  const action = formData.get("action") === "PUBLISH" ? "PUBLISH" : "UNPUBLISH";
  const user = await getCurrentUser();

  try {
    await setCoursePublication(user, slug, action);
  } catch (error) {
    if (error instanceof ServiceError) {
      redirect(
        `/dashboard/courses/${slug}/edit?error=${encodeURIComponent(error.message)}`,
      );
    }
    throw error;
  }
  redirect(
    `/dashboard/courses/${slug}/edit?published=${action === "PUBLISH" ? "1" : "0"}`,
  );
}

export async function deleteCourseAction(formData: FormData): Promise<void> {
  const slug = String(formData.get("slug") ?? "");
  const user = await getCurrentUser();

  try {
    await deleteCourse(user, slug);
  } catch (error) {
    if (error instanceof ServiceError) {
      redirect(
        `/dashboard/courses/${slug}/edit?error=${encodeURIComponent(error.message)}`,
      );
    }
    throw error;
  }
  redirect("/dashboard/courses?deleted=1");
}

function readLessonFormValues(formData: FormData) {
  return {
    title: String(formData.get("title") ?? ""),
    content: String(formData.get("content") ?? ""),
    videoUrl: String(formData.get("videoUrl") ?? ""),
  };
}

function lessonFieldErrorsFromZod(
  error: ZodError,
): Partial<Record<LessonFieldKey, string>> {
  const fieldErrors: Partial<Record<LessonFieldKey, string>> = {};
  for (const issue of error.issues) {
    const key = issue.path[0];
    if (key === "title" || key === "content" || key === "videoUrl") {
      fieldErrors[key] = issue.message;
    }
  }
  return fieldErrors;
}

export async function createLessonAction(
  slug: string,
  _prevState: LessonFormState,
  formData: FormData,
): Promise<LessonFormState> {
  const values = readLessonFormValues(formData);
  const parsed = createLessonSchema.safeParse(values);
  if (!parsed.success) {
    return {
      status: "error",
      fieldErrors: lessonFieldErrorsFromZod(parsed.error),
      values,
    };
  }

  const user = await getCurrentUser();
  try {
    await createLesson(user, slug, parsed.data);
  } catch (error) {
    if (error instanceof ServiceError) {
      return { status: "error", message: error.message, values };
    }
    throw error;
  }
  redirect(`/dashboard/courses/${slug}/edit?lessonAdded=1`);
}

export async function updateLessonAction(
  slug: string,
  lessonId: string,
  _prevState: LessonFormState,
  formData: FormData,
): Promise<LessonFormState> {
  const values = readLessonFormValues(formData);
  const parsed = updateLessonSchema.safeParse(values);
  if (!parsed.success) {
    return {
      status: "error",
      fieldErrors: lessonFieldErrorsFromZod(parsed.error),
      values,
    };
  }

  const user = await getCurrentUser();
  try {
    await updateLesson(user, slug, lessonId, parsed.data);
  } catch (error) {
    if (error instanceof ServiceError) {
      return { status: "error", message: error.message, values };
    }
    throw error;
  }
  redirect(`/dashboard/courses/${slug}/edit?lessonSaved=1`);
}

export async function deleteLessonAction(formData: FormData): Promise<void> {
  const slug = String(formData.get("slug") ?? "");
  const lessonId = String(formData.get("lessonId") ?? "");
  const user = await getCurrentUser();

  try {
    await deleteLesson(user, slug, lessonId);
  } catch (error) {
    if (error instanceof ServiceError) {
      redirect(
        `/dashboard/courses/${slug}/edit?error=${encodeURIComponent(error.message)}`,
      );
    }
    throw error;
  }
  redirect(`/dashboard/courses/${slug}/edit?lessonDeleted=1`);
}

/** Moves one lesson up or down by swapping it with its adjacent neighbour, then submits the *entire* resulting order through the same atomic `reorderLessons` service every other reorder path uses - there is no separate, less-validated "just swap two rows" code path. */
export async function moveLessonAction(formData: FormData): Promise<void> {
  const slug = String(formData.get("slug") ?? "");
  const lessonId = String(formData.get("lessonId") ?? "");
  const direction = formData.get("direction") === "up" ? "up" : "down";
  const user = await getCurrentUser();

  try {
    const { lessons, full } = await getLessonsForActor(slug, user);
    if (!full)
      throw ServiceError.forbidden("You do not have permission to reorder lessons.");

    const ids = lessons.map((lesson) => lesson.id);
    const index = ids.indexOf(lessonId);
    const swapWith = direction === "up" ? index - 1 : index + 1;
    if (index === -1 || swapWith < 0 || swapWith >= ids.length) {
      redirect(`/dashboard/courses/${slug}/edit`);
    }

    [ids[index], ids[swapWith]] = [ids[swapWith], ids[index]];
    await reorderLessons(user, slug, ids);
  } catch (error) {
    if (error instanceof ServiceError) {
      redirect(
        `/dashboard/courses/${slug}/edit?error=${encodeURIComponent(error.message)}`,
      );
    }
    throw error;
  }
  redirect(`/dashboard/courses/${slug}/edit`);
}
