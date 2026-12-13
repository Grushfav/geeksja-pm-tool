import { NextResponse, type NextRequest } from "next/server";

export function proxy(request: NextRequest) {
  const token =
    request.cookies.get("better-auth.session_token") ??
    request.cookies.get("__Secure-better-auth.session_token");
  if (token) return NextResponse.next();
  const next = `${request.nextUrl.pathname}${request.nextUrl.search}`;
  const url = request.nextUrl.clone();
  url.pathname = "/login";
  url.search = `?next=${encodeURIComponent(next)}`;
  return NextResponse.redirect(url);
}

export const config = {
  matcher: ["/projects/:path*", "/roadmap", "/tickets", "/tickets/:path*", "/notifications", "/notifications/:path*"],
};
