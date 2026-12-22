import { size, socialCard } from "@/lib/social-card";

export { size };
export const alt = "Full Stack Recipes";
export const contentType = "image/png";

export default function Image() {
  return socialCard(
    "Build a full stack app with your coding agent, one recipe at a time",
  );
}
