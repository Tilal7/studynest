import "dotenv/config";
import { PrismaBetterSqlite3 } from "@prisma/adapter-better-sqlite3";
import { PrismaClient, Role, Category, Level } from "@prisma/client";
import { normalizeEmail } from "../src/lib/auth/normalize-email";
import { hashPassword } from "../src/lib/auth/password";
import { isUniqueConstraintConflict } from "../src/lib/db/unique-constraint";

// Fictional dev-only credentials. Never used for anything beyond local
// development/evaluation - see docs/AUTH.md "Seeded test accounts" for
// the full, explicit list and the warning not to reuse these anywhere
// real.
const SEED_PASSWORD = "StudyNest123!";
const ADMIN_SEED_PASSWORD = "StudyNestAdmin123!";

const url = process.env.DATABASE_URL;
if (!url) {
  throw new Error("DATABASE_URL is not set. Copy .env.example to .env first.");
}

// This script seeds fictional accounts with publicly documented demo
// passwords (docs/AUTH.md §17), including an administrator. That's the
// intended, explicit purpose for local development and evaluation
// databases, but it must never run unnoticed against a real production
// database - refuse by default when NODE_ENV says this is production,
// unless the operator explicitly opts in.
if (
  process.env.NODE_ENV === "production" &&
  process.env.ALLOW_PRODUCTION_SEED !== "true"
) {
  throw new Error(
    "Refusing to run prisma/seed.ts with NODE_ENV=production: this seed data " +
      "includes fictional demo accounts with publicly documented passwords " +
      "(see docs/AUTH.md §17), including an administrator. This is intended " +
      "for local evaluation only. Set ALLOW_PRODUCTION_SEED=true if you " +
      "understand this and are certain this is not a real production database.",
  );
}

const prisma = new PrismaClient({ adapter: new PrismaBetterSqlite3({ url }) });

type InstructorSeed = {
  name: string;
  email: string;
};

type CourseSeed = {
  title: string;
  slug: string;
  description: string;
  category: Category;
  level: Level;
  priceCents: number;
  instructorEmail: string;
  lessons: { title: string; content: string; videoUrl?: string }[];
};

type StudentSeed = {
  name: string;
  email: string;
};

type EnrollmentSeed = {
  studentEmail: string;
  courseSlug: string;
  progress: number;
};

type AdminSeed = {
  name: string;
  email: string;
};

const instructors: InstructorSeed[] = [
  { name: "Hannah Whitfield", email: "hannah.whitfield@example.com" },
  { name: "Marcus Ferreira", email: "marcus.ferreira@example.com" },
];

// One fictional administrator for Day 2 role testing. Demo-only
// credential - never seeded with this password into a real production
// database (see docs/AUTH.md).
const admins: AdminSeed[] = [{ name: "Ava Sinclair", email: "admin@studynest.example" }];

const students: StudentSeed[] = [
  { name: "Olivia Bennett", email: "olivia.bennett@example.com" },
  { name: "Daniel Okafor", email: "daniel.okafor@example.com" },
  { name: "Priya Nair", email: "priya.nair@example.com" },
  { name: "Lucas Meyer", email: "lucas.meyer@example.com" },
  { name: "Sofia Castellano", email: "sofia.castellano@example.com" },
  { name: "Ethan Walsh", email: "ethan.walsh@example.com" },
];

