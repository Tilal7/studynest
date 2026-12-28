# StudyNest Design System

## Brand idea

"Make room for what you want to learn." StudyNest should read as a
focused, editorial learning product — closer to a well-made
publication than a SaaS dashboard. The mark (two cupped strokes
cradling a small rising sprout, `src/components/ui/logo-mark.tsx`)
combines "nest" and "growth" without resorting to a graduation cap.

## Color tokens

Defined in `src/app/globals.css`. Verified against WCAG contrast ratios
(see table below — computed directly, not estimated):

| Token                   | Hex       | Role                                                           |
| ----------------------- | --------- | -------------------------------------------------------------- |
| `--color-canvas`        | `#F1F4F2` | Page background                                                |
| `--color-canvas-raised` | `#FFFFFF` | Cards, header/footer surfaces                                  |
| `--color-forest`        | `#163D36` | Primary brand color: headings accents, buttons, links on hover |
| `--color-forest-dark`   | `#0E2822` | Button hover state                                             |
| `--color-amber`         | `#E7B85E` | Accent fill (backgrounds only — see contrast note)             |
| `--color-amber-dark`    | `#C89647` | Design-category accent text (passes contrast; see below)       |
| `--color-slate`         | `#657F9D` | Large-scale text, borders, Data Science category accent        |
| `--color-ink`           | `#192321` | Primary body text                                              |
| `--color-ink-muted`     | `#4A544F` | Secondary text                                                 |
| `--color-border`        | `#D8DDD8` | Hairlines, card borders                                        |
| `--color-error`         | `#9B2422` | Form validation errors, lockout messages (Day 2)               |
| `--color-error-soft`    | `#FBECEB` | Error banner background                                        |

### Contrast rules (measured, not assumed)

| Pair                                  | Ratio       | Usable for                                                                     |
| ------------------------------------- | ----------- | ------------------------------------------------------------------------------ |
| `ink` on `canvas`                     | 14.55:1     | Any text size                                                                  |
| `ink-muted` on `canvas`               | 7.10:1      | Any text size                                                                  |
| `forest` on `canvas`                  | 10.81:1     | Any text size                                                                  |
| `canvas-raised` on `forest`           | 11.97:1     | Button/badge text on a forest background                                       |
| `ink` on `amber`                      | 8.76:1      | Text on an amber background                                                    |
| `forest-dark` on `amber`              | 8.49:1      | Text on an amber background                                                    |
| `amber` on `canvas` / `canvas-raised` | **1.84:1**  | **Fails — never use amber as text color on a light background**                |
| `slate` on `canvas` / `canvas-raised` | 3.74–4.14:1 | Large text (≥18.66px bold / 24px regular) and non-text UI only — not body copy |
| `error` on `canvas` / `canvas-raised` | 7.10–7.87:1 | Any text size — used for validation/lockout messages                           |

This is why the "Design" category accent uses `--color-amber-dark`
(which passes contrast as text) rather than `--color-amber` itself, and
why `--color-slate` is reserved for the hero's large eyebrow label and
decorative/icon use, never for small paragraph text.

## Typography

- **Headings**: Manrope, loaded via `next/font/google` as a variable
  font (`--font-manrope`), weight 700–800 for display text.
- **Body**: DM Sans (`--font-dm-sans`), regular/medium weights.
- Both are self-hosted by Next.js's font optimisation (no external
  stylesheet request, no layout shift from a late-loading web font).

## Category-specific treatment

Rather than six visually identical cards, each `Category` gets its own
icon and accent color (`src/lib/category-meta.ts`,
`src/components/courses/category-icon.tsx`):

| Category     | Icon                   | Accent     |
| ------------ | ---------------------- | ---------- |
| Development  | Angle brackets (`</>`) | Forest     |
| Design       | Pen/nib                | Amber-dark |
| Data Science | Bar chart              | Slate      |

The accent appears in the card's icon badge and category label — a
consistent, legible system rather than random per-card coloring.

## Motion

- **Signature concept**: `src/components/motion/hero-illustration.tsx`
  — three "pages" rise out of the nest mark and settle into an
  independent, slow float, representing material taking shape. Built
  with transform (`y`, `scale`) and `pathLength` only — no layout
  thrashing.
