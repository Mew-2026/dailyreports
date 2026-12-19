// The site lives at mew-epr.vercel.app. The old address is retired: answer "Not found" there for every path.
// (Remove the old domain from the Vercel project's Domains settings to drop it entirely; then this file can go.)
const RETIRED = new Set(['dailyreports-two.vercel.app']);

export default function middleware(request) {
  if (RETIRED.has(new URL(request.url).hostname)) {
    return new Response('Not found. This site has moved to https://mew-epr.vercel.app', { status: 404, headers: { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' } });
  }
}
