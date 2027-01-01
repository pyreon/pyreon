/** The pages no static build can write: one asks for the session, in one the loader throws, in one the guard. */
export const NOT_STATIC = ['/account', '/boom', '/guard-throws']

/** What stands in their place, see `supplyNotStatic`. */
export const SUPPLIED = 'supplied by onPathError'

/**
 * `ssg.onPathError` of the builds that prerender every page: a static build stops when one is missing. It supplies
 * these, in every locale, and any other page that fails still stops the build.
 */
export const supplyNotStatic = (path: string): string | null =>
  NOT_STATIC.some((page) => path.endsWith(page)) ? `<!doctype html><title>Supplied</title><p>${SUPPLIED}</p>` : null

/** The pages with middleware that the static builds write for everybody: `ssg.withoutMiddleware`. */
export const WITHOUT_MIDDLEWARE = ['/guarded', '/members', '/vault']
