import type { Category, Level } from "@prisma/client";

export const categoryMeta: Record<
  Category,
  { label: string; accent: string; accentSoft: string }
> = {
  DEVELOPMENT: {
    label: "Development",
    accent: "var(--color-forest)",
    accentSoft: "color-mix(in srgb, var(--color-forest) 12%, white)",
  },
  DESIGN: {
    label: "Design",
    accent: "var(--color-amber-dark)",
    accentSoft: "color-mix(in srgb, var(--color-amber) 22%, white)",
  },
  DATA_SCIENCE: {
    label: "Data Science",
    accent: "var(--color-slate)",
    accentSoft: "color-mix(in srgb, var(--color-slate) 14%, white)",
  },
};

export const levelLabel: Record<Level, string> = {
  BEGINNER: "Beginner",
  INTERMEDIATE: "Intermediate",
  ADVANCED: "Advanced",
};
