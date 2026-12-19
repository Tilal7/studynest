"use client";

import { MotionConfig } from "motion/react";
import type { ReactNode } from "react";

/**
 * Applies `prefers-reduced-motion` to every `motion.*` element in the tree
 * automatically (transform animations are skipped; opacity still
 * transitions) so individual components don't each need to check it.
 */
export function MotionProvider({ children }: { children: ReactNode }) {
  return <MotionConfig reducedMotion="user">{children}</MotionConfig>;
}