const courses: CourseSeed[] = [
  {
    title: "Modern JavaScript Foundations",
    slug: "modern-javascript-foundations",
    description:
      "A practical grounding in the JavaScript language as it's actually written today: variables and scope, functions and closures, array and object methods, and the asynchronous patterns that show up in almost every real codebase.",
    category: Category.DEVELOPMENT,
    level: Level.BEGINNER,
    priceCents: 4900,
    instructorEmail: "hannah.whitfield@example.com",
    lessons: [
      {
        title: "Variables, Types and Scope",
        content:
          "Covers let/const, primitive vs reference types, and how block scope differs from function scope — the foundation everything else in the course builds on.",
      },
      {
        title: "Functions and Closures",
        content:
          "Function declarations vs expressions vs arrow functions, and how closures let a function remember the scope it was created in.",
      },
      {
        title: "Working with Arrays and Objects",
        content:
          "Destructuring, spread/rest syntax, and the array methods (map, filter, reduce) used to transform data without mutating it.",
      },
      {
        title: "Asynchronous JavaScript with Promises",
        content:
          "Why callbacks get unwieldy, how Promises model a future value, and how async/await reads like synchronous code while staying non-blocking.",
      },
      {
        title: "Modules and Tooling Basics",
        content:
          "ES module import/export syntax and a brief orientation to the bundlers and package managers that sit around it in a real project.",
      },
    ],
  },
  {
    title: "Building Responsive Interfaces",
    slug: "building-responsive-interfaces",
    description:
      "Layout techniques for interfaces that hold up from a phone screen to a large desktop monitor, using Flexbox and Grid together rather than reaching for one as a universal hammer.",
    category: Category.DEVELOPMENT,
    level: Level.INTERMEDIATE,
    priceCents: 5900,
    instructorEmail: "marcus.ferreira@example.com",
    lessons: [
      {
        title: "Flexbox Layout Fundamentals",
        content:
          "The flex container/item model, and when a one-dimensional layout is the right tool for a navigation bar or a card's internal structure.",
      },
      {
        title: "CSS Grid for Complex Layouts",
        content:
          "Two-dimensional layout with named grid areas, and why Grid is a better fit than Flexbox for whole-page composition.",
      },
      {
        title: "Responsive Breakpoints and Media Queries",
        content:
          "Choosing breakpoints based on content rather than specific devices, and writing media queries that don't fight the rest of the stylesheet.",
      },
      {
        title: "Accessible Navigation Patterns",
        content:
          "Building a mobile navigation menu that stays keyboard-operable and screen-reader friendly once it collapses behind a toggle.",
      },
    ],
  },
  {
    title: "The Principles of Visual Design",
    slug: "the-principles-of-visual-design",
    description:
      "The vocabulary and judgement behind interfaces that feel intentional: contrast and hierarchy, typographic rhythm, colour relationships, and how to critique a composition without just reacting to it.",
    category: Category.DESIGN,
    level: Level.BEGINNER,
    priceCents: 3900,
    instructorEmail: "marcus.ferreira@example.com",
    lessons: [
      {
        title: "Contrast, Balance and Hierarchy",
        content:
          "How size, weight and spacing tell a viewer what to look at first, second, and last — without a single word of copy changing.",
      },
      {
        title: "Typography Fundamentals",
        content:
          "Choosing and pairing typefaces, setting a type scale, and the line-height and measure decisions that make long text comfortable to read.",
      },
      {
        title: "Colour Theory for Interfaces",
        content:
          "Building a usable colour palette from a small set of base hues, and checking contrast ratios rather than eyeballing legibility.",
      },
      {
        title: "Grids and Composition",
        content:
          "Column grids as a structural tool, and how consistent spacing units keep a layout feeling coherent across different screens.",
      },
      {
        title: "Critiquing Your Own Work",
        content:
          "A repeatable process for stepping back from a design and identifying what isn't working before a client or user has to point it out.",
      },
    ],
  },
  {
    title: "Designing Better User Experiences",
    slug: "designing-better-user-experiences",
    description:
      "Moving from visual polish to genuine usability: understanding what users actually need, mapping the flows they take to get it, and testing whether a design holds up outside your own head.",
    category: Category.DESIGN,
    level: Level.INTERMEDIATE,
    priceCents: 6900,
    instructorEmail: "marcus.ferreira@example.com",
    lessons: [
      {
        title: "Understanding User Needs Through Research",
        content:
          "Lightweight interview and observation techniques for finding out what a user is actually trying to accomplish, rather than what they say they want.",
      },
      {
        title: "Mapping User Flows",
        content:
          "Turning a goal into a sequence of screens and decisions, and spotting the steps where users are most likely to drop off.",
      },
      {
        title: "Wireframing and Prototyping",
        content:
          "Working at the right fidelity for the question you're trying to answer — from paper sketches to clickable prototypes.",
      },
      {
        title: "Usability Testing Basics",
        content:
          "Running a small, structured usability session and turning what you observe into concrete design changes.",
      },
    ],
  },
  {
    title: "Python for Data Analysis",
    slug: "python-for-data-analysis",
    description:
      "Hands-on Python for working with real datasets: pandas DataFrames, cleaning messy data, and the grouping and aggregation operations behind most analysis work.",
    category: Category.DATA_SCIENCE,
    level: Level.BEGINNER,
    priceCents: 5400,
    instructorEmail: "hannah.whitfield@example.com",
    lessons: [
      {
        title: "Python Syntax Refresher for Data Work",
        content:
          "A fast refresher on the Python constructs (lists, dicts, comprehensions) that show up constantly once you start manipulating tabular data.",
      },
      {
        title: "Working with Pandas DataFrames",
        content:
          "Loading data into a DataFrame, selecting rows and columns, and the difference between a view and a copy — a common source of silent bugs.",
      },
      {
        title: "Cleaning and Transforming Datasets",
        content:
          "Handling missing values, fixing inconsistent types, and reshaping data into the structure your analysis actually needs.",
      },
      {
        title: "Grouping and Aggregating Data",
        content:
          "Using groupby to answer questions like 'average by category' without writing a manual loop over rows.",
      },
      {
        title: "Exporting and Sharing Results",
        content:
          "Getting cleaned, aggregated data out of a notebook and into a format — CSV, a simple report, a shared table — someone else can actually use.",
      },
    ],
  },
  {
    title: "Understanding Data Through Visualisation",
    slug: "understanding-data-through-visualisation",
    description:
      "Choosing and building the right chart for a question, with a focus on clarity over decoration — and assembling a handful of charts into a dashboard that tells a coherent story.",
    category: Category.DATA_SCIENCE,
    level: Level.ADVANCED,
    priceCents: 6400,
    instructorEmail: "hannah.whitfield@example.com",
    lessons: [
      {
        title: "Choosing the Right Chart for Your Data",
        content:
          "Matching a chart type to the question being asked — comparison, distribution, relationship or composition — instead of defaulting to a bar chart.",
      },
      {
        title: "Building Charts with Matplotlib",
        content:
          "Constructing clear, correctly-labelled charts programmatically, and the small formatting choices that most affect readability.",
      },
      {
        title: "Designing for Clarity, Not Decoration",
        content:
          "Cutting chart junk — unnecessary gridlines, 3D effects, excess colour — so the data itself carries the message.",
      },
      {
        title: "Telling a Story with a Dashboard",
        content:
          "Arranging multiple charts so they build a single argument, rather than just reporting every number that happens to be available.",
      },
    ],
  },
];

