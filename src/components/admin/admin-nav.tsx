import Link from "next/link";
import { cn } from "@/lib/cn";

const tabs = [
  { href: "/admin", label: "Overview" },
  { href: "/admin/users", label: "Users" },
  { href: "/admin/courses", label: "Courses" },
] as const;

/** Shared tab navigation across the three admin screens - every admin page renders this so moving between Overview/Users/Courses never requires going back to a dashboard home first. */
export function AdminNav({ current }: { current: "overview" | "users" | "courses" }) {
  const currentHref =
    current === "overview"
      ? "/admin"
      : current === "users"
        ? "/admin/users"
        : "/admin/courses";

  return (
    <nav aria-label="Administration" className="mb-8 flex gap-2 border-b border-border">
      {tabs.map((tab) => {
        const isActive = tab.href === currentHref;
        return (
          <Link
            key={tab.href}
            href={tab.href}
            aria-current={isActive ? "page" : undefined}
            className={cn(
              "border-b-2 px-4 py-3 text-sm font-semibold transition-colors",
              isActive
                ? "border-forest text-forest"
                : "border-transparent text-ink-muted hover:text-ink",
            )}
          >
            {tab.label}
          </Link>
        );
      })}
    </nav>
  );
}
