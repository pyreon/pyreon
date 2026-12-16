import type { VNodeChild } from '@pyreon/core'
import { onMount } from '@pyreon/core'
import { effect, effectScope, isClient, isServer, signal } from '@pyreon/reactivity'
import { requestScopedSignal } from './request-signal'
import { setInitThemeReset } from './theme-state'

// Dev-mode counter sink — see packages/internals/perf-harness for contract.
const _countSink = globalThis as { __pyreon_count__?: (name: string, n?: number) => void }

// ─── Theme system ───────────────────────────────────────────────────────────
//
// Provides dark/light/system theme support with:
// - System preference detection via matchMedia
// - Persistent preference via localStorage
// - No flash of wrong theme (inline script in HTML)
// - Reactive theme signal for components

export type Theme = 'light' | 'dark' | 'system'

const STORAGE_KEY = 'zero-theme'

/**
 * Reactive theme signal.
 *
 * Per request on the server: a `setTheme()` / `theme.set()` during a server
 * request changes the theme of THAT request only, starting from the value set
 * outside any request (at startup). In the browser it is one signal.
 */
export const theme = requestScopedSignal('theme', signal<Theme>('system'))

/**
 * Reactive signal tracking the OS color-scheme preference. Updated by the
 * `matchMedia('(prefers-color-scheme: dark)').change` event registered in
 * `initTheme`. Components reading `resolvedTheme()` subscribe to BOTH
 * `theme` and this signal, so a user toggling dark mode at the OS level
 * re-renders everything reactively — not just the `<html data-theme>`
 * attribute.
 *
 * SSR default is `_ssrDefault` (mutable via `setSSRThemeDefault`) so the
 * server-rendered theme can differ from the client's OS preference.
 */
const _osPrefersDark = signal<boolean>(false)

/**
 * SSR fallback when system preference can't be detected. Default: 'light'.
 * Per request, like `theme`: set at startup it is every request's default;
 * set inside a request (from a cookie, a header) it is that request's only.
 */
const _ssrDefault = requestScopedSignal('ssrThemeDefault', signal<'light' | 'dark'>('light'))

/**
 * Set the theme the server renders for `'system'` (where `matchMedia` is
 * unavailable). Called at server startup, it is the default of every request;
 * called during a server request, it applies to that request only.
 */
export function setSSRThemeDefault(value: 'light' | 'dark'): void {
  _ssrDefault.set(value)
}

/**
 * Reactive read of the resolved theme. Subscribes to `theme` (explicit
 * user choice) and — when `theme === 'system'` — to `_osPrefersDark`
 * (OS color-scheme preference). Components using `resolvedTheme()`
 * inside JSX / effects / computeds re-render when either changes.
 */
export function resolvedTheme(): 'light' | 'dark' {
  const t = theme()
  if (t === 'system') {
    if (isServer) return _ssrDefault()
    return _osPrefersDark() ? 'dark' : 'light'
  }
  return t
}

/** Toggle between light and dark. */
export function toggleTheme() {
  const current = resolvedTheme()
  setTheme(current === 'dark' ? 'light' : 'dark')
}

/**
 * Put a resolved theme on `<html>`: the `data-theme` attribute apps style
 * against, and the CSS `color-scheme` — the web-standard declaration native
 * form controls and scrollbars follow, and the one Pyreon's framework-wide
 * colour mode (`useColorMode` in @pyreon/core) reads as the page's scheme. So
 * a zero theme toggle reaches charts, flow and the code editor with no wiring.
 */
function applyThemeToDocument(mode: 'light' | 'dark'): void {
  if (!isClient) return
  document.documentElement.dataset.theme = mode
  document.documentElement.style.colorScheme = mode
}

/**
 * Set theme explicitly. In the browser it is applied to the document and
 * persisted; during a server request it sets that request's theme only.
 */
