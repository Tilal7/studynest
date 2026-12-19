import { Wordmark } from "@/components/ui/wordmark";

export function SiteFooter() {
  return (
    <footer className="border-t border-border bg-canvas-raised">
      <div className="mx-auto flex max-w-6xl flex-col gap-4 px-6 py-10 sm:flex-row sm:items-center sm:justify-between">
        <Wordmark />
        <p className="max-w-md text-sm text-ink-muted">
          StudyNest is a learning platform built as part of a 12-week full
          stack development internship. Course content is fictional and used
          for demonstration purposes.
        </p>
      </div>
    </footer>
  );
}
