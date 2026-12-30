import type { ClassValue, Props, RefProp, VNodeChild } from '@pyreon/core'
import { cx, h, mergeProps, nativeCompat, splitProps } from '@pyreon/core'
import type { Effect } from '@pyreon/reactivity'
import { effect, isClient } from '@pyreon/reactivity'
import { prefetchChain } from './loader'
import { getActiveRouter } from './router'
import type { NavigateOptions, RouterInstance } from './types'
import { type CheckHref, classifyHref, type LinkKind, toRouterPath } from './typed-routes'

export interface LinkProps<T extends string = string> extends Props {
  /**
   * The destination. Typo-checked against the app's registered routes when
   * typed routes are enabled (else any `string`); external URLs (`https://…`,
   * `mailto:`, `#hash`, …) and dynamic `string` variables are always accepted.
   * See `CheckHref` / `RegisteredRoutes`.
   */
  to: CheckHref<T>
  /** If true, uses router.replace() instead of router.push() */
  replace?: boolean | undefined
  /**
   * Run the router's scroll handling after this navigation (default: `true`,
   * except for an in-place replace — see `NavigateOptions.scroll`).
   */
  scroll?: boolean | undefined
  /** Commit this navigation inside a View Transition (see `NavigateOptions.viewTransition`). */
  viewTransition?: boolean | undefined
  /** CSS class applied when this link is active (default: "router-link-active") */
  activeClass?: string | undefined
  /** CSS class for exact-match active state (default: "router-link-exact-active") */
  exactActiveClass?: string | undefined
  /** If true, only applies activeClass on exact match */
  exact?: boolean | undefined
  /**
   * When to prefetch the destination. A prefetch loads the route's code (lazy
   * components, lazy `search`) and runs only the loaders whose route
   * set `prefetchLoader: true`; it never runs a guard and never requests the
   * page itself. Strategies:
   *   - "intent" (default) — on hover, focus (keyboard) and touch start
   *   - "viewport" — also when the link scrolls near the viewport
   *   - "none" — no prefetching
   */
  prefetch?: 'intent' | 'viewport' | 'none' | undefined
  /**
   * Override the auto internal/external classification of `to`:
   *   - `true`  — force external (full browser navigation, new-tab eligible).
   *   - `false` — force internal (client-side routing), e.g. for a same-origin
   *     absolute URL you want handled by the router.
   *   - omitted — auto-detect (URLs with a scheme / protocol-relative /
   *     cross-origin → external; registered/relative paths → internal).
   * It cannot make a script URL (`javascript:`, `data:`, `vbscript:`) a link.
   */
  external?: boolean | undefined
  /** Override the anchor `target` (auto: `_blank` for external new-tab links). */
  target?: string | undefined
  /** Override the anchor `rel` (auto: `noopener noreferrer` for `_blank`). */
  rel?: string | undefined
  class?: ClassValue | (() => ClassValue)
  /** Gets the link's `<a>`. */
  ref?: RefProp<HTMLAnchorElement> | undefined
  /** Runs before the navigation; `e.preventDefault()` cancels it. */
  onClick?: ((e: MouseEvent) => void) | undefined
  children?: VNodeChild | null
}

/** What {@link useLink} returns: everything `<Link>` puts on its `<a>`. */
export interface UseLinkReturn {
  /** The `href` to render, with the router's base or hash prefix. `undefined` for a script URL. */
  href: () => string | undefined
  /** `_blank` for an external new-tab link, unless `props.target` says otherwise. */
  target: () => string | undefined
  /** `noopener noreferrer` with `_blank`, unless `props.rel` says otherwise. */
  rel: () => string | undefined
  /** `props.class` plus the active classes. */
  classes: () => string
  /** Does the client router handle this link? */
  isInternal: () => boolean
  /** Is the current page this link's page, or one below it (`/users` on `/users/1`, not on `/users-admin`)? */
  isActive: () => boolean
  /** Is the current page exactly this link's page? */
  isExactActive: () => boolean
  /** Click handler: runs `props.onClick`, then navigates unless the browser should. */
  navigate: (e: MouseEvent) => void
  /** Prefetch now (attach to hover, focus and touch start). Does nothing with `prefetch="none"`. */
  prefetch: () => void
  /** Put it on the root element: `props.ref` gets that element, and `prefetch="viewport"` watches it. */
  ref: (el: Element | null) => void
}

