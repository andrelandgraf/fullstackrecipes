import { size, socialCard } from "@/lib/social-card";

export { size };
export const alt = "Full Stack Recipes";
export const contentType = "image/png";

export default function Image() {
  return socialCard(
    "Recipes your coding agent can build a full stack app from",
  );
}
