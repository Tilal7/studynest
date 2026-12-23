"use client";

import { useActionState } from "react";
import { updateLessonAction } from "../../../../actions";
import { initialLessonFormState } from "../../../../form-state";
import type { LessonDTO } from "@/server/services/lesson-service";
import { TextField } from "@/components/auth/text-field";
import { TextAreaField } from "@/components/courses/text-area-field";
import { FormError } from "@/components/auth/form-error";
import { SubmitButton } from "@/components/auth/submit-button";

export function EditLessonForm({ slug, lesson }: { slug: string; lesson: LessonDTO }) {
  const action = updateLessonAction.bind(null, slug, lesson.id);
  const [state, formAction] = useActionState(action, initialLessonFormState);

  return (
    <form action={formAction} className="flex flex-col gap-5" noValidate>
      <FormError message={state.message} />
      <TextField
        name="title"
        label="Lesson title"
        error={state.fieldErrors?.title}
        defaultValue={state.values?.title ?? lesson.title}
      />
      <TextAreaField
        name="content"
        label="Content"
        rows={10}
        error={state.fieldErrors?.content}
        defaultValue={state.values?.content ?? lesson.content}
        hint="Plain text. 10–20,000 characters."
      />
      <TextField
        name="videoUrl"
        label="Video URL"
        type="url"
        required={false}
        error={state.fieldErrors?.videoUrl}
        defaultValue={state.values?.videoUrl ?? lesson.videoUrl ?? ""}
      />
      <SubmitButton pendingLabel="Saving…">Save lesson</SubmitButton>
    </form>
  );
}
