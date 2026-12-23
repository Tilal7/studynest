"use client";

import { useFormStatus } from "react-dom";
import { cn } from "@/lib/cn";

/**
 * A destructive submit button that asks for confirmation before the
 * form actually submits - via the browser's native `confirm()`, which
 * is keyboard-operable and announced by screen readers without needing
 * a custom modal (deliberately avoids spending the Day 3 time budget on
 * a bespoke dialog component for this one interaction - see
 * docs/DEVELOPMENT.md). Cancelling prevents submission entirely.
 */
export function ConfirmSubmitButton({
  children,
  confirmMessage,
  variant = "danger",
}: {
  children: React.ReactNode;
  confirmMessage: string;
  variant?: "danger" | "default";
}) {
  const { pending } = useFormStatus();

  return (
    <button
      type="submit"
      disabled={pending}
      aria-busy={pending}
      onClick={(event) => {
        if (!window.confirm(confirmMessage)) {
          event.preventDefault();
        }
      }}
      className={cn(
        "inline-flex items-center justify-center rounded-lg px-4 py-2 text-sm font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2",
        variant === "danger"
          ? "border border-error/30 text-error hover:bg-error-soft focus-visible:outline-error"
          : "border border-border text-ink hover:border-forest/50 focus-visible:outline-forest",
        pending && "cursor-not-allowed opacity-60",
      )}
    >
      {pending ? "Working…" : children}
    </button>
  );
}
