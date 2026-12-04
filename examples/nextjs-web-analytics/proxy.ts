// Illustration, not a file to copy: forward campaign params on your own campaign redirects. On Next.js 13 to 15 the file is middleware.ts and the function is middleware.
import { NextResponse } from 'next/server';
import type { NextRequest } from 'next/server';

// Only the params you track. Anything else in the query string stays behind.
const CAMPAIGN_PARAMS = ['utm_source', 'utm_medium', 'utm_campaign', 'utm_term', 'utm_content', 'gclid', 'fbclid'];

export function proxy(request: NextRequest) {
  if (request.nextUrl.pathname === '/go') {
    const url = new URL('/landing', request.url);
    for (const name of CAMPAIGN_PARAMS) {
      const value = request.nextUrl.searchParams.get(name);
      if (value) url.searchParams.set(name, value);
    }
    return NextResponse.redirect(url);
  }

  return NextResponse.next();
}

export const config = {
  matcher: ['/go'],
};
