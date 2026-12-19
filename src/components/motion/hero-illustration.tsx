"use client";

import { motion, useReducedMotion } from "motion/react";

/**
 * StudyNest's signature motion concept: three pages/leaves rise out of the
 * nest mark and settle into a gentle, independent float — "what you're
 * learning" taking shape and staying in motion. Freezes to a static
 * composition under prefers-reduced-motion.
 */
export function HeroIllustration() {
  const reduceMotion = useReducedMotion();

  const leaves = [
    { x: -46, y: -78, rotate: -14, fill: "var(--color-amber)", delay: 0.1 },
    { x: 8, y: -96, rotate: 4, fill: "var(--color-forest)", delay: 0.28 },
    { x: 54, y: -72, rotate: 16, fill: "var(--color-slate)", delay: 0.46 },
  ];

  return (
    <svg
      viewBox="70 60 200 200"
      className="h-full w-full"
      role="img"
      aria-label="Illustration of pages rising from a nest, representing growing knowledge"
    >
      {leaves.map((leaf, i) => (
        <motion.g
          key={i}
          initial={{ opacity: 0, y: reduceMotion ? 0 : 16, scale: 0.85 }}
          animate={
            reduceMotion
              ? { opacity: 1, y: 0, scale: 1 }
              : {
                  opacity: 1,
                  y: [16, 0, -6, 0],
                  scale: 1,
                }
          }
          transition={
            reduceMotion
              ? { duration: 0.4, delay: leaf.delay }
              : {
                  opacity: { duration: 0.5, delay: leaf.delay },
                  scale: { duration: 0.5, delay: leaf.delay },
                  y: {
                    duration: 4.5,
                    delay: leaf.delay,
                    repeat: Infinity,
                    repeatType: "mirror",
                    ease: "easeInOut",
                  },
                }
          }
          style={{ transformOrigin: "160px 220px" }}
        >
          <rect
            x={160 + leaf.x - 22}
            y={220 + leaf.y - 30}
            width="44"
            height="60"
            rx="8"
            fill={leaf.fill}
            transform={`rotate(${leaf.rotate} ${160 + leaf.x} ${220 + leaf.y})`}
          />
        </motion.g>
      ))}

      <motion.path
        d="M160 230C160 230 120 230 108 198C101 180 112 164 130 164"
        stroke="var(--color-forest)"
        strokeWidth="9"
        strokeLinecap="round"
        fill="none"
        initial={reduceMotion ? { pathLength: 1 } : { pathLength: 0 }}
        animate={{ pathLength: 1 }}
        transition={{ duration: reduceMotion ? 0 : 0.9, ease: "easeOut" }}
      />
      <motion.path
        d="M160 230C160 230 200 230 212 198C219 180 208 164 190 164"
        stroke="var(--color-forest)"
        strokeWidth="9"
        strokeLinecap="round"
        fill="none"
        initial={reduceMotion ? { pathLength: 1 } : { pathLength: 0 }}
        animate={{ pathLength: 1 }}
        transition={{ duration: reduceMotion ? 0 : 0.9, ease: "easeOut" }}
      />
    </svg>
  );
}
