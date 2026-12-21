import { notFound } from "next/navigation";
import { PRODUCT_PAGES, findProduct } from "@/content/marketing";
import { FeaturePage, pageMetadata } from "@/components/marketing/feature-page";

export const dynamicParams = false;

export function generateStaticParams() {
  return PRODUCT_PAGES.map((p) => ({ slug: p.slug }));
}

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const page = findProduct(slug);
  if (!page) return {};
  return pageMetadata({ title: page.seoTitle, description: page.seoDescription, path: `/features/${page.slug}` });
}

export default async function ProductPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const page = findProduct(slug);
  if (!page) notFound();
  return (
    <FeaturePage
      page={page}
      crumbs={[
        { name: "Home", href: "/" },
        { name: "Product", href: "/#features" },
        { name: page.navLabel, href: `/features/${page.slug}` },
      ]}
    />
  );
}