const enrollments: EnrollmentSeed[] = [
  {
    studentEmail: "olivia.bennett@example.com",
    courseSlug: "modern-javascript-foundations",
    progress: 80,
  },
  {
    studentEmail: "olivia.bennett@example.com",
    courseSlug: "python-for-data-analysis",
    progress: 20,
  },
  {
    studentEmail: "olivia.bennett@example.com",
    courseSlug: "designing-better-user-experiences",
    progress: 40,
  },
  {
    studentEmail: "daniel.okafor@example.com",
    courseSlug: "modern-javascript-foundations",
    progress: 100,
  },
  {
    studentEmail: "daniel.okafor@example.com",
    courseSlug: "building-responsive-interfaces",
    progress: 45,
  },
  {
    studentEmail: "daniel.okafor@example.com",
    courseSlug: "understanding-data-through-visualisation",
    progress: 15,
  },
  {
    studentEmail: "priya.nair@example.com",
    courseSlug: "the-principles-of-visual-design",
    progress: 60,
  },
  {
    studentEmail: "priya.nair@example.com",
    courseSlug: "designing-better-user-experiences",
    progress: 10,
  },
  {
    studentEmail: "priya.nair@example.com",
    courseSlug: "python-for-data-analysis",
    progress: 70,
  },
  {
    studentEmail: "lucas.meyer@example.com",
    courseSlug: "building-responsive-interfaces",
    progress: 30,
  },
  {
    studentEmail: "lucas.meyer@example.com",
    courseSlug: "python-for-data-analysis",
    progress: 75,
  },
  {
    studentEmail: "lucas.meyer@example.com",
    courseSlug: "the-principles-of-visual-design",
    progress: 100,
  },
  {
    studentEmail: "sofia.castellano@example.com",
    courseSlug: "designing-better-user-experiences",
    progress: 90,
  },
  {
    studentEmail: "sofia.castellano@example.com",
    courseSlug: "understanding-data-through-visualisation",
    progress: 5,
  },
  {
    studentEmail: "ethan.walsh@example.com",
    courseSlug: "understanding-data-through-visualisation",
    progress: 50,
  },
  {
    studentEmail: "ethan.walsh@example.com",
    courseSlug: "the-principles-of-visual-design",
    progress: 0,
  },
];

