import { SiteHeader } from "@/components/layout/site-header";
import { SiteFooter } from "@/components/layout/site-footer";
import { CourseDiscoveryPage } from "@/features/courses/course-discovery";

export default async function Home(props: PageProps<"/">) {
  const searchParams = await props.searchParams;

  return (
    <>
      <SiteHeader />
      <main className="flex-1">
        <CourseDiscoveryPage searchParams={searchParams} />
      </main>
      <SiteFooter />
    </>
  );
}
