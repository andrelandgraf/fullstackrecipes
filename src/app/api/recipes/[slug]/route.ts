import { lookup } from "@/lib/markdown";

export async function GET(
  request: Request,
  { params }: RouteContext<"/api/recipes/[slug]">,
) {
  const result = await lookup((await params).slug);
  if (result.status === 404) {
    return Response.json({ error: "Recipe not found" }, { status: 404 });
  }
  const { markdown, status } = result;
  const accept = request.headers.get("Accept") ?? "";
  if (accept.includes("text/plain") || accept.includes("text/markdown")) {
    return new Response(markdown, {
      status,
      headers: { "Content-Type": "text/markdown; charset=utf-8" },
    });
  }
  return Response.json({ content: markdown }, { status });
}