export function setTheme(t: Theme) {
  theme.set(t)
  if (isClient) {
    applyThemeToDocument(resolvedTheme())
    try {
      localStorage.setItem(STORAGE_KEY, t)
    } catch {
      // localStorage may not be available (SSR, private browsing)
    }
  }
}

// Refcount + shared-teardown for `initTheme()`. The first mount runs the
// real setup (localStorage read + matchMedia listener + effect); subsequent
// mounts (other ThemeToggles, or an explicit `initTheme()` call in a
// layout alongside `<ThemeToggle>`) only bump the refcount. Each unmount
// decrements; when the count returns to 0 the shared teardown runs.
//
// Pre-fix every `initTheme()` call ran its own `onMount(setup)` — N
// mounted ThemeToggles → N matchMedia listeners + N effects, all writing
// the SAME values to the SAME `document.documentElement.dataset.theme`.
// Class D event-listener pile-up, real production case for any app with
// header + footer ThemeToggle widgets.
let _initRefCount = 0
let _disposeShared: (() => void) | null = null

// The test reset lives on `@pyreon/zero/internal` (via `theme-state.ts`), not
// on this public entry; this module hands it the closure over its state.
setInitThemeReset(() => {
  if (_disposeShared) _disposeShared()
  _initRefCount = 0
  _disposeShared = null
})

function _setupShared(): () => void {
  // SSR guard: only ever called from `onMount` (browser-only), but make the
  // browser-only contract explicit so `localStorage` / `document` /
  // `window.matchMedia` below can never run server-side. Returns a no-op
  // disposer on the server.
  if (isServer) return () => {}
  // Read persisted preference
  try {
    const stored = localStorage.getItem(STORAGE_KEY) as Theme | null
    if (stored === 'light' || stored === 'dark' || stored === 'system') {
      theme.set(stored)
    }
  } catch {
    // localStorage may not be available
  }

  // Apply to document
  applyThemeToDocument(resolvedTheme())

  // Watch for system preference changes. Seed the signal from the
  // current media-query state, then update reactively on each OS
  // preference flip. Components reading `resolvedTheme()` pick up the
  // change automatically (they subscribe to `_osPrefersDark` when
  // `theme === 'system'`).
  const mq = window.matchMedia('(prefers-color-scheme: dark)')
  _osPrefersDark.set(mq.matches)
  function onChange(e: MediaQueryListEvent) {
    _osPrefersDark.set(e.matches)
  }
  mq.addEventListener('change', onChange)

  // Re-apply when theme signal changes — updates data-theme + favicons.
  //
  // Created in its OWN scope: `_setupShared` runs inside the first
  // ThemeToggle's `onMount`, where an effect would be owned by THAT toggle
  // and disposed when it unmounts — while other toggles still hold the
  // refcount, so `data-theme` stopped following the theme. The shared effect
  // belongs to the refcount; the returned teardown stops it.
  const scope = effectScope()
  scope.runInScope(() => effect(() => {
    const mode = resolvedTheme()
    applyThemeToDocument(mode)

    // Swap favicon variants (if dual-variant favicons are present)
    const faviconLinks = document.querySelectorAll<HTMLLinkElement>('[data-favicon-theme]')
    for (const link of faviconLinks) {
      link.media = link.dataset.faviconTheme === mode ? '' : 'not all'
    }
  }))

  return () => {
    mq.removeEventListener('change', onChange)
    scope.stop()
  }
}

/**
 * Initialize the theme system. Safe to call multiple times — uses a
 * mount-based refcount so multiple `<ThemeToggle>` instances (or
 * `<ThemeToggle>` plus an explicit `initTheme()` in your layout) share
 * a SINGLE matchMedia listener + effect.
 *
 * Reads from localStorage, listens for system preference changes.
 */
