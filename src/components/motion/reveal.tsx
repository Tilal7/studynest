"use client";

import { motion } from "motion/react";
import type { ReactNode } from "react";

/** Fades + lifts content into place on mount, staggered by index. Transform/opacity only. */
export function Reveal({ children, index = 0 }: { children: ReactNode; index?: number }) {
  return (
    <motion.div
      initial={{ opacity: 0, y: 14 }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true, margin: "-40px" }}
      transition={{ duration: 0.4, delay: Math.min(index, 6) * 0.06, ease: "easeOut" }}
    >
      {children}
    </motion.div>
  );
}
