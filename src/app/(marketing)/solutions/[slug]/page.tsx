import { notFound } from "next/navigation";
import { SOLUTION_PAGES, findSolution } from "@/content/marketing";
import { FeaturePage, pageMetadata } from "@/components/marketing/feature-page";

export const dynamicParams = false;

export function generateStaticParams() {
  return SOLUTION_PAGES.map((p) => ({ slug: p.slug }));
}

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const page = findSolution(slug);
  if (!page) return {};
  return pageMetadata({ title: page.seoTitle, description: page.seoDescription, path: `/solutions/${page.slug}` });
}

export default async function SolutionPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const page = findSolution(slug);
  if (!page) notFound();
  return (
    <FeaturePage
      page={page}
      crumbs={[
        { name: "Home", href: "/" },
        { name: "Solutions", href: "/#use-cases" },
        { name: page.navLabel, href: `/solutions/${page.slug}` },
      ]}
    />
  );
}
