import Link from "next/link";
import { Wordmark } from "@/components/ui/wordmark";
import { MobileNav } from "@/components/layout/mobile-nav";
import { AccountArea } from "@/components/layout/account-area";
import { getCurrentUser } from "@/server/auth/current-user";

const navLinks = [
  { href: "/?category=DEVELOPMENT", label: "Development" },
  { href: "/?category=DESIGN", label: "Design" },
  { href: "/?category=DATA_SCIENCE", label: "Data Science" },
  { href: "/?category=BUSINESS", label: "Business" },
];

export async function SiteHeader() {
  const user = await getCurrentUser();

  return (
    <header className="relative border-b border-border bg-canvas-raised">
      <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-4 px-6">
        <Link
          href="/"
          className="shrink-0 rounded-md focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-forest"
        >
          <Wordmark />
        </Link>

        <nav aria-label="Course categories" className="hidden gap-8 sm:flex">
          {navLinks.map((link) => (
            <Link
              key={link.href}
              href={link.href}
              className="font-medium text-ink-muted transition-colors hover:text-forest focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-forest"
            >
              {link.label}
            </Link>
          ))}
        </nav>

        <div className="hidden sm:flex">
          <AccountArea user={user} />
        </div>

        <MobileNav user={user} />
      </div>
    </header>
  );
}
