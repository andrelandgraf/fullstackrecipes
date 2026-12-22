import { handleApi } from "@/server/api";
import { getUser } from "@/server/auth";

// Next.js work happens here and everything else in Effect. `getUser` throws to
// tell Next.js that a page is dynamic, and an Effect would catch that.
async function handler(request: Request) {
  const user = await getUser();
  // Each page sends the user it was rendered for. If another tab signed in as
  // someone else, this page's changes must not land in that account. Links
  // can't send the header, so GET routes only read.
  const stale =
    request.method !== "GET" && request.headers.get("x-user-id") !== user?.id;
  if (!user || stale) {
    return Response.json({ message: "Please sign in." }, { status: 401 });
  }
  return handleApi(request, user);
}

export { handler as DELETE, handler as GET, handler as PATCH, handler as POST };
