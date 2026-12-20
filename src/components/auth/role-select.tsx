"use client";

import { useId, useState } from "react";
import { cn } from "@/lib/cn";

const options = [
  { value: "STUDENT", label: "Student", hint: "Browse and track courses" },
  { value: "INSTRUCTOR", label: "Instructor", hint: "Teach and manage courses" },
] as const;

export function RoleSelect({
  name,
  defaultValue = "STUDENT",
  error,
}: {
  name: string;
  defaultValue?: string;
  error?: string;
}) {
  const [selected, setSelected] = useState(defaultValue);
  const groupId = useId();
  const errorId = `${groupId}-error`;

  return (
    <div className="flex flex-col gap-1.5">
      <span id={groupId} className="text-sm font-medium text-ink">
        Account type
      </span>
      <div
        role="radiogroup"
        aria-labelledby={groupId}
        aria-describedby={error ? errorId : undefined}
        className="grid grid-cols-2 gap-3"
      >
        {options.map((option) => {
          const checked = selected === option.value;
          return (
            <label
              key={option.value}
              className={cn(
                "flex cursor-pointer flex-col gap-0.5 rounded-lg border px-4 py-3 transition-colors",
                checked
                  ? "border-forest bg-forest/5"
                  : "border-border bg-canvas-raised hover:border-forest/50",
              )}
            >
              <input
                type="radio"
                name={name}
                value={option.value}
                checked={checked}
                onChange={() => setSelected(option.value)}
                className="sr-only"
              />
              <span className="font-semibold text-ink">{option.label}</span>
              <span className="text-xs text-ink-muted">{option.hint}</span>
            </label>
          );
        })}
      </div>
      {error && (
        <p id={errorId} role="alert" className="text-sm text-error">
          {error}
        </p>
      )}
    </div>
  );
}
