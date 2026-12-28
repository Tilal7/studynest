import "dotenv/config";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { PrismaBetterSqlite3 } from "@prisma/adapter-better-sqlite3";
import { PrismaClient, Role, Category, Level } from "@prisma/client";
import { normalizeEmail } from "../src/lib/auth/normalize-email";
import { hashPassword } from "../src/lib/auth/password";
import { isUniqueConstraintConflict } from "../src/lib/db/unique-constraint";
import { processUploadedCoverImage } from "../src/server/media/image-processing";
import { writeCoverFile } from "../src/server/media/cover-storage";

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
  /**
   * Filename (under prisma/fixtures/course-covers/) of an approved
   * sample cover to install for this course - ONLY ever applied at the
   * moment this course is first created (same create-if-missing gate as
   * every other seed field), never on a later reseed. An instructor
   * replacing or removing this cover afterwards is a real, permanent
   * edit that no reseed ever reverts - see docs/UPLOADS.md "Sample
   * image initialisation."
   */
  coverFixture?: string;
};

const COVER_FIXTURES_DIR = path.resolve(__dirname, "fixtures", "course-covers");

/** Processes an approved sample fixture through the exact same validation/re-encoding pipeline a real upload uses, then writes it to real cover storage - never a disconnected image the app itself never actually serves. */
async function installCoverFixture(
  fixtureFileName: string,
): Promise<{ coverKey: string; coverWidth: number; coverHeight: number }> {
  const raw = await readFile(path.join(COVER_FIXTURES_DIR, fixtureFileName));
  const processed = await processUploadedCoverImage(raw);
  const coverKey = await writeCoverFile(processed.buffer);
  return { coverKey, coverWidth: processed.width, coverHeight: processed.height };
}

