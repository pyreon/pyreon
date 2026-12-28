/**
 * @internal Development only. `@pyreon/ambient` calls `report` when a locale is
 * read and none is provided there. That is fine in an app that provides none,
 * so only a package that knows better installs one: `@pyreon/zero`, whose
 * routed locale is provided to every page, reports a read in a route loader.
 * Holds no locale, so one slot per process is safe on a server.
 */
export const _missingLocale: { report: (() => void) | null } = { report: null }
