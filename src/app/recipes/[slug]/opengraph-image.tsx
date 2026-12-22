import { findPage } from "@/lib/recipes";
import { size, socialCard } from "@/lib/social-card";

export { size };
export const alt = "A recipe from Full Stack Recipes";
export const contentType = "image/png";

export default async function Image({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const page = findPage((await params).slug);
  return socialCard(page?.title ?? "Full Stack Recipes");
}