- **Entrance**: `src/components/motion/reveal.tsx` fades + lifts course
  cards into view, staggered by index, triggered by `whileInView` so it
  fires once per card rather than replaying on every scroll.
- **Mobile nav**: `src/components/layout/mobile-nav.tsx` animates panel
  height/opacity on open/close.
- **Reduced motion**: `MotionConfig reducedMotion="user"`
  (`src/components/motion/motion-provider.tsx`) wraps the whole app;
  the hero illustration additionally checks `useReducedMotion()`
  directly since its loop is continuous rather than one-shot. The
  global CSS `prefers-reduced-motion` media query in `globals.css` is a
  second line of defence for anything outside the `motion` library.

## Authentication pages (Day 2)

`/login` and `/register` use a dedicated split layout
(`src/components/auth/auth-layout.tsx`) rather than the main site
chrome — an editorial, distraction-free composition rather than the
homepage's nav/footer:

- **Desktop**: a forest-green panel (the wordmark, the nest mark at
  amber, the brand tagline) alongside an uncluttered white form column.
- **Mobile**: single column, brand panel collapses to just the wordmark
  above the form.
- Shared, reusable form primitives (`src/components/auth/`): labelled
  text fields, a password field with an accessible show/hide toggle,
  a role selector styled as two cards rather than a native `<select>`,
  a form-level error banner, and a submit button with a pending state
  that disables re-submission.

## Dashboards (Day 2)

`DashboardShell` (`src/components/dashboard/dashboard-shell.tsx`)
extends the same system rather than introducing a generic admin-panel
look: the same typography scale, card style, and category colors as
the homepage catalogue. Each dashboard's empty state (no enrolments, no
courses) matches the catalogue's own empty-filter-result styling for
visual consistency. `ProgressBar`
(`src/components/dashboard/progress-bar.tsx`) animates its fill width
on mount (`motion`, transform-only) rather than appearing instantly.

## Course management and public course page (Day 3)

Extends the Day 2 dashboard system rather than introducing a second
visual language:

- **Status badges** (`CourseStatusBadge`) use the existing amber/forest
  palette - amber-dark for Draft, forest for Published - the same
  semantic pairing the catalogue already uses for category accents, so
  "draft" reads as a state, not a warning.
- **Course editor** (`/dashboard/courses/[slug]/edit`) follows the
  brief's suggested structure (details, curriculum, publication,
  destructive actions) as stacked sections rather than tabs - fewer
  moving parts, and every section is reachable by scrolling rather than
  hidden behind client-side tab state.
- **Lesson reordering** uses explicit Move Up/Move Down buttons, not a
  drag-and-drop library: reliable keyboard- and screen-reader-operable
  ordering controls over an interaction effect, per
  `docs/DEVELOPMENT.md`'s stated preference for this project.
- **Delete confirmation** (`ConfirmSubmitButton`) uses the browser's
  native `confirm()` rather than a custom modal - keyboard-operable and
  announced by assistive tech without spending the Day 3 time budget on
  bespoke dialog focus-trapping.
- **Public course page** (`/courses/[slug]`) reuses the homepage's
  category icon/accent system and card typography scale directly, so a
  course looks like the same product whether it's seen on the catalogue
  or its own page.

## Student dashboard and lesson player (Day 4)

Also extends the existing system rather than introducing a dashboard
template:

- **Progress** always renders through the one shared `ProgressBar`
  component (Day 2) - its Motion width transition (`duration: 0.6`)
  is what makes marking a lesson complete feel like an update, not a
  page reload, even though the underlying request is a plain Server
  Action round trip. It already respects `prefers-reduced-motion`
  through Motion's own defaults.
- **Enrol → Continue Learning** is a label/target change on the same
  button position, not a layout shift - the course-detail page's
  enrolment panel swaps content in place so the page doesn't jump the
  instant the student enrols.
- **Curriculum tick-marks** (course page and player sidebar) reuse the
  same small circular badge shape as the existing lesson-position
  numbering, just filled forest-green with a check glyph when
  complete - a state change expressed through the existing visual
  vocabulary, not a new icon set.
