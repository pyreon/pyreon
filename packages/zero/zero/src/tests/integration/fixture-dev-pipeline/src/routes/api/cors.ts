// #5179: an API route's own Response gets the CORS headers the entry's
// `corsMiddleware` sets, in dev as in production.
export function GET() {
  return Response.json({ ok: true })
}
