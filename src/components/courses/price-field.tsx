"use client";

import { useId } from "react";

export function PriceField({
  name,
  label = "Price (USD)",
  defaultValue,
  error,
}: {
  name: string;
  label?: string;
  defaultValue?: string;
  error?: string;
}) {
  const id = useId();
  const errorId = `${id}-error`;
  const hintId = `${id}-hint`;

  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={id} className="text-sm font-medium text-ink">
        {label}
      </label>
      <div className="relative">
        <span
          aria-hidden="true"
          className="pointer-events-none absolute inset-y-0 left-3.5 flex items-center text-ink-muted"
        >
          $
        </span>
        <input
          id={id}
          name={name}
          type="text"
          inputMode="decimal"
          required
          aria-invalid={error ? "true" : undefined}
          aria-describedby={`${hintId}${error ? ` ${errorId}` : ""}`}
          defaultValue={defaultValue}
          placeholder="49.00"
          className="w-full rounded-lg border border-border bg-canvas-raised py-2.5 pr-3.5 pl-7 text-ink transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-forest aria-invalid:border-error"
        />
      </div>
      <p id={hintId} className="text-xs text-ink-muted">
        Up to two decimal places, e.g. 49.00. Stored as whole cents.
      </p>
      {error && (
        <p id={errorId} role="alert" className="text-sm text-error">
          {error}
        </p>
      )}
    </div>
  );
}
