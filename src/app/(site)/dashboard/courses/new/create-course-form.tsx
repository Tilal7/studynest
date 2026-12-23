"use client";

import { useActionState } from "react";
import { createCourseAction } from "../actions";
import { initialCourseFormState } from "../form-state";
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

export function CreateCourseForm() {
  const [state, formAction] = useActionState(createCourseAction, initialCourseFormState);

  return (
    <form action={formAction} className="flex flex-col gap-5" noValidate>
      <FormError message={state.message} />
      <TextField
        name="title"
        label="Course title"
        error={state.fieldErrors?.title}
        defaultValue={state.values?.title}
      />
      <TextAreaField
        name="description"
        label="Description"
        error={state.fieldErrors?.description}
        defaultValue={state.values?.description}
        hint="What will students learn? 20–2000 characters."
      />
      <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
        <SelectField
          name="category"
          label="Category"
          options={categoryOptions}
          defaultValue={state.values?.category ?? "DEVELOPMENT"}
          error={state.fieldErrors?.category}
        />
        <SelectField
          name="level"
          label="Difficulty level"
          options={levelOptions}
          defaultValue={state.values?.level ?? "BEGINNER"}
          error={state.fieldErrors?.level}
        />
      </div>
      <PriceField
        name="price"
        defaultValue={state.values?.price}
        error={state.fieldErrors?.priceCents}
      />
      <SubmitButton pendingLabel="Creating course…">Create draft course</SubmitButton>
      <p className="text-center text-sm text-ink-muted">
        Your course starts as a draft - add lessons and publish it when it&apos;s ready.
      </p>
    </form>
  );
}
