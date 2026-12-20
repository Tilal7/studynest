import Link from "next/link";
import type { ReactNode } from "react";
import { LogoMark } from "@/components/ui/logo-mark";

export function AuthLayout({
  title,
  subtitle,
  children,
}: {
  title: string;
  subtitle: string;
  children: ReactNode;
}) {
  return (
    <div className="grid min-h-screen grid-cols-1 lg:grid-cols-2">
      <div className="hidden flex-col justify-between bg-forest px-12 py-10 text-canvas-raised lg:flex">
        <Link
          href="/"
          className="inline-flex items-center gap-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-canvas-raised"
        >
          <LogoMark className="h-8 w-8 text-canvas-raised" />
          <span className="font-heading text-lg font-bold">StudyNest</span>
        </Link>

        <div className="flex flex-col gap-5">
          <LogoMark className="h-16 w-16" style={{ color: "var(--color-amber)" }} />
          <p className="font-heading text-3xl font-bold leading-snug">
            Make room for what you want to learn.
          </p>
          <p className="max-w-sm text-canvas-raised/75">
            Structured courses, real progress tracking, and a focused place to come back
            to.
          </p>
        </div>

        <p className="text-sm text-canvas-raised/50">StudyNest</p>
      </div>

      <div className="flex flex-col justify-center px-6 py-12 sm:px-12 lg:px-16">
        <div className="mx-auto w-full max-w-sm">
          <Link
            href="/"
            className="mb-8 inline-flex items-center gap-2 lg:hidden focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-forest"
          >
            <LogoMark className="h-7 w-7 text-forest" />
            <span className="font-heading text-lg font-bold text-ink">StudyNest</span>
          </Link>
          <h1 className="font-heading text-2xl font-bold text-ink">{title}</h1>
          <p className="mt-2 text-ink-muted">{subtitle}</p>
          <div className="mt-8">{children}</div>
        </div>
      </div>
    </div>
  );
}
