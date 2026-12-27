import { Category, Level } from "@prisma/client";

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
  // Reuses the existing restrained palette (no new hue introduced) -
  // `--color-ink` is otherwise only used for body text, but as a muted,
  // near-charcoal accent it reads as a fourth distinct tone alongside
  // forest/amber-dark/slate without clashing with any of them.
  BUSINESS: {
    label: "Business",
    accent: "var(--color-ink)",
    accentSoft: "color-mix(in srgb, var(--color-ink) 10%, white)",
  },
};

export const levelLabel: Record<Level, string> = {
  BEGINNER: "Beginner",
  INTERMEDIATE: "Intermediate",
  ADVANCED: "Advanced",
};

/**
 * Derived from `categoryMeta`/`levelLabel` rather than hand-duplicated in
 * every form - adding a category here once (above) is enough for every
 * consumer (instructor create/edit forms, filters) to pick it up, instead
 * of needing a matching edit in each hardcoded options array.
 */
export const categoryOptions = Object.values(Category).map((value) => ({
  value,
  label: categoryMeta[value].label,
}));

export const levelOptions = Object.values(Level).map((value) => ({
  value,
  label: levelLabel[value],
}));