// Dev-only: one warning per message. A missing provider breaks EVERY link on
// the page, and N warnings per list row are noise.
const _warned = new Set<string>()

function warnOnce(message: string): void {
  if (process.env.NODE_ENV !== 'production') {
    if (_warned.has(message)) return
    // A message names the link's target: forget them all before a list of links fills the set.
    if (_warned.size === 100) _warned.clear()
    _warned.add(message)
    console.warn(message)
  }
}

/** A path with exactly one trailing slash, so a prefix ends at a segment: `/users/` starts `/users/1/`, not `/users-admin/`. */
function closed(path: string): string {
  let end = path.length
  // A loop, not `/\/*$/`: that pattern starts again at every slash of a long run.
  while (path[end - 1] === '/') end--

  return `${path.slice(0, end)}/`
}

/** Can this prop still change? One that reads a signal is a getter. */
const isLive = (props: object, name: keyof LinkProps): boolean =>
  !!Object.getOwnPropertyDescriptor(props, name)?.get

/** The link's `scroll` / `viewTransition` props as `NavigateOptions` (only those it sets). */
function navigateOptions(props: Pick<LinkProps, 'scroll' | 'viewTransition'>): NavigateOptions {
  const options: NavigateOptions = {}
  if (props.scroll !== undefined) options.scroll = props.scroll
  if (props.viewTransition !== undefined) options.viewTransition = props.viewTransition

  return options
}

/**
 * Everything a link does, without the `<a>`: `<Link>` is built on it, and so is
 * any other element or component that should act as a link.
 *
 * @example
 * const CardLink = (props: LinkProps) => {
 *   const link = useLink(props)
 *
 *   return (
 *     <a ref={link.ref} href={link.href()} class={link.classes()} onClick={link.navigate} onMouseEnter={link.prefetch}>
 *       <Card active={link.isActive()}>{props.children}</Card>
 *     </a>
 *   )
 * }
 */
export function useLink<const T extends string = string>(props: LinkProps<T>): UseLinkReturn {
  const { matches, isInternal, ...link } = linkOf(props)

  return { ...link, isInternal, isActive: () => matches(false), isExactActive: () => matches(true) }
}

/** An observer that runs `warm` once, when the element comes near the viewport. */
function whenNear(warm: () => void): IntersectionObserver {
  // pyreon-lint-disable-next-line pyreon/no-window-in-ssr -- client-only: the caller found an IntersectionObserver
  const observer = new IntersectionObserver(
    (entries) => {
      if (!entries.some((entry) => entry.isIntersecting)) return
      // Once: a second intersection before the idle callback must not
      // schedule a second prefetch.
      observer.disconnect()
      // Idle, so it never competes with the scroll that caused it.
      const idle = (globalThis as { requestIdleCallback?: (cb: () => void) => number }).requestIdleCallback
      if (idle) idle(warm)
      else setTimeout(warm, 1)
    },
    // Start before the link is on screen, so a quick click finds the code.
    { rootMargin: '200px' },
  )

  return observer
}

/** Gives `ref` its element, or `null` when that is gone. */
function hand(ref: RefProp<Element> | undefined, el: Element | null): void {
  if (typeof ref === 'function') ref(el)
  else if (ref) ref.current = el
}

