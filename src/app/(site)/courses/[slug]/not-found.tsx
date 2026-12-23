import Link from "next/link";

export default function CourseNotFound() {
  return (
    <div className="mx-auto flex max-w-2xl flex-col items-center px-6 py-24 text-center">
      <h1 className="font-heading text-3xl font-bold text-ink">Course not found</h1>
      <p className="mt-3 text-ink-muted">
        This course doesn&apos;t exist, or it isn&apos;t published yet.
      </p>
      <Link
        href="/"
        className="mt-8 inline-flex items-center justify-center rounded-lg bg-forest px-6 py-3 font-semibold text-canvas-raised transition-colors hover:bg-forest-dark"
      >
        Back to the catalogue
      </Link>
    </div>
  );
}
