/**
 * The target of a `redirect()` as an address of the site: a path of the app gets `base` in front, as the router puts it
 * there in the browser. Another origin stays as it is, and so does a path that has the base already.
 *
 * Not for a target whose base was removed before (`action-gate.ts`): there `base + to` is exact, also for a route that
 * starts with the base's own name.
 *
 * @param base zero's `base` without a trailing slash (`''` for `/`).
 */
export function withBase(base: string, to: string): string {
  if (!base || !to.startsWith('/') || to.startsWith('//')) return to
  if (to === base || ['/', '?', '#'].some((next) => to.startsWith(base + next))) return to

  return `${base}${to}`
}
