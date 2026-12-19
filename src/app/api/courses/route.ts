import { NextRequest, NextResponse } from "next/server";
import { getPublishedCourses } from "@/server/services/course-service";
import { parseCourseFilters } from "@/lib/course-filters";

export async function GET(request: NextRequest) {
  const parsed = parseCourseFilters(request.nextUrl.searchParams);
  if (!parsed.ok) {
    return NextResponse.json({ error: parsed.message }, { status: 400 });
  }

  try {
    const courses = await getPublishedCourses(parsed.value);
    return NextResponse.json({ courses });
  } catch {
    return NextResponse.json({ error: "Failed to load courses." }, { status: 500 });
  }
}