/**
 * Idempotently creates or refreshes one seeded user, without ever
 * overwriting an existing account's password hash or silently changing
 * its role. If `email` already belongs to a real account (e.g.
 * someone registered through /register with this exact seed email)
 * whose role doesn't match what the seed expects, the account is left
 * completely untouched rather than "fixed" - see docs/AUTH.md "Seeded
 * test accounts".
 */
async function upsertSeedUser(input: {
  name: string;
  email: string;
  role: Role;
  passwordHash: string;
}) {
  const email = normalizeEmail(input.email);
  const existing = await prisma.user.findUnique({ where: { email } });

  if (!existing) {
    return prisma.user.create({
      data: {
        name: input.name,
        email,
        passwordHash: input.passwordHash,
        role: input.role,
      },
    });
  }

  if (existing.role !== input.role) {
    console.warn(
      `Seed: ${email} already exists with role ${existing.role} (expected ${input.role} for this seed entry) - leaving the account untouched.`,
    );
    return existing;
  }

  // Role matches - safe to refresh the display name, but never the
  // password hash: if this is a real registered account, overwriting
  // its password would lock the real owner out.
  return prisma.user.update({ where: { email }, data: { name: input.name } });
}

/**
 * One-time synthetic completion backfill for a fictional seed
 * enrolment, guarded by a persistent `SeedFixtureInit` marker rather
 * than "this enrolment currently has zero completions" - the latter
 * would be unsafe, because a student (or a reviewer testing the unmark
 * flow) can legitimately clear every completion and return to 0%, and
 * that intentional state must survive a reseed untouched, not be
 * silently restored. See docs/DATABASE.md "Legacy progress migration".
 *
 * Deterministic and explicitly synthetic: marks the first
 * `round(legacyProgressPercent / 100 * lessonCount)` lessons (by
 * position) complete. This is a fixture-initialisation convenience for
 * the known, fictional demo dataset - never a claim of recovering real
 * historical activity - and only ever runs once per enrolment, ever.
 *
 * Atomic: the marker row is created FIRST, inside the same transaction
 * as the completion inserts. If the marker already exists, that create
 * throws immediately and the transaction (including any completion
 * inserts) rolls back entirely - there is no window where completions
 * are (re)written without the marker also being (re)written, or vice
 * versa.
 */
async function initializeFixtureCompletionsOnce(
  enrollmentId: string,
  courseId: string,
  legacyProgressPercent: number,
): Promise<void> {
  try {
    await prisma.$transaction(async (tx) => {
      await tx.seedFixtureInit.create({ data: { enrollmentId } });

      const lessons = await tx.lesson.findMany({
        where: { courseId },
        orderBy: { position: "asc" },
        select: { id: true },
      });
      if (lessons.length === 0) return;

      const completedCount = Math.min(
        lessons.length,
        Math.round((legacyProgressPercent / 100) * lessons.length),
      );
      for (const lesson of lessons.slice(0, completedCount)) {
        await tx.lessonCompletion.create({
          data: { enrollmentId, lessonId: lesson.id, courseId },
        });
      }
    });
  } catch (error) {
    if (isUniqueConstraintConflict(error, ["enrollmentId"])) {
      // Already initialised on an earlier seed run - possibly since
      // cleared entirely by the student/reviewer. Never touch it again.
      return;
    }
    throw error;
  }
}

