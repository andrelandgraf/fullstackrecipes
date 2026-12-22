import { loadIndex, lookup } from "@/lib/markdown";

const headers = { "Content-Type": "text/markdown; charset=utf-8" };

// Every page has a Markdown twin. `next.config.ts` sends `/<anything>.md` here.
export async function GET(
  _request: Request,
  { params }: RouteContext<"/md/[[...path]]">,
) {
  const slug = (await params).path?.at(-1);
  if (!slug || slug === "index") {
    return new Response(await loadIndex(), { headers });
  }
  const result = await lookup(slug);
  if (result.status === 404) {
    return Response.json({ error: "Not found" }, { status: 404 });
  }
  return new Response(result.markdown, { status: result.status, headers });
}