/** What `<Link>` needs, and `useLink` returns under its public names (so an app that only uses `<Link>` does not carry them). */
function linkOf<const T extends string = string>(props: LinkProps<T>) {
  // The same resolution as every router hook: context first (per request in
  // SSR, per tree in the browser), then the module-level active router.
  const router = getActiveRouter() as RouterInstance | null
  // `to` is typed as `CheckHref<T>`; at runtime it is a string. Read on every
  // use, never captured: a reactive `to` is a getter on `props`.
  const to = (): string => props.to as string

  if (process.env.NODE_ENV !== 'production') {
    if (props.to == null) {
      warnOnce(
        `[Pyreon] <Link> rendered without a \`to\`${props.href === undefined ? '' : ` (it has href="${String(props.href)}")`}: it links nowhere. Write <Link to="/path">.`,
      )
    }
    // Browser only: SSR resolves the router per request, and a prerender may
    // render link-bearing trees the browser's provider wraps later.
    else if (isClient && !router) {
      warnOnce(
        `[Pyreon] <Link to="${to()}"> rendered without a RouterProvider — falling back to a plain anchor (full page load on click). Wrap the tree in <RouterProvider router={…}>.`,
      )
    }
  }

  // One classification per `to`, not one per reader: a single render asks for
  // it from href, target, rel and the active state.
  let classified: string | undefined
  let auto: LinkKind = 'unsafe'
  const kind = (): LinkKind => {
    const href = to()
    if (href !== classified) {
      classified = href
      auto = classifyHref(href, router?._linkConfig)
      if (process.env.NODE_ENV !== 'production' && auto === 'unsafe') {
        warnOnce(`[Pyreon] <Link to=${JSON.stringify(href)}> is a script URL, so it renders without an href and never navigates.`)
      }
    }
    // The per-link override never applies to a script URL.
    if (auto === 'unsafe' || props.external === undefined) return auto

    return props.external ? 'external' : 'internal'
  }
  const isInternal = (): boolean => kind() === 'internal'

  // A relative `to` (`?page=2`, `next`) has no page of its own to compare with.
  const matches = (exact: boolean): boolean => {
    if (!router || !isInternal()) return false
    const path = toRouterPath(to()).split(/[?#]/, 1)[0] as string
    if (path[0] !== '/') return false
    const target = closed(path)
    const current = closed(router.currentRoute().path)

    return exact || target === '/' ? current === target : current.startsWith(target)
  }

  const target = (): string | undefined => {
    if (props.target !== undefined) return props.target

    return kind() === 'external' && router?._linkConfig?.externalNewTab !== false ? '_blank' : undefined
  }

  const warm = (): void => {
    if (router && isInternal()) prefetchRoute(router, toRouterPath(to()))
  }

  // Only a link that asks for it, now or later, has something to watch: a list renders many.
  const mayWatch =
    router && typeof IntersectionObserver !== 'undefined' && (props.prefetch === 'viewport' || isLive(props, 'prefetch'))
  let watch: Effect | undefined
  // Read once: the ref that got the element is the one that hears of its end.
  const given = props.ref as RefProp<Element> | undefined

  return {
    // Set on mount, `null` on unmount: so the observer starts and stops here.
    ref: (el: Element | null) => {
      hand(given, el)
      watch?.dispose()
      watch = el && mayWatch
        ? effect(() => {
            if (props.prefetch !== 'viewport') return undefined
            const observer = whenNear(warm)
            observer.observe(el)

            return () => observer.disconnect()
          })
        : undefined
    },
    isInternal,
    matches,
    target,
    // An accessor, so the href follows a reactive `to`.
    href: () => {
      const k = kind()
      if (k === 'unsafe') return undefined
      if (k !== 'internal') return to()
      const path = toRouterPath(to())
      // No router: the plain path, for a normal page load.
      if (!router) return path
      if (router.mode === 'hash') return `#${path}`

      // Only a root-relative path takes the base; the browser resolves
      // `?page=2` or `next` against the current URL, which already has it.
      return path[0] === '/' ? `${router._base}${path}` : path
    },
    rel: () => {
      if (props.rel !== undefined) return props.rel

      return target() === '_blank' ? (router?._linkConfig?.externalRel ?? 'noopener noreferrer') : undefined
    },
    classes: () => {
      const own = props.class
      const active = matches(true) || (!props.exact && matches(false))

      return cx([
        typeof own === 'function' ? own() : own,
        active && (props.activeClass ?? 'router-link-active'),
        matches(true) && (props.exactActiveClass ?? 'router-link-exact-active'),
      ])
    },
    navigate: (e: MouseEvent) => {
      props.onClick?.(e)
      // Modified and non-primary clicks belong to the browser (new tab), and
      // so does every link the router does not own. Without a router the click
      // stays a normal page load, so this returns BEFORE preventDefault.
      if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return
      if (!router || !isInternal()) return
      e.preventDefault()
      const path = toRouterPath(to())
      const done = props.replace ? router.replace(path, navigateOptions(props)) : router.push(path, navigateOptions(props))
      // A failed navigation rejects: report it, never an unhandled rejection (#5130).
      done.catch((err: unknown) => router._reportFailure(err, path))
    },
    prefetch: () => {
      if (props.prefetch !== 'none') warm()
    },
  }
}

/**
 * The props `<Link>` consumes; every other one goes to the `<a>`. splitProps
 * and mergeProps copy DESCRIPTORS, so a signal-driven `title` or `aria-label`
 * stays live; a destructure would read it once.
 */
const OWN_PROPS: (keyof LinkProps)[] = [
  'to',
  'replace',
  'scroll',
  'viewTransition',
  'activeClass',
  'exactActiveClass',
  'exact',
  'prefetch',
  'external',
  'target',
  'rel',
  'class',
  'children',
  'onClick',
  'onMouseEnter',
  'onFocus',
  'onTouchStart',
]

function LinkImpl(props: LinkProps): VNodeChild {
  const link = linkOf(props)
  const [own, rest] = splitProps(props, OWN_PROPS)
  const onIntent = (name: 'onMouseEnter' | 'onFocus' | 'onTouchStart') => (e: Event) => {
    ;(own[name] as ((e: Event) => void) | undefined)?.(e)
    link.prefetch()
  }

  return h(
    'a',
    mergeProps(rest as Record<string, unknown>, {
      ref: link.ref,
      href: link.href,
      target: link.target,
      rel: link.rel,
      class: link.classes,
      'aria-current': () => (link.matches(true) ? 'page' : undefined),
      onClick: link.navigate,
      onMouseEnter: onIntent('onMouseEnter'),
      onFocus: onIntent('onFocus'),
      onTouchStart: onIntent('onTouchStart'),
    }),
    // The text of a link without one is its address, and follows it.
    props.children ?? (isLive(props, 'to') ? () => props.to : props.to),
  )
}

/**
 * `<Link>` — the one navigation link: client-side navigation for internal
 * routes, a plain anchor (new tab, safe `rel`) for external URLs, active
 * classes, `aria-current`, and code-only prefetch. Generic over the `to`
 * literal, so a mistyped route is a type error once typed routes are generated.
 */
export const Link = /* @__PURE__ */ nativeCompat(LinkImpl) as {
  <const T extends string>(props: LinkProps<T>): VNodeChild
}

// The paths whose opted-in loaders were prefetched, at most MAX_PREFETCHED per
// router, oldest out first. By the router's in-flight map (weak: gone with it):
// a sign-out replaces that one, so the next user's links prefetch again.
const _prefetched = new WeakMap<RouterInstance['_loaderInflight'], Set<string>>()
const MAX_PREFETCHED = 50

function prefetchRoute(router: RouterInstance, path: string): void {
  // The route's CODE: its lazy components and lazy `search`. No
  // loader, no guard, nothing with a side effect.
  router.preloadComponents(path).catch(() => {})
  // Its loader DATA, only for the routes that opted in (`prefetchLoader`):
  // see `prefetchChain`. With loaders compiled out (see the flag note above
  // createRouter) there is no data to warm, and this return lets the bundler
  // drop the prefetch cache and prefetchLoaderData too.
  if ((globalThis as { __PYREON_ROUTER_LOADERS__?: boolean }).__PYREON_ROUTER_LOADERS__ === false) return
  let set = _prefetched.get(router._loaderInflight)
  if (!set) {
    set = new Set()
    _prefetched.set(router._loaderInflight, set)
  }
  if (set.has(path)) return
  if (set.size >= MAX_PREFETCHED) set.delete(set.values().next().value as string)
  set.add(path)
  prefetchChain(router, path).catch(() => {
    // Best effort: a failed prefetch may run again.
    set?.delete(path)
  })
}