// Day 5: every course fixture gets a deterministic `createdAt`, assigned
// below from each entry's position in the `courses` array (earliest
// entry = earliest date), purely so "newest first" sorting is
// reproducible and testable on a fresh install. This ONLY ever takes
// effect at the moment a course is first created (see the
// create-if-missing gate in `main()`) - an already-existing course's
// real historical `createdAt` is never touched or overwritten by a
// reseed, so this is safe to add retroactively without "rewriting
// existing course timestamps" as the brief requires.
const SEED_COURSE_EPOCH = new Date("2026-01-01T00:00:00.000Z");
const ONE_DAY_MS = 24 * 60 * 60 * 1000;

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
    coverFixture: "development.webp",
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
    coverFixture: "design.webp",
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
    coverFixture: "data-science.webp",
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
  // --- Day 5: catalogue expansion (15 new courses, 6 above preserved
  // unchanged) - see docs/DATABASE.md "Day 5 catalogue expansion" for
  // the deliberate price-tie, free-course and search-keyword design.
  {
    title: "TypeScript for Modern Applications",
    slug: "typescript-for-modern-applications",
    description:
      "Adding real type safety to a JavaScript codebase without fighting the compiler: interfaces, generics, union types, and the gradual-adoption strategies that work on an existing project.",
    category: Category.DEVELOPMENT,
    level: Level.INTERMEDIATE,
    priceCents: 5900,
    instructorEmail: "hannah.whitfield@example.com",
    lessons: [
      {
        title: "Why Types, and What They Actually Catch",
        content:
          "The category of bugs static types catch before runtime, and the category they deliberately don't - setting realistic expectations before writing a single interface.",
      },
      {
        title: "Interfaces, Unions and Narrowing",
        content:
          "Describing shapes of data with interfaces and union types, and narrowing a union down to a specific case with type guards.",
      },
      {
        title: "Generics Without the Mystery",
        content:
          "Writing a generic function or type by starting from a concrete, duplicated version and extracting what varies - not by memorising angle-bracket syntax.",
      },
      {
        title: "Adopting TypeScript in an Existing Project",
        content:
          "Enabling strict mode incrementally, using `any` as a deliberate escape hatch rather than a default, and converting files gradually without a disruptive rewrite.",
      },
    ],
  },
  {
    title: "Next.js Application Development",
    slug: "nextjs-application-development",
    description:
      "Building a full application with Next.js's App Router: file-based routing, Server and Client Components, data fetching patterns, and the deployment model behind them.",
    category: Category.DEVELOPMENT,
    level: Level.INTERMEDIATE,
    priceCents: 6900,
    instructorEmail: "marcus.ferreira@example.com",
    lessons: [
      {
        title: "File-Based Routing and Layouts",
        content:
          "How folders and special files (page, layout, loading) compose into routes, and when a nested layout is the right tool versus a shared component.",
      },
      {
        title: "Server Components vs Client Components",
        content:
          "What actually runs where, why the split exists, and the practical rule of thumb for deciding which one a given piece of UI needs.",
      },
      {
        title: "Data Fetching and Caching Patterns",
        content:
          "Fetching data directly in a Server Component, revalidation strategies, and the tradeoffs versus a traditional client-side data-fetching library.",
      },
      {
        title: "Deploying a Next.js Application",
        content:
          "What a production build actually produces, environment configuration across environments, and the checklist before a first real deployment.",
      },
    ],
  },
  {
    title: "Advanced React Patterns",
    slug: "advanced-react-patterns",
    description:
      "Composition patterns for React components that stay maintainable as an application grows: render props, compound components, custom hooks, and when context is - and isn't - the right tool.",
    category: Category.DEVELOPMENT,
    level: Level.ADVANCED,
    priceCents: 7400,
    instructorEmail: "hannah.whitfield@example.com",
    lessons: [
      {
        title: "Compound Components",
        content:
          "Building a set of components that share implicit state through context, giving the consumer flexible composition without prop-drilling every option through.",
      },
      {
        title: "Custom Hooks for Shared Logic",
        content:
          "Extracting duplicated stateful logic into a custom hook, and the naming/return-shape conventions that make one pleasant to actually reuse.",
      },
      {
        title: "Context Without the Performance Trap",
        content:
          "Why a single large context causes unnecessary re-renders, and splitting state into smaller, purpose-specific providers instead.",
      },
      {
        title: "Choosing Between Patterns",
        content:
          "A practical decision process for picking the simplest pattern that solves the actual problem, rather than reaching for the most sophisticated one available.",
      },
    ],
  },
  {
    title: "REST API Engineering",
    slug: "rest-api-engineering",
    description:
      "Designing and building HTTP APIs that are predictable to work against: resource modelling, status codes, pagination, versioning, and testing endpoints with Postman and automated requests.",
    category: Category.DEVELOPMENT,
    level: Level.BEGINNER,
    priceCents: 4900,
    instructorEmail: "marcus.ferreira@example.com",
    lessons: [
      {
        title: "Modelling Resources and Routes",
        content:
          "Turning a feature into a set of resources and nested routes, and the naming conventions that keep an API predictable to a new consumer.",
      },
      {
        title: "Status Codes and Error Shapes",
        content:
          "Choosing the right status code for a given outcome, and designing one consistent error response shape instead of a different one per endpoint.",
      },
      {
        title: "Pagination and Filtering Conventions",
        content:
          "Offset and cursor-based pagination compared, and query-parameter conventions for filtering a collection endpoint predictably.",
      },
      {
        title: "Testing Endpoints with Postman",
        content:
          "Building a request collection in Postman, scripting basic assertions, and the difference between exploratory testing and an automated test suite.",
      },
    ],
  },
  {
    title: "Design Systems Fundamentals",
    slug: "design-systems-fundamentals",
    description:
      "Building a design system that a team actually adopts: tokens, component libraries, and documentation practices, with hands-on component construction in Figma before anything is handed to engineering.",
    category: Category.DESIGN,
    level: Level.INTERMEDIATE,
    priceCents: 5400,
    instructorEmail: "marcus.ferreira@example.com",
    lessons: [
      {
        title: "Design Tokens as a Single Source of Truth",
        content:
          "Defining colour, spacing and type tokens once and referencing them everywhere, so a brand update is a token change, not a hundred manual edits.",
      },
      {
        title: "Building Reusable Components in Figma",
        content:
          "Constructing a component with variants and auto-layout in Figma so it behaves predictably when reused across many screens.",
      },
      {
        title: "Documentation That Gets Read",
        content:
          "Writing usage guidance a busy engineer will actually open - when to use a component, when not to, and the states it must support.",
      },
      {
        title: "Getting a Design System Adopted",
        content:
          "The rollout and governance practices that determine whether a design system is actually used, versus quietly abandoned after launch.",
      },
    ],
  },
  {
    title: "User Experience Research",
    slug: "user-experience-research",
    description:
      "Practical, low-cost research methods for understanding what users actually need: interview techniques, usability testing, and turning qualitative findings into decisions a team can act on.",
    category: Category.DESIGN,
    level: Level.BEGINNER,
    priceCents: 0,
    instructorEmail: "hannah.whitfield@example.com",
    lessons: [
      {
        title: "Choosing the Right Research Method",
        content:
          "Matching a research question to a method - generative interviews, usability testing, or a survey - instead of defaulting to whichever is fastest to run.",
      },
      {
        title: "Running an Effective User Interview",
        content:
          "Asking open questions that surface what someone actually does, rather than leading ones that just confirm what you already believed.",
      },
      {
        title: "Synthesising Findings into Themes",
        content:
          "Turning a stack of interview notes into a small number of clear, defensible themes a design team can actually act on.",
      },
      {
        title: "Presenting Research to Stakeholders",
        content:
          "Framing findings around decisions that need to be made, so research changes what the team builds rather than sitting in a report nobody opens.",
      },
    ],
  },
  {
    title: "Responsive Web Design for Designers",
    slug: "responsive-web-design-for-designers",
    description:
      "A designer's grounding in how responsive layouts actually behave in a browser, so handoff files account for real breakpoints, content reflow, and touch targets instead of a single fixed frame.",
    category: Category.DESIGN,
    level: Level.BEGINNER,
    priceCents: 3900,
    instructorEmail: "marcus.ferreira@example.com",
    lessons: [
      {
        title: "How Browsers Actually Reflow Content",
        content:
          "A designer-facing mental model for how text wraps, images scale, and layout containers resize - the behaviour a single static frame can't show.",
      },
      {
        title: "Designing for Real Breakpoints",
        content:
          "Choosing breakpoints based on where a layout actually breaks, and designing the in-between states, not just the three named sizes.",
      },
      {
        title: "Touch Targets and Mobile Ergonomics",
        content:
          "Minimum tappable sizes, thumb-reachable zones, and the small spacing decisions that make a mobile layout comfortable rather than merely functional.",
      },
      {
        title: "Handoff That Survives Implementation",
        content:
          "Annotating a design file so an engineer knows what should scale, wrap, or hide at each size - without needing to guess.",
      },
    ],
  },
  {
    title: "Applied Data Visualisation with Python",
    slug: "applied-data-visualisation-with-python",
    description:
      "Hands-on charting with Python's visualisation libraries, picking up where a first pandas course leaves off: multi-panel figures, annotation, and preparing a chart for publication rather than just exploration.",
    category: Category.DATA_SCIENCE,
    level: Level.INTERMEDIATE,
    priceCents: 5900,
    instructorEmail: "hannah.whitfield@example.com",
    lessons: [
      {
        title: "From Exploratory to Publication-Ready Charts",
        content:
          "The extra labelling, sizing and annotation work that separates a quick exploratory plot from one ready to share outside your own notebook.",
      },
      {
        title: "Multi-Panel Figures",
        content:
          "Laying out several related charts as one coherent figure, and keeping shared axes and legends consistent across panels.",
      },
      {
        title: "Annotating Charts for Clarity",
        content:
          "Adding callouts, reference lines and direct labelling so a reader doesn't need a legend to understand the single most important point.",
      },
      {
        title: "Exporting for Different Mediums",
        content:
          "Resolution, colour and sizing considerations when the same chart needs to work on a slide, in a printed report, and on the web.",
      },
    ],
  },
  {
    title: "Machine Learning with Python",
    slug: "machine-learning-with-python",
    description:
      "A first practical pass at supervised machine learning using Python's standard tooling: training a model, evaluating it honestly, and recognising the most common ways a model quietly fails.",
    category: Category.DATA_SCIENCE,
    level: Level.ADVANCED,
    priceCents: 8900,
    instructorEmail: "marcus.ferreira@example.com",
    lessons: [
      {
        title: "Framing a Problem as Supervised Learning",
        content:
          "Recognising when a question is actually a classification or regression problem, and what labelled data it would require.",
      },
      {
        title: "Training and Evaluating a First Model",
        content:
          "Splitting data honestly, training a baseline model, and reading evaluation metrics for what they actually mean rather than chasing one number.",
      },
      {
        title: "Overfitting and How to Spot It",
        content:
          "The gap between training and validation performance as the primary signal of overfitting, and practical ways to reduce it.",
      },
      {
        title: "Common Ways Models Fail Quietly",
        content:
          "Data leakage, biased training data, and distribution shift - failure modes that don't throw an error but quietly produce an untrustworthy model.",
      },
    ],
  },
  {
    title: "SQL for Data Analytics",
    slug: "sql-for-data-analytics",
    description:
      "Writing the SQL queries that power most real analytics work: joins across multiple tables, window functions, and the query-structuring habits that keep a long query readable.",
    category: Category.DATA_SCIENCE,
    level: Level.BEGINNER,
    priceCents: 0,
    instructorEmail: "hannah.whitfield@example.com",
    lessons: [
      {
        title: "SELECT, WHERE and Aggregation Basics",
        content:
          "Filtering and aggregating a single table confidently before moving on to queries that span several.",
      },
      {
        title: "Joins Across Multiple Tables",
        content:
          "Inner, left and the occasional full join - and a mental model for which rows survive each one, not just the syntax.",
      },
      {
        title: "Window Functions for Running Totals and Rankings",
        content:
          "Computing a running total or a rank within a group without collapsing the result down to one row per group.",
      },
      {
        title: "Writing Queries a Teammate Can Read",
        content:
          "Formatting, common table expressions, and naming conventions that keep a 40-line query reviewable six months later.",
      },
    ],
  },
  {
    title: "Business Strategy Fundamentals",
    slug: "business-strategy-fundamentals",
    description:
      "Core frameworks for thinking clearly about competitive position and growth: market analysis, differentiation, and the common strategic mistakes that look reasonable in isolation.",
    category: Category.BUSINESS,
    level: Level.BEGINNER,
    priceCents: 4400,
    instructorEmail: "marcus.ferreira@example.com",
    coverFixture: "business.webp",
    lessons: [
      {
        title: "Analysing a Competitive Market",
        content:
          "A structured way to map competitors, substitutes and the actual basis of competition in a market, rather than listing rivals informally.",
      },
      {
        title: "Differentiation That Actually Matters to Customers",
        content:
          "Distinguishing a genuine point of differentiation from an internal talking point that customers never factor into their decision.",
      },
      {
        title: "Growth Strategy Tradeoffs",
        content:
          "The real tradeoffs between pursuing new customers, new markets, and deeper penetration of an existing one.",
      },
      {
        title: "Strategic Mistakes That Look Reasonable",
        content:
          "Common failure patterns - chasing every competitor's feature, expanding too early - that each seem sensible individually but compound into drift.",
      },
    ],
  },
  {
    title: "Agile Project Management",
    slug: "agile-project-management",
    description:
      "Running a software or product team's day-to-day work with Scrum and Kanban: sprint planning, backlog management, and recognising when a ceremony has stopped earning its time slot.",
    category: Category.BUSINESS,
    level: Level.INTERMEDIATE,
    priceCents: 5400,
    instructorEmail: "hannah.whitfield@example.com",
    lessons: [
      {
        title: "Scrum Roles and Ceremonies",
        content:
          "What each Scrum role is actually responsible for, and the purpose behind each ceremony - not just the meeting-calendar mechanics.",
      },
      {
        title: "Kanban as an Alternative Flow Model",
        content:
          "Work-in-progress limits and continuous flow as a different way to manage a team's work, and when it fits better than fixed-length sprints.",
      },
      {
        title: "Backlog Management and Prioritisation",
        content:
          "Keeping a backlog groomed and prioritised so sprint planning is a quick confirmation, not a two-hour negotiation.",
      },
      {
        title: "Recognising a Ceremony That Isn't Working",
        content:
          "Signs that a standup, retro or planning meeting has become ritual rather than useful, and how to change or retire it.",
      },
    ],
  },
  {
    title: "Digital Marketing Analytics",
    slug: "digital-marketing-analytics",
    description:
      "Measuring what digital marketing spend actually produces: attribution models, campaign dashboards, and separating a genuinely effective channel from one that merely looks active.",
    category: Category.BUSINESS,
    level: Level.INTERMEDIATE,
    priceCents: 6400,
    instructorEmail: "marcus.ferreira@example.com",
    lessons: [
      {
        title: "Attribution Models Compared",
        content:
          "Last-click, first-click and multi-touch attribution, and why the model you choose can completely change which channel looks best.",
      },
      {
        title: "Building a Campaign Dashboard",
        content:
          "Choosing the handful of metrics that actually drive decisions, instead of a dashboard with every number the platform happens to export.",
      },
      {
        title: "Separating Activity from Effectiveness",
        content:
          "Why impressions and clicks can rise while actual business outcomes stay flat, and the metrics that catch that gap.",
      },
      {
        title: "Reporting Results to Non-Marketers",
        content:
          "Translating campaign performance into the terms a budget-holder actually cares about, without marketing jargon doing the explaining for you.",
      },
    ],
  },
  {
    title: "Statistical Thinking for Decision Makers",
    slug: "statistical-thinking-for-decision-makers",
    description:
      "Reasoning carefully about data without a heavy statistics background: understanding uncertainty, spotting misleading averages, and asking the right question before trusting a number.",
    category: Category.BUSINESS,
    level: Level.ADVANCED,
    priceCents: 7900,
    instructorEmail: "hannah.whitfield@example.com",
    lessons: [
      {
        title: "Averages That Hide the Real Story",
        content:
          "How a single average can conceal a bimodal distribution or a few extreme outliers, and the questions that uncover what it's hiding.",
      },
      {
        title: "Correlation, Causation and Confounders",
        content:
          "Why a correlated pair of metrics often shares a hidden third cause, and a practical checklist before acting on a correlation.",
      },
      {
        title: "Understanding Uncertainty in a Forecast",
        content:
          "Reading a confidence interval or forecast range as genuine uncertainty, not as a hedge the analyst is making to avoid commitment.",
      },
      {
        title: "Asking the Right Question Before Trusting a Number",
        content:
          "A short checklist - sample size, selection bias, measurement method - to run before a number drives a real decision.",
      },
    ],
  },
  {
    title: "Customer-Centric Branding",
    slug: "customer-centric-branding",
    description:
      "Building a brand identity from actual customer perception rather than internal preference: positioning, voice, and testing whether a brand update genuinely lands with the audience it targets.",
    category: Category.BUSINESS,
    level: Level.BEGINNER,
    priceCents: 0,
    instructorEmail: "marcus.ferreira@example.com",
    lessons: [
      {
        title: "Positioning Around a Real Customer Need",
        content:
          "Starting brand positioning from what a specific customer actually needs and believes, rather than from what the founding team finds compelling.",
      },
      {
        title: "Finding a Distinct Brand Voice",
        content:
          "Developing a voice that's recognisable across channels, and the common trap of a voice so generic it could belong to any competitor.",
      },
      {
        title: "Visual Identity Consistency",
        content:
          "Keeping a brand's visual identity consistent across touchpoints without a rigid style guide that nobody actually follows.",
      },
      {
        title: "Testing Whether a Brand Update Lands",
        content:
          "Lightweight ways to check whether a repositioning or redesign actually changes customer perception, rather than assuming it must have worked.",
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
  for (const [courseIndex, course] of courses.entries()) {
    const instructorId = instructorRecords.get(normalizeEmail(course.instructorEmail));
    if (!instructorId) {
      throw new Error(`Unknown instructor email in seed data: ${course.instructorEmail}`);
    }
    const deterministicCreatedAt = new Date(
      SEED_COURSE_EPOCH.getTime() + courseIndex * ONE_DAY_MS,
    );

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
          publishedAt: deterministicCreatedAt,
          createdAt: deterministicCreatedAt,
        },
      }));
    courseIds.set(course.slug, record.id);

    // Cover fixtures are installed only at the moment this course is
    // first created - never on a later reseed, and never overwriting an
    // instructor's own upload or an intentional removal (see the
    // `coverFixture` field's own documentation above).
    if (isNewCourse && course.coverFixture) {
      const { coverKey, coverWidth, coverHeight } = await installCoverFixture(
        course.coverFixture,
      );
      await prisma.course.update({
        where: { id: record.id },
        data: { coverKey, coverWidth, coverHeight },
      });
    }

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
