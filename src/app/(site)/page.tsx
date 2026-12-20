import { CourseDiscoveryPage } from "@/features/courses/course-discovery";

export default async function Home(props: PageProps<"/">) {
  const searchParams = await props.searchParams;

  return <CourseDiscoveryPage searchParams={searchParams} />;
}
