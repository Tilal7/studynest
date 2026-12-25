import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { getCurrentUser, requireUser } from "@/server/auth/current-user";
import { getLessonForLearner } from "@/server/services/lesson-service";
import { ServiceError } from "@/lib/api/service-error";
import { ProgressBar } from "@/components/dashboard/progress-bar";
import { ProtectedContentGuard } from "@/components/auth/protected-content-guard";
import { FormError } from "@/components/auth/form-error";
import { cn } from "@/lib/cn";
import { setCompletionAction } from "./actions";
import { CompletionButton } from "./completion-button";

type RouteParams = {
  params: Promise<{ slug: string; lessonId: string }>;
  searchParams: Promise<{ error?: string }>;
};

export async function generateMetadata({ params }: RouteParams): Promise<Metadata> {
  const { slug, lessonId } = await params;
  const user = await getCurrentUser();
  try {
    const view = await getLessonForLearner(user, slug, lessonId);
    return { title: `${view.lesson.title} — ${view.course.title} — StudyNest` };
  } catch {
    return { title: "Lesson — StudyNest" };
  }
}

export const dynamic = "force-dynamic";

export default async function LessonPlayerPage({ params, searchParams }: RouteParams) {
  const { slug, lessonId } = await params;
  const { error: errorMessage } = await searchParams;
  const user = await requireUser();

  let view;
  try {
    view = await getLessonForLearner(user, slug, lessonId);
  } catch (error) {
    if (
      error instanceof ServiceError &&
      (error.code === "COURSE_NOT_FOUND" || error.code === "LESSON_NOT_FOUND")
    ) {
      notFound();
    }
    if (
      error instanceof ServiceError &&
      (error.code === "FORBIDDEN" || error.code === "NOT_ENROLLED")
    ) {
      redirect(`/courses/${slug}?error=${encodeURIComponent(error.message)}`);
    }
    throw error;
  }

  const {
    course,
    lesson,
    isPreview,
    curriculum,
    previousLessonId,
    nextLessonId,
    completedLessonCount,
    totalLessonCount,
    progress,
  } = view;

  const position = curriculum.findIndex((item) => item.id === lesson.id) + 1;
  const isLessonComplete =
    curriculum.find((item) => item.id === lesson.id)?.completed ?? false;
  const isCourseComplete = !isPreview && progress >= 100 && totalLessonCount > 0;

  return (
    <ProtectedContentGuard>
      <div className="mx-auto grid max-w-6xl grid-cols-1 gap-8 px-6 py-12 lg:grid-cols-[1fr_280px]">
        <div className="flex flex-col gap-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <Link
              href={`/courses/${course.slug}`}
              className="text-sm font-semibold text-forest hover:underline"
            >
              ← {course.title}
            </Link>
            <Link
              href="/dashboard/learning"
              className="text-sm text-ink-muted hover:underline"
            >
              My Learning
            </Link>
          </div>

          {isPreview && (
            <div
              role="status"
              className="rounded-lg border border-amber/40 bg-amber/10 px-4 py-3 text-sm font-medium text-amber-dark"
            >
              Preview mode — you&apos;re viewing this as the course owner or an
              administrator. Opening this lesson never creates a student completion
              record.
            </div>
          )}

          <FormError message={errorMessage} />

          <div>
            <span className="text-xs font-semibold uppercase tracking-wide text-ink-muted">
              Lesson {position} of {totalLessonCount}
            </span>
            <h1 className="mt-1 font-heading text-2xl font-bold text-ink sm:text-3xl">
              {lesson.title}
            </h1>
          </div>

          <VideoPlaceholder title={lesson.title} videoUrl={lesson.videoUrl} />

          <p className="whitespace-pre-line leading-relaxed text-ink">{lesson.content}</p>

          {!isPreview && (
            <form
              action={setCompletionAction}
              className="flex flex-wrap items-center gap-3"
            >
              <input type="hidden" name="slug" value={slug} />
              <input type="hidden" name="lessonId" value={lesson.id} />
              <input
                type="hidden"
                name="completed"
                value={(!isLessonComplete).toString()}
              />
              <CompletionButton completed={isLessonComplete} />
            </form>
          )}

          {isCourseComplete && (
            <div
              role="status"
              className="rounded-lg border border-forest/30 bg-forest/10 px-4 py-3 text-sm font-medium text-forest"
            >
              You&apos;ve completed this course! Revisit any lesson any time from the
              curriculum on the right.
            </div>
          )}

          <nav
            aria-label="Lesson navigation"
            className="flex items-center justify-between gap-3 border-t border-border pt-6"
          >
            {previousLessonId ? (
              <Link
                href={`/learn/${slug}/${previousLessonId}`}
                className="inline-flex items-center gap-1.5 rounded-lg border border-border px-4 py-2 text-sm font-semibold text-ink transition-colors hover:border-forest/40"
              >
                ← Previous
              </Link>
            ) : (
              <span />
            )}
            {nextLessonId ? (
              <Link
                href={`/learn/${slug}/${nextLessonId}`}
                className="inline-flex items-center gap-1.5 rounded-lg bg-forest px-4 py-2 text-sm font-semibold text-canvas-raised transition-colors hover:bg-forest-dark"
              >
                Next →
              </Link>
            ) : (
              <span />
            )}
          </nav>
        </div>

        <aside className="flex flex-col gap-4">
          {!isPreview && (
            <div className="rounded-xl border border-border bg-canvas-raised p-4">
              <ProgressBar value={progress} />
              <p className="mt-2 text-sm font-medium text-ink">
                {progress}% complete · {completedLessonCount}/{totalLessonCount} lessons
              </p>
            </div>
          )}
          <ol className="flex flex-col gap-1 rounded-xl border border-border bg-canvas-raised p-3">
            {curriculum.map((item) => (
              <li key={item.id}>
                <Link
                  href={`/learn/${slug}/${item.id}`}
                  aria-current={item.id === lesson.id ? "page" : undefined}
                  className={cn(
                    "flex items-center gap-2 rounded-lg px-3 py-2 text-sm transition-colors",
                    item.id === lesson.id
                      ? "bg-forest/10 font-semibold text-forest"
                      : "text-ink hover:bg-canvas",
                  )}
                >
                  <span
                    aria-hidden="true"
                    className={cn(
                      "flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[10px] font-bold",
                      item.completed
                        ? "bg-forest text-canvas-raised"
                        : "bg-border text-ink-muted",
                    )}
                  >
                    {item.completed ? "✓" : item.position}
                  </span>
                  <span className="truncate">{item.title}</span>
                </Link>
              </li>
            ))}
          </ol>
        </aside>
      </div>
    </ProtectedContentGuard>
  );
}

