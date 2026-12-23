import Link from "next/link";
import type { LessonDTO } from "@/server/services/lesson-service";
import { deleteLessonAction, moveLessonAction } from "../../actions";
import { ConfirmSubmitButton } from "@/components/courses/confirm-submit-button";

export function LessonList({ slug, lessons }: { slug: string; lessons: LessonDTO[] }) {
  if (lessons.length === 0) {
    return (
      <div className="rounded-xl border border-dashed border-border bg-canvas-raised px-6 py-10 text-center">
        <p className="font-heading text-base font-semibold text-ink">No lessons yet</p>
        <p className="mt-1 text-sm text-ink-muted">
          Add your first lesson below to start building this course&apos;s curriculum.
        </p>
      </div>
    );
  }

  return (
    <ol className="flex flex-col gap-3">
      {lessons.map((lesson, index) => (
        <li
          key={lesson.id}
          className="flex flex-col gap-3 rounded-xl border border-border bg-canvas-raised p-4 sm:flex-row sm:items-start sm:justify-between"
        >
          <div className="flex gap-3">
            <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-forest/10 text-xs font-bold text-forest">
              {lesson.position}
            </span>
            <div>
              <p className="font-semibold text-ink">{lesson.title}</p>
              <p className="mt-1 line-clamp-2 text-sm text-ink-muted">{lesson.content}</p>
              {lesson.videoUrl && (
                <p className="mt-1 text-xs text-ink-muted">Video attached</p>
              )}
            </div>
          </div>

          <div className="flex shrink-0 flex-wrap items-center gap-2">
            <form action={moveLessonAction}>
              <input type="hidden" name="slug" value={slug} />
              <input type="hidden" name="lessonId" value={lesson.id} />
              <input type="hidden" name="direction" value="up" />
              <button
                type="submit"
                disabled={index === 0}
                aria-label={`Move "${lesson.title}" up`}
                className="rounded-lg border border-border px-2.5 py-1.5 text-sm text-ink transition-colors hover:border-forest/50 disabled:cursor-not-allowed disabled:opacity-40"
              >
                ↑
              </button>
            </form>
            <form action={moveLessonAction}>
              <input type="hidden" name="slug" value={slug} />
              <input type="hidden" name="lessonId" value={lesson.id} />
              <input type="hidden" name="direction" value="down" />
              <button
                type="submit"
                disabled={index === lessons.length - 1}
                aria-label={`Move "${lesson.title}" down`}
                className="rounded-lg border border-border px-2.5 py-1.5 text-sm text-ink transition-colors hover:border-forest/50 disabled:cursor-not-allowed disabled:opacity-40"
              >
                ↓
              </button>
            </form>
            <Link
              href={`/dashboard/courses/${slug}/lessons/${lesson.id}/edit`}
              className="rounded-lg border border-border px-3 py-1.5 text-sm font-medium text-ink transition-colors hover:border-forest/50"
            >
              Edit
            </Link>
            <form action={deleteLessonAction}>
              <input type="hidden" name="slug" value={slug} />
              <input type="hidden" name="lessonId" value={lesson.id} />
              <ConfirmSubmitButton
                confirmMessage={`Delete the lesson "${lesson.title}"? This cannot be undone.`}
              >
                Delete
              </ConfirmSubmitButton>
            </form>
          </div>
        </li>
      ))}
    </ol>
  );
}
