/**
 * The mark an answer carries when it ended the visitor's session: a cookie the
 * page can read, set by `session.destroy()` (session.ts). A cookie, because it
 * comes with every kind of answer: a server action, an API route, the document
 * a sign-out link leads to. It stays until a page has cleared what the browser
 * still keeps of that user (signed-out.ts).
 *
 * The answer itself says it too, in a header: the cookie tells every script on
 * the page at the same moment, so another answer that arrives then would take
 * itself for the one that ended the session.
 *
 * Imports nothing: `client-marker.ts` reads it on every page.
 */
export const SIGNED_OUT_COOKIE = 'pyreon_signed_out'
/** Its name where the session cookie is `Secure`: with this prefix a browser takes it from this very host only. */
export const SIGNED_OUT_HOST_COOKIE = `__Host-${SIGNED_OUT_COOKIE}`
/** The `localStorage` key of the marks this browser does not let go. */
const LASTING = 'pyreon:signed-out'
export const SIGNED_OUT_HEADER = 'X-Zero-Signed-Out'

/** Every mark in this browser. Each sign-out has one of its own (the time). */
function marks(): string[] {
  try {
    // pyreon-lint-disable-next-line pyreon/no-window-in-ssr -- a server has no `document`, which the catch answers
    return document.cookie.split('; ').flatMap((cookie) => {
      const [name, value] = cookie.split('=', 2)

      return value && (name === SIGNED_OUT_COOKIE || name === SIGNED_OUT_HOST_COOKIE) ? [value] : []
    })
  } catch {
    return [] // A sandboxed document has no cookies, so no session either. Nor has a server.
  }
}

/** The marks written down as lasting, the newest first. */
function lasting(): string[] {
  try {
    // pyreon-lint-disable-next-line pyreon/no-window-in-ssr -- only a browser has marks
    return localStorage.getItem(LASTING)?.split(' ') ?? []
  } catch {
    return [] // Blocked: then the mark is all there is.
  }
}

/** Whether an answer ended the session and this browser was not cleared since. */
export function isSignedOut(): boolean {
  return marks().some((mark) => !lasting().includes(mark))
}

/**
 * Take the mark off, once it is acted on. One that stays (a cookie of a
 * parent domain or of another path, which a page cannot delete) is written
 * down: acting on it again would clear the next user's data at every load.
 * Those written down before stay: this page may only not see the one of a path.
 */
export function removeMark(): void {
  // pyreon-lint-disable-next-line pyreon/no-window-in-ssr -- client-only: reached after isSignedOut() read the cookie
  const { protocol } = location
  // `SameSite=None`, or a page in a frame of another site could not delete it.
  const how = protocol === 'https:' ? ['; Secure; SameSite=None', '; Secure; SameSite=None; Partitioned'] : ['']
  for (const attributes of how) {
    for (const name of [SIGNED_OUT_COOKIE, SIGNED_OUT_HOST_COOKIE]) {
      // pyreon-lint-disable-next-line pyreon/no-window-in-ssr -- as above
      document.cookie = `${name}=; Path=/; Max-Age=-1${attributes}`
    }
  }
  const left = marks()
  try {
    // One per path of the site at most; the oldest go.
    // pyreon-lint-disable-next-line pyreon/no-window-in-ssr -- as above
    if (left.length > 0) localStorage.setItem(LASTING, [...new Set([...left, ...lasting()])].slice(0, 20).join(' '))
  } catch {
    // Blocked: then no other tab follows either, and each page clears once.
  }
}
