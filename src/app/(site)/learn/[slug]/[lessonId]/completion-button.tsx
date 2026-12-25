"use client";

import { useFormStatus } from "react-dom";
import { cn } from "@/lib/cn";

export function CompletionButton({ completed }: { completed: boolean }) {
  const { pending } = useFormStatus();

  return (
    <button
      type="submit"
      disabled={pending}
      aria-busy={pending}
      className={cn(
        "inline-flex items-center justify-center gap-2 rounded-lg px-5 py-2.5 font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-forest",
        completed
          ? "border border-border text-ink hover:bg-canvas"
          : "bg-forest text-canvas-raised hover:bg-forest-dark",
        pending && "cursor-not-allowed opacity-70",
      )}
    >
      {pending ? "Saving…" : completed ? "Mark as incomplete" : "Mark as complete"}
    </button>
  );
}
