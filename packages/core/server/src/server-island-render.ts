/**
 * Server-island fragment renderer — SERVER-ONLY (imports
 * `@pyreon/runtime-server`). Consumed by zero's auto-mounted fragment
 * endpoint (`GET /_pyreon/fragment/<name>?props=<encoded>`); exported from
 * the main `@pyreon/server` barrel so custom servers can mount their own
 * endpoint. The client-safe half (the `serverIsland()` marker component +
 * registry) lives in `server-island.ts`.
 *
 * SECURITY CONTRACT — this function does NOT authenticate. zero's endpoint
 * verifies the marker's signature (name + page + props + expiry) and runs the
 * declaring page's route middleware BEFORE calling it; a custom endpoint that
 * calls it directly gets the old public shape: the island NAME is allowlisted
 * (only registered islands render) but the props are whatever the caller put
 * in the query string. A fragment then renders with attacker-chosen props inside
 * a full request context: authorize from the REQUEST — `useRequestLocals()`,
 * the session cookie — never from a prop. An island that reads a `userId` prop
 * and returns that user's data is an IDOR by construction.
 */
import type { ComponentFn } from '@pyreon/core'
import { h } from '@pyreon/core'
import { _appComponent } from '@pyreon/core/internal'
import { renderToString, runWithRequestContext } from '@pyreon/runtime-server'
import { _loadOutsideRequest } from '@pyreon/runtime-server/internal'
import { decodeIslandProps } from './island-decode'
import { _localsCarryVisitorData, _provideIslandLocals, provideRequestLocals } from './locals'
import { _islandLocalsWereRead, type IslandLocals, type RequestLocals } from './middleware'
import { getRegisteredServerIslands } from './server-island'

export type FragmentResult =
  | { kind: 'html'; html: string; cacheControl: string }
  | { kind: 'not-found' }
  | { kind: 'bad-props' }

/**
 * Render one registered server island to an HTML fragment, inside a fresh
 * request context (so `useRequestLocals()` and request-scoped stores work
 * inside the fragment exactly like a page render — `renderToString`
 * inherits the active request context).
 *
 * - Unregistered `name` → `not-found` (the endpoint's allowlist — never
 *   renders arbitrary components).
 * - Unparseable `props` → `bad-props` (malformed/hostile query strings
 *   must not 500 the server).
 * - Render errors PROPAGATE — the caller maps them to a 500 (a broken
 *   fragment is a bug to surface, not to swallow).
 *
 * `locals` is what the page's middleware put in `ctx.locals`;
 * `islandLocals` is `ctx.islandLocals`, which only this render receives
 * (`useIslandLocals()`). A fragment that receives island data, or whose
 * island reads island locals at all, answers `private, no-store` whatever
 * the island's `cache` says.
 */
export async function renderServerIslandFragment(
  name: string,
  rawProps: string | null,
  locals: RequestLocals = {},
  islandLocals: IslandLocals = {},
): Promise<FragmentResult> {
  const entry = getRegisteredServerIslands().get(name)
  if (!entry) return { kind: 'not-found' }

  let props: Record<string, unknown> = {}
  if (rawProps) {
    try {
      const decoded = decodeIslandProps(JSON.parse(rawProps))
      if (decoded !== null && typeof decoded === 'object' && !Array.isArray(decoded)) {
        props = decoded as Record<string, unknown>
      }
    } catch {
      return { kind: 'bad-props' }
    }
  }

  // Outside the request: the island module's top-level code is the process's.
  const mod = await _loadOutsideRequest(() => entry.loader())
  const Component = (
    typeof mod === 'function' ? mod : (mod as { default: ComponentFn }).default
  ) as ComponentFn

  let provided: Readonly<IslandLocals> = {}
  const html = await runWithRequestContext(async () => {
    provideRequestLocals(locals)
    // The ONLY render that receives island locals (`useIslandLocals()`).
    provided = _provideIslandLocals(islandLocals)
    return renderToString(h(_appComponent(Component), props as never))
  })
  // Personal: this visitor's island data, or an island that reads island
  // locals at all (its anonymous render must not be cached for the URL a
  // signed-in visitor fetches next).
  const personal = _localsCarryVisitorData(provided) || _islandLocalsWereRead(provided)

  return {
    kind: 'html',
    html,
    cacheControl: personal ? 'private, no-store' : (entry.options.cache ?? 'no-store'),
  }
}
