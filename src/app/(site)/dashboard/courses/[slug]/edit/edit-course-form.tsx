"use client";

import { useActionState } from "react";
import { updateCourseAction } from "../../actions";
import { initialCourseFormState } from "../../form-state";
import type { CourseDetailDTO } from "@/types/course";
import { dollarsToCents } from "@/lib/money";
import { TextField } from "@/components/auth/text-field";
import { TextAreaField } from "@/components/courses/text-area-field";
import { SelectField } from "@/components/courses/select-field";
import { PriceField } from "@/components/courses/price-field";
import { FormError } from "@/components/auth/form-error";
import { SubmitButton } from "@/components/auth/submit-button";

const categoryOptions = [
  { value: "DEVELOPMENT", label: "Development" },
  { value: "DESIGN", label: "Design" },
  { value: "DATA_SCIENCE", label: "Data Science" },
];

const levelOptions = [
  { value: "BEGINNER", label: "Beginner" },
  { value: "INTERMEDIATE", label: "Intermediate" },
  { value: "ADVANCED", label: "Advanced" },
];

export function EditCourseForm({ course }: { course: CourseDetailDTO }) {
  const action = updateCourseAction.bind(null, course.slug);
  const [state, formAction] = useActionState(action, initialCourseFormState);

  return (
    <form action={formAction} className="flex flex-col gap-5" noValidate>
      <FormError message={state.message} />
      <TextField
        name="title"
        label="Course title"
        error={state.fieldErrors?.title}
        defaultValue={state.values?.title ?? course.title}
      />
      <TextAreaField
        name="description"
        label="Description"
        error={state.fieldErrors?.description}
        defaultValue={state.values?.description ?? course.description}
        hint="What will students learn? 20–2000 characters."
      />
      <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
        <SelectField
          name="category"
          label="Category"
          options={categoryOptions}
          defaultValue={state.values?.category ?? course.category}
          error={state.fieldErrors?.category}
        />
        <SelectField
          name="level"
          label="Difficulty level"
          options={levelOptions}
          defaultValue={state.values?.level ?? course.level}
          error={state.fieldErrors?.level}
        />
      </div>
      <PriceField
        name="price"
        defaultValue={state.values?.price ?? dollarsToCents(course.priceCents)}
        error={state.fieldErrors?.priceCents}
      />
      <SubmitButton pendingLabel="Saving…">Save changes</SubmitButton>
    </form>
  );
}