export function initTheme() {
  onMount(() => {
    if (_initRefCount === 0) {
      _disposeShared = _setupShared()
    }
    _initRefCount++
    // Leak-class D diagnostic — emit per refcount++. Net (acquire -
    // release) = currently-mounted ThemeToggle count; should be
    // bounded by the user's UI shape. Steady-state monotonic growth
    // signals the refcount guard regressed (every mount registers a
    // fresh listener again).
    if (process.env.NODE_ENV !== 'production') _countSink.__pyreon_count__?.('theme.initRefAcquire')

    return () => {
      _initRefCount--
      // Pair with `theme.initRefAcquire`. Equal counts at process exit
      // = healthy lifecycle. Diff = active subscribers / orphan inits.
      if (process.env.NODE_ENV !== 'production') _countSink.__pyreon_count__?.('theme.initRefRelease')
      if (_initRefCount === 0 && _disposeShared) {
        _disposeShared()
        _disposeShared = null
      }
    }
  })
}

/**
 * Theme toggle button component.
 *
 * @example
 * import { ThemeToggle } from "@pyreon/zero/theme"
 * <ThemeToggle />
 */
export function ThemeToggle(props: { class?: string; style?: string }): VNodeChild {
  initTheme()

  return (
    <button
      class={props.class}
      style={props.style}
      onClick={toggleTheme}
      aria-label="Toggle theme"
      title="Toggle theme"
      type="button"
    >
      {() =>
        resolvedTheme() === 'dark' ? (
          <svg
            width="18"
            height="18"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            stroke-width="2"
            stroke-linecap="round"
            stroke-linejoin="round"
            aria-hidden="true"
          >
            <circle cx="12" cy="12" r="5" />
            <line x1="12" y1="1" x2="12" y2="3" />
            <line x1="12" y1="21" x2="12" y2="23" />
            <line x1="4.22" y1="4.22" x2="5.64" y2="5.64" />
            <line x1="18.36" y1="18.36" x2="19.78" y2="19.78" />
            <line x1="1" y1="12" x2="3" y2="12" />
            <line x1="21" y1="12" x2="23" y2="12" />
            <line x1="4.22" y1="19.78" x2="5.64" y2="18.36" />
            <line x1="18.36" y1="5.64" x2="19.78" y2="4.22" />
          </svg>
        ) : (
          <svg
            width="18"
            height="18"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            stroke-width="2"
            stroke-linecap="round"
            stroke-linejoin="round"
            aria-hidden="true"
          >
            <path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z" />
          </svg>
        )
      }
    </button>
  )
}

/**
 * Inline script to prevent flash of wrong theme.
 * Include this in your index.html <head> BEFORE any stylesheets.
 *
 * @example
 * // index.html
 * <head>
 *   <script>{themeScript}</script>
 *   ...
 * </head>
 */
export const themeScript = `(function(){try{var t=localStorage.getItem("${STORAGE_KEY}");var r=t==="light"?"light":t==="dark"?"dark":window.matchMedia("(prefers-color-scheme:dark)").matches?"dark":"light";document.documentElement.dataset.theme=r;document.documentElement.style.colorScheme=r;document.querySelectorAll("[data-favicon-theme]").forEach(function(l){l.media=l.dataset.faviconTheme===r?"":"not all"})}catch(e){}})()`

/**
 * CSP `script-src` source expression for {@link themeScript} — lets the
 * pre-paint theme script run under a STRICT Content-Security-Policy without
 * `'unsafe-inline'` and without threading per-request nonces (which static
 * SSG HTML cannot do at all — a baked nonce defeats CSP):
 *
 * ```ts
 * import { themeScriptCspHash } from '@pyreon/zero'
 * cspMiddleware({ directives: { scriptSrc: ["'self'", themeScriptCspHash] } })
 * ```
 *
 * Precomputed literal (this module is client-safe — no runtime crypto).
 * Drift-locked by `theme-script-csp-hash.test.ts`, which recomputes
 * sha256(themeScript) and fails if this constant goes stale after a script
 * edit.
 */
export const themeScriptCspHash = "'sha256-vTmFs4mipg0+eZlcNjmmhe4O/naCfnF0kTpVpixVa34='"
