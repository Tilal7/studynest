"use client";

import { useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import Link from "next/link";
import { logoutAction } from "@/server/auth/logout-action";
import { dashboardPathForRole } from "@/lib/auth/dashboard-path";
import type { SafeUser } from "@/types/user";

const links = [
  { href: "/", label: "All courses" },
  { href: "/?category=DEVELOPMENT", label: "Development" },
  { href: "/?category=DESIGN", label: "Design" },
  { href: "/?category=DATA_SCIENCE", label: "Data Science" },
  { href: "/?category=BUSINESS", label: "Business" },
];

export function MobileNav({ user }: { user: SafeUser | null }) {
  const [open, setOpen] = useState(false);

  return (
    <div className="sm:hidden">
      <button
        type="button"
        aria-expanded={open}
        aria-controls="mobile-nav-panel"
        onClick={() => setOpen((v) => !v)}
        className="flex h-10 w-10 items-center justify-center rounded-md border border-border text-ink transition-colors hover:bg-canvas-raised focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-forest"
      >
        <span className="sr-only">{open ? "Close menu" : "Open menu"}</span>
        <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" aria-hidden="true">
          {open ? (
            <path
              d="M6 6L18 18M18 6L6 18"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
            />
          ) : (
            <path
              d="M4 7H20M4 12H20M4 17H20"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
            />
          )}
        </svg>
      </button>

      <AnimatePresence>
        {open && (
          <motion.nav
            id="mobile-nav-panel"
            aria-label="Course categories"
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: "auto" }}
            exit={{ opacity: 0, height: 0 }}
            transition={{ duration: 0.2, ease: "easeOut" }}
            className="absolute inset-x-0 top-full overflow-hidden border-b border-border bg-canvas-raised shadow-sm"
          >
            <ul className="flex flex-col px-6 py-2">
              {links.map((link) => (
                <li key={link.href}>
                  <Link
                    href={link.href}
                    onClick={() => setOpen(false)}
                    className="block rounded-md px-2 py-3 font-medium text-ink transition-colors hover:text-forest focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-forest"
                  >
                    {link.label}
                  </Link>
                </li>
              ))}
            </ul>

            <div className="border-t border-border px-6 py-4">
              {user ? (
                <div className="flex flex-col gap-3">
                  <div className="leading-tight">
                    <p className="font-semibold text-ink">{user.name}</p>
                    <p className="text-sm text-ink-muted">
                      {user.role === "ADMIN"
                        ? "Administrator"
                        : user.role === "INSTRUCTOR"
                          ? "Instructor"
                          : "Student"}
                    </p>
                  </div>
                  <Link
                    href={
                      user.role === "ADMIN" ? "/admin" : dashboardPathForRole(user.role)
                    }
                    onClick={() => setOpen(false)}
                    className="rounded-lg bg-forest px-4 py-2.5 text-center font-semibold text-canvas-raised transition-colors hover:bg-forest-dark"
                  >
                    {user.role === "ADMIN" ? "Admin" : "Dashboard"}
                  </Link>
                  <form action={logoutAction}>
                    <button
                      type="submit"
                      className="w-full rounded-lg border border-border px-4 py-2.5 font-medium text-ink-muted transition-colors hover:border-forest hover:text-forest"
                    >
                      Sign out
                    </button>
                  </form>
                </div>
              ) : (
                <div className="flex flex-col gap-3">
                  <Link
                    href="/login"
                    onClick={() => setOpen(false)}
                    className="rounded-lg border border-border px-4 py-2.5 text-center font-medium text-ink transition-colors hover:border-forest hover:text-forest"
                  >
                    Sign in
                  </Link>
                  <Link
                    href="/register"
                    onClick={() => setOpen(false)}
                    className="rounded-lg bg-forest px-4 py-2.5 text-center font-semibold text-canvas-raised transition-colors hover:bg-forest-dark"
                  >
                    Create account
                  </Link>
                </div>
              )}
            </div>
          </motion.nav>
        )}
      </AnimatePresence>
    </div>
  );
}
