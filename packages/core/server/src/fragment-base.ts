/**
 * The route base server-island markers fetch their fragments under when no
 * router is around them (an islands-only page starts none). Its own module,
 * apart from `server-island.ts`, so a client that only needs to SET the base
 * (zero's islands-only runtime, on every page with an island) does not ship
 * the marker activation code with it: that loads only on a page that has a
 * server island.
 *
 * Module scope, not `globalThis`: trusted configuration must not live where
 * injected markup can shadow it (`<a id="…">` on Window), and only the
 * browser bundle — one instance — reads it.
 *
 * The value is stored as given and validated where it is READ
 * (`server-island.ts`, which validates every base anyway): validating here
 * put the path validators into the islands runtime of every islands-only
 * page, for a base that zero already validated at build time. The dev
 * warning for an ignored base is there too. This module imports nothing.
 */

let configuredBase = ''

/**
 * Set the route base server-island markers fetch their fragments under when
 * no router is around them — an islands-only page starts none. `@pyreon/zero`
 * calls it with its build-time base. Must be a root-relative path (`/sub/`);
 * anything else is ignored when a marker reads it (and warned about in dev).
 */
export function setServerIslandBase(base: string): void {
  configuredBase = base
}

/**
 * The base set with `setServerIslandBase` ('' when none was), unvalidated:
 * the reader refuses one that is not a root-relative path.
 */
export function configuredServerIslandBase(): string {
  return configuredBase
}

/** @internal Test isolation. */
export function _resetServerIslandBase(): void {
  configuredBase = ''
}