/**
 * A decorative, static placeholder - never a real `<video>`/`<iframe>`
 * embed. There is no licensed video content for this demo, and
 * rendering an instructor-supplied URL as an embed source (rather than
 * a plain outbound link) would accept arbitrary untrusted markup/URLs
 * into the page. If the lesson has a `videoUrl` (already restricted to
 * http/https by `lesson-schemas.ts`), it's offered only as an ordinary
 * link that opens in a new tab.
 */
function VideoPlaceholder({
  title,
  videoUrl,
}: {
  title: string;
  videoUrl: string | null;
}) {
  return (
    <div className="flex flex-col gap-2">
      <div className="flex aspect-video w-full items-center justify-center rounded-xl bg-gradient-to-br from-forest to-forest-dark text-canvas-raised">
        <div className="flex flex-col items-center gap-2 px-4 text-center">
          <span
            aria-hidden="true"
            className="flex h-14 w-14 items-center justify-center rounded-full bg-canvas-raised/20 text-2xl"
          >
            ▶
          </span>
          <span className="text-sm font-medium">{title}</span>
        </div>
      </div>
      {videoUrl && (
        <a
          href={videoUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="text-sm font-semibold text-forest hover:underline"
        >
          Open the linked video resource ↗
        </a>
      )}
    </div>
  );
}