async function main() {
  console.log("Seeding StudyNest…");

  const seedPasswordHash = await hashPassword(SEED_PASSWORD);
  const adminPasswordHash = await hashPassword(ADMIN_SEED_PASSWORD);

  const instructorRecords = new Map<string, string>();
  for (const instructor of instructors) {
    const user = await upsertSeedUser({
      name: instructor.name,
      email: instructor.email,
      role: Role.INSTRUCTOR,
      passwordHash: seedPasswordHash,
    });
    instructorRecords.set(normalizeEmail(instructor.email), user.id);
  }

  const studentRecords = new Map<string, string>();
  for (const student of students) {
    const user = await upsertSeedUser({
      name: student.name,
      email: student.email,
      role: Role.STUDENT,
      passwordHash: seedPasswordHash,
    });
    studentRecords.set(normalizeEmail(student.email), user.id);
  }

  for (const admin of admins) {
    await upsertSeedUser({
      name: admin.name,
      email: admin.email,
      role: Role.ADMIN,
      passwordHash: adminPasswordHash,
    });
  }

  const courseIds = new Map<string, string>();
  for (const course of courses) {
    const instructorId = instructorRecords.get(normalizeEmail(course.instructorEmail));
    if (!instructorId) {
      throw new Error(`Unknown instructor email in seed data: ${course.instructorEmail}`);
    }

    // Create-if-missing only, never update: once a Day 3 instructor can
    // edit a course's fields, lessons, or publication state through the
    // app, this seed fixture is no longer authoritative over it. An
    // existing row - however it's since been changed by the app - is
    // left completely untouched on every rerun, exactly like
    // `upsertSeedUser` already does for accounts. These six fixtures are
    // explicitly PUBLISHED on first creation (they were StudyNest's
    // original, always-public Day 1 catalogue) - see docs/DATABASE.md
    // "Publication state migration".
    const existingCourse = await prisma.course.findUnique({
      where: { slug: course.slug },
    });
    const isNewCourse = !existingCourse;
    const record =
      existingCourse ??
      (await prisma.course.create({
        data: {
          title: course.title,
          slug: course.slug,
          description: course.description,
          category: course.category,
          level: course.level,
          priceCents: course.priceCents,
          instructorId,
          status: "PUBLISHED",
          publishedAt: new Date(),
        },
      }));
    courseIds.set(course.slug, record.id);

    // Lessons are only ever seeded at the moment their course is first
    // created, never per-lesson-position on every rerun. Checking each
    // position individually (as an earlier version of this script did)
    // meant that if an instructor later deleted a seeded lesson, the
    // *next* reseed would recreate it at that same position - silently
    // undoing a real, intentional instructor action. Scoping lesson
    // creation to "this course is brand new" instead means an existing
    // course's lessons - whatever an instructor has since done to them,
    // including deleting one - are never touched again.
    if (isNewCourse) {
      for (const [index, lesson] of course.lessons.entries()) {
        await prisma.lesson.create({
          data: {
            title: lesson.title,
            content: lesson.content,
            videoUrl: lesson.videoUrl,
            position: index + 1,
            courseId: record.id,
          },
        });
      }
    }
  }

  // Same create-if-missing principle for enrolments: a student's real
  // progress on a seeded course is never reset back to the fixture
  // value on rerun. Only a genuinely new enrolment (student+course pair
  // that doesn't exist yet) is created.
  for (const enrollment of enrollments) {
    const studentId = studentRecords.get(normalizeEmail(enrollment.studentEmail));
    const courseId = courseIds.get(enrollment.courseSlug);
    if (!studentId || !courseId) {
      throw new Error(
        `Unknown student or course in enrollment seed data: ${enrollment.studentEmail} / ${enrollment.courseSlug}`,
      );
    }

    const existingEnrollment = await prisma.enrollment.findUnique({
      where: { studentId_courseId: { studentId, courseId } },
    });
    const enrollmentRecord =
      existingEnrollment ??
      (await prisma.enrollment.create({
        data: { studentId, courseId, progress: enrollment.progress },
      }));

    // Synthetic per-lesson completions for this fixture, exactly once
    // ever - see `initializeFixtureCompletionsOnce` for why "zero
    // completions right now" is never treated as "never initialised".
    await initializeFixtureCompletionsOnce(
      enrollmentRecord.id,
      courseId,
      enrollment.progress,
    );
  }

  const counts = {
    users: await prisma.user.count(),
    instructors: await prisma.user.count({ where: { role: Role.INSTRUCTOR } }),
    students: await prisma.user.count({ where: { role: Role.STUDENT } }),
    admins: await prisma.user.count({ where: { role: Role.ADMIN } }),
    courses: await prisma.course.count(),
    lessons: await prisma.lesson.count(),
    enrollments: await prisma.enrollment.count(),
    lessonCompletions: await prisma.lessonCompletion.count(),
    seedFixtureInits: await prisma.seedFixtureInit.count(),
  };

  console.log("Seed complete:", counts);
}

main()
  .catch((error) => {
    console.error("Seed failed:", error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
