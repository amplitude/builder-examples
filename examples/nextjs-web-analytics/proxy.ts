// Illustration, not a file to copy: keep the query string on your own redirects. On Next.js 13 to 15 the file is middleware.ts and the function is middleware.
import { NextResponse } from 'next/server';
import type { NextRequest } from 'next/server';

export function proxy(request: NextRequest) {
  if (request.nextUrl.pathname === '/go') {
    // Clone nextUrl so the query string, and its UTMs, survive the redirect.
    const url = request.nextUrl.clone();
    url.pathname = '/landing';
    return NextResponse.redirect(url);
  }

  return NextResponse.next();
}

export const config = {
  matcher: ['/go'],
};
