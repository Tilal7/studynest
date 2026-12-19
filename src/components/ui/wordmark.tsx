import { LogoMark } from "./logo-mark";
import { cn } from "@/lib/cn";

export function Wordmark({ className }: { className?: string }) {
  return (
    <span className={cn("inline-flex items-center gap-2 text-forest", className)}>
      <LogoMark className="h-7 w-7 shrink-0" />
      <span className="font-heading text-lg font-bold tracking-tight text-ink">
        StudyNest
      </span>
    </span>
  );
}
