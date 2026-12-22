import type { NextRequest } from "next/server";

import { getAuth } from "@/server/auth";

// Sends signed-out visitors to the sign-in page. This is not the access check:
// pages and API routes read the session themselves.
export default function proxy(request: NextRequest) {
  const next = encodeURIComponent(request.nextUrl.pathname);
  return getAuth().middleware({ loginUrl: `/sign-in?next=${next}` })(request);
}

export const config = { matcher: ["/", "/w/:path*", "/join/:path*"] };
