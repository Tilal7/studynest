import Link from "next/link";
import { HeroIllustration } from "@/components/motion/hero-illustration";

export function Hero() {
  return (
    <section className="mx-auto grid max-w-6xl grid-cols-1 items-center gap-10 px-6 py-12 sm:py-16 lg:grid-cols-2 lg:gap-8 lg:py-20">
      <div className="flex flex-col gap-6">
        <span className="w-fit rounded-full border border-border bg-canvas-raised px-3 py-1 text-xs font-semibold uppercase tracking-wide text-slate">
          Development · Design · Data Science
        </span>
        <h1 className="font-heading text-4xl font-extrabold leading-[1.1] tracking-tight text-ink sm:text-5xl">
          Make room for what you want to learn.
        </h1>
        <p className="max-w-lg text-lg leading-relaxed text-ink-muted">
          StudyNest is a focused catalogue of courses taught by working practitioners —
          structured into lessons you can actually follow from first principles to a
          finished skill.
        </p>
        <div>
          <Link
            href="#catalogue"
            className="inline-flex items-center rounded-lg bg-forest px-6 py-3 font-semibold text-canvas-raised transition-colors hover:bg-forest-dark focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-forest"
          >
            Browse courses
          </Link>
        </div>
      </div>

      <div className="mx-auto h-64 w-64 sm:h-72 sm:w-72" aria-hidden="false">
        <HeroIllustration />
      </div>
    </section>
  );
}
