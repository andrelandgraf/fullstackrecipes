import { SITE_URL } from "@/lib/recipes";

// The shadcn registry of an earlier version of the recipes.
const removedFiles = [
  "assert.json",
  "durable-agent.json",
  "logger.json",
  "registry.json",
  "use-resumable-chat.json",
  "workflow-stream.json",
];

export async function GET(_: Request, { params }: RouteContext<"/r/[file]">) {
  const { file } = await params;
  // The shadcn CLI prints `message`.
  return removedFiles.includes(file)
    ? Response.json(
        {
          message: `${file} was removed. The current recipes are at ${SITE_URL}/llms.txt`,
        },
        { status: 410 },
      )
    : Response.json({ message: "Not found" }, { status: 404 });
}
