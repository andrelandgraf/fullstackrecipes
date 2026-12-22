import { loadIndex } from "@/lib/markdown";

export async function GET() {
  return new Response(await loadIndex(), {
    headers: { "Content-Type": "text/plain; charset=utf-8" },
  });
}
