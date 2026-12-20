import type { ReactNode } from "react";
import { SiteHeader } from "@/components/layout/site-header";
import { SiteFooter } from "@/components/layout/site-footer";

/**
 * Chrome shared by every page except /login and /register, which use
 * their own full-screen AuthLayout instead (see docs/DESIGN_SYSTEM.md).
 * SiteHeader reads the current session itself, so every page under
 * this group automatically gets accurate logged-in/out state.
 */
export default function SiteLayout({ children }: { children: ReactNode }) {
  return (
    <>
      <SiteHeader />
      <main className="flex-1">{children}</main>
      <SiteFooter />
    </>
  );
}
