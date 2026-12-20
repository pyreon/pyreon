// #5179: the 500 of a throwing API route carries the CORS headers too.
export function GET(): Response {
  throw new Error('api route failed')
}
