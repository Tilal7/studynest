export type CourseFieldKey =
  "title" | "description" | "category" | "level" | "priceCents" | "cover";

export type CourseFormState = {
  status: "idle" | "error";
  message?: string;
  fieldErrors?: Partial<Record<CourseFieldKey, string>>;
  values?: {
    title: string;
    description: string;
    category: string;
    level: string;
    price: string;
  };
};

export const initialCourseFormState: CourseFormState = { status: "idle" };

export type LessonFieldKey = "title" | "content" | "videoUrl";

export type LessonFormState = {
  status: "idle" | "error" | "success";
  message?: string;
  fieldErrors?: Partial<Record<LessonFieldKey, string>>;
  values?: { title: string; content: string; videoUrl: string };
};

export const initialLessonFormState: LessonFormState = { status: "idle" };
