// A default parameter that reads a module binding a local shadows.
const fallback = 'x'

export function validateSearch(q: Record<string, string>, d = fallback) {
  const local = 'y'
  return { v: q.v ?? d, f: local }
}

export default function E2() {
  return null
}
