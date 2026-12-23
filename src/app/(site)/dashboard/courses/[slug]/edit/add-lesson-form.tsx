"use client";

import { useActionState } from "react";
import { createLessonAction } from "../../actions";
import { initialLessonFormState } from "../../form-state";
import { TextField } from "@/components/auth/text-field";
import { TextAreaField } from "@/components/courses/text-area-field";
import { FormError } from "@/components/auth/form-error";
import { SubmitButton } from "@/components/auth/submit-button";

export function AddLessonForm({ slug }: { slug: string }) {
  const action = createLessonAction.bind(null, slug);
  const [state, formAction] = useActionState(action, initialLessonFormState);

  return (
    <form
      action={formAction}
      className="flex flex-col gap-4 rounded-xl border border-dashed border-border bg-canvas-raised p-5"
      noValidate
    >
      <h3 className="font-heading text-base font-bold text-ink">Add a lesson</h3>
      <FormError message={state.message} />
      <TextField name="title" label="Lesson title" error={state.fieldErrors?.title} />
      <TextAreaField
        name="content"
        label="Content"
        rows={4}
        error={state.fieldErrors?.content}
        hint="Plain text. 10–20,000 characters."
      />
      <TextField
        name="videoUrl"
        label="Video URL"
        type="url"
        required={false}
        error={state.fieldErrors?.videoUrl}
      />
      <SubmitButton pendingLabel="Adding lesson…">Add lesson</SubmitButton>
    </form>
  );
}
