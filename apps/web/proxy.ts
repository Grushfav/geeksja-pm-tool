import { NextResponse, type NextRequest } from "next/server";
import { redirectApex } from "./lib/apex";

const gated = /^\/(projects|tickets|notifications|releases)(\/|$)|^\/roadmap$/;

export function proxy(request: NextRequest) {
  const apex = redirectApex(request.headers.get("host"), request.nextUrl);
  if (apex) return NextResponse.redirect(apex, 301);
  if (!gated.test(request.nextUrl.pathname)) return NextResponse.next();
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
  matcher: ["/((?!_next/static|_next/image|icons/|.*\\..*).*)"],
};