- **Video placeholder** is a static forest-gradient panel with a play
  glyph and the lesson title - deliberately inert (no real video, no
  embedded third-party player) per the brief's explicit instruction
  not to use real/copyrighted video or unnecessary external video
  dependencies.
- **Preview mode** (instructor/admin viewing a lesson without an
  enrolment) uses the same amber banner treatment as the Day 3 draft
  banner - amber already means "you're seeing something other students
  don't" in this system, so reusing it for preview mode is consistent
  rather than introducing a third status colour.
- **Empty states** (new student, lesson-less course) follow the Day 2
  dashboard empty-state pattern exactly: a short explanation plus one
  clear action, never a dead end.

## Catalogue discovery (Day 5)

- **Fourth category colour.** `BUSINESS` reuses `--color-ink` (already
  in the palette as the body-text colour) as a muted, near-charcoal
  accent - a fourth tonal colour alongside forest/amber-dark/slate
  without introducing a new hue to the system. Its icon is a simple
  briefcase outline, drawn in the same two-colour-stroke style as the
  other three category icons.
- **Search, filters and sort sit in one toolbar row** above the result
  grid - a single visual "controls" band, distinct from the results
  below it, rather than scattered controls competing with the hero.
- **Active-filter chips** reuse the existing pill shape (first seen in
  the Day 1-4 category/level pills) with a small ×, so "what's
  currently filtered" reads as a natural extension of a pattern that
  already existed, not a new UI language.
- **The result count and a small "Updating results…" pending indicator**
  sit directly under the controls, in the same place, so the one
  region a user is already looking at while adjusting a filter is also
  where feedback appears - no indicator placed somewhere the user has
  to go looking for it.
- **Pagination** uses the same pill-button visual language as the
  active-filter chips and the Day 3 lesson Move Up/Down controls -
  plain, labelled buttons/links, not an icon-only control a reviewer
  would have to guess at.
- **No layout jump on filter/search/sort changes**: `router.push` is
  called with `{ scroll: false }` for every discovery-state change
  (search, filter, sort, pagination), so adjusting a filter never
  yanks the viewport back to the hero.

## Course covers and administration (Day 6)

- **Cover frame**: a consistent 16:9 (`aspect-video`) frame with
  `object-cover` everywhere a course appears - catalogue cards, course
  detail, student/instructor dashboards, the admin table. An uploaded
  image's own aspect ratio is cropped to fit this frame rather than
  distorted or left inconsistent card-to-card.
- **Branded placeholder, not a generic grey box**: a course with no
  cover shows the same category-tinted background
  (`categoryMeta[category].accentSoft`) and outline icon used
  throughout the existing category system, so the fourth (Business)
  category introduced in Day 5 and the new placeholder read as part of
  one coherent system, not a bolted-on addition.
- **Admin tables reuse existing primitives**: `CourseStatusBadge`,
  `categoryMeta`, `CategoryIcon`, and `ConfirmSubmitButton` are the same
  components the instructor dashboard already uses - the admin
  workspace is a restrained, data-dense extension of the existing
  visual language, not a new "admin dashboard template" aesthetic. No
  gradients, decorative stat cards, or fabricated charts were added;
  every number shown is a real, live database count.
- **Motion stays purposeful and respects `prefers-reduced-motion`**: the
  cover-upload preview appears immediately on file selection with no
  animation that could obscure a validation error; role-change and
  publish/unpublish feedback is a plain inline status message
  (`role="status"`/`role="alert"`, `aria-live="polite"`), consistent
  with every other async-feedback pattern already established in this
  app (form errors, enrolment confirmation).

## Layout and spacing

- Content is constrained to a `max-w-6xl` container with `px-6`
  horizontal padding, consistent across hero, catalogue, header and
  footer.
- Card grid: 1 column on mobile, 2 on `sm:`, 3 on `lg:` — chosen so a
  card never gets uncomfortably wide on a single-column tablet view.
- Spacing scale follows Tailwind's default scale rather than inventing
  arbitrary pixel values, to keep vertical rhythm consistent.
