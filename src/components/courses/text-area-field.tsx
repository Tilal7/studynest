"use client";

import { useId } from "react";

export function TextAreaField({
  name,
  label,
  error,
  defaultValue,
  rows = 5,
  hint,
}: {
  name: string;
  label: string;
  error?: string;
  defaultValue?: string;
  rows?: number;
  hint?: string;
}) {
  const id = useId();
  const errorId = `${id}-error`;
  const hintId = `${id}-hint`;

  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={id} className="text-sm font-medium text-ink">
        {label}
      </label>
      <textarea
        id={id}
        name={name}
        rows={rows}
        required
        aria-invalid={error ? "true" : undefined}
        aria-describedby={[error ? errorId : null, hint ? hintId : null]
          .filter(Boolean)
          .join(" ")}
        defaultValue={defaultValue}
        className="w-full rounded-lg border border-border bg-canvas-raised px-3.5 py-2.5 text-ink transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-forest aria-invalid:border-error"
      />
      {hint && (
        <p id={hintId} className="text-xs text-ink-muted">
          {hint}
        </p>
      )}
      {error && (
        <p id={errorId} role="alert" className="text-sm text-error">
          {error}
        </p>
      )}
    </div>
  );
}
