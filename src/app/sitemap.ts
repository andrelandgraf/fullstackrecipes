import type { MetadataRoute } from "next";

import { pages, SITE_URL } from "@/lib/recipes";

export default function sitemap(): MetadataRoute.Sitemap {
  return [
    { url: SITE_URL },
    ...pages.map(({ slug }) => ({ url: `${SITE_URL}/recipes/${slug}` })),
  ];
}
