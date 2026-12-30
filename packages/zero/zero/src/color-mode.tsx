import type { VNodeChild, ColorModeInput } from '@pyreon/core'
import { onMount } from '@pyreon/core'
import { _hydratesAsServed, _servedOr, _setServerMode } from '@pyreon/core/internal'
import { effect, effectScope, isClient, isServer, signal } from '@pyreon/reactivity'
import { requestScopedSignal } from '@pyreon/reactivity/request-scope'
import { mediaFor, setInitThemeReset, setThemeReader } from './color-mode-state'

// Dev-mode counter sink — see packages/internals/perf-harness for contract.
const _countSink = globalThis as { __pyreon_count__?: (name: string, n?: number) => void }

// ─── Theme system ───────────────────────────────────────────────────────────
//
// Provides dark/light/system theme support with:
// - System preference detection via matchMedia
// - Persistent preference via localStorage
// - No flash of wrong theme (inline script in HTML)
// - Reactive theme signal for components

const STORAGE_KEY = 'zero-theme'

/**
 * Reactive theme signal.
 *
 * Per request on the server: a `setColorMode()` / `colorMode.set()` during a server
 * request changes the theme of THAT request only, starting from the value set
 * outside any request (at startup). In the browser it is one signal.
 */
export const colorMode = requestScopedSignal(signal<ColorModeInput>('system'))
setThemeReader(colorMode)

/**
 * Reactive signal tracking the OS color-scheme preference. Updated by the
 * `matchMedia('(prefers-color-scheme: dark)').change` event registered in
 * `initColorMode`. Components reading `resolvedColorMode()` subscribe to BOTH
 * `colorMode` and this signal, so a user toggling dark mode at the OS level
 * re-renders everything reactively — not just the `<html data-theme>`
 * attribute.
 *
 * SSR default is `_ssrDefault` (mutable via `setSSRColorModeDefault`) so the
 * server-rendered theme can differ from the client's OS preference.
 */
const _osPrefersDark = signal<boolean>(false)

/**
 * SSR fallback when system preference can't be detected. Default: 'light'.
 * Per request, like `colorMode`: set at startup it is every request's default;
 * set inside a request (from a cookie, a header) it is that request's only.
 */
const _ssrDefault = requestScopedSignal(signal<'light' | 'dark'>('light'))

/**
 * Set the theme the server renders for `'system'` (where `matchMedia` is
 * unavailable). Called at server startup, it is the default of every request;
 * called during a server request, it applies to that request only.
 */
export function setSSRColorModeDefault(value: 'light' | 'dark'): void {
  _ssrDefault.set(value)
}

function resolve(): 'light' | 'dark' {
  const t = colorMode()
  if (t !== 'system') return t
  if (isServer) return _ssrDefault()

  return _osPrefersDark() ? 'dark' : 'light'
}

// On the server the whole framework follows the theme of the request, and the
// page tells the browser which one it was.
_setServerMode(resolve)

/**
 * Reactive read of the resolved theme. Subscribes to `colorMode` (explicit
 * user choice) and — when `colorMode === 'system'` — to `_osPrefersDark`
 * (OS color-scheme preference). Components using `resolvedColorMode()`
 * inside JSX / effects / computeds re-render when either changes. While a part
 * of the page hydrates, they get the theme the server rendered it in.
 */
export const resolvedColorMode: () => 'light' | 'dark' = /* @__PURE__ */ _hydratesAsServed(() => _servedOr(resolve))

/** Toggle between light and dark. */
export function toggleColorMode() {
  const current = resolvedColorMode()
  setColorMode(current === 'dark' ? 'light' : 'dark')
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
export function setColorMode(t: ColorModeInput) {
  colorMode.set(t)
  if (isClient) {
    applyThemeToDocument(resolvedColorMode())
    try {
      localStorage.setItem(STORAGE_KEY, t)
    } catch {
      // localStorage may not be available (SSR, private browsing)
    }
  }
}

// Refcount + shared-teardown for `initColorMode()`. The first mount runs the
// real setup (localStorage read + matchMedia listener + effect); subsequent
// mounts (other ColorModeToggles, or an explicit `initColorMode()` call in a
// layout alongside `<ColorModeToggle>`) only bump the refcount. Each unmount
// decrements; when the count returns to 0 the shared teardown runs.
//
// Pre-fix every `initColorMode()` call ran its own `onMount(setup)` — N
// mounted ColorModeToggles → N matchMedia listeners + N effects, all writing
// the SAME values to the SAME `document.documentElement.dataset.theme`.
// Class D event-listener pile-up, real production case for any app with
// header + footer ColorModeToggle widgets.
let _initRefCount = 0
let _disposeShared: (() => void) | null = null

// The test reset lives on `@pyreon/zero/internal` (via `color-mode-state.ts`), not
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
    const stored = localStorage.getItem(STORAGE_KEY) as ColorModeInput | null
    if (stored === 'light' || stored === 'dark' || stored === 'system') {
      colorMode.set(stored)
    }
  } catch {
    // localStorage may not be available
  }

  // Apply to document
  applyThemeToDocument(resolvedColorMode())

  // Watch for system preference changes. Seed the signal from the
  // current media-query state, then update reactively on each OS
  // preference flip. Components reading `resolvedColorMode()` pick up the
  // change automatically (they subscribe to `_osPrefersDark` when
  // `colorMode === 'system'`).
  const mq = window.matchMedia('(prefers-color-scheme: dark)')
  _osPrefersDark.set(mq.matches)
  function onChange(e: MediaQueryListEvent) {
    _osPrefersDark.set(e.matches)
  }
  mq.addEventListener('change', onChange)

  // Re-apply when theme signal changes — updates data-theme + favicons.
  //
  // Created in its OWN scope: `_setupShared` runs inside the first
  // ColorModeToggle's `onMount`, where an effect would be owned by THAT toggle
  // and disposed when it unmounts — while other toggles still hold the
  // refcount, so `data-theme` stopped following the theme. The shared effect
  // belongs to the refcount; the returned teardown stops it.
  const scope = effectScope()
  scope.runInScope(() => effect(() => {
    const mode = resolvedColorMode()
    applyThemeToDocument(mode)

    // Swap favicon variants (if dual-variant favicons are present)
    const faviconLinks = document.querySelectorAll<HTMLLinkElement>('[data-favicon-theme]')
    for (const link of faviconLinks) {
      const own = link.dataset.faviconTheme
      // A link of `@pyreon/head`: `<Meta>` writes it again when the theme changes. The same answer, so it does not
      // matter who is last.
      if (link.hasAttribute('data-pyreon-head')) link.media = mediaFor(own)
      else link.media = own === mode ? '' : 'not all'
    }
  }))

  return () => {
    mq.removeEventListener('change', onChange)
    scope.dispose()
  }
}

/**
 * Initialize the theme system. Safe to call multiple times — uses a
 * mount-based refcount so multiple `<ColorModeToggle>` instances (or
 * `<ColorModeToggle>` plus an explicit `initColorMode()` in your layout) share
 * a SINGLE matchMedia listener + effect.
 *
 * Reads from localStorage, listens for system preference changes.
 */
export function initColorMode() {
  onMount(() => {
    if (_initRefCount === 0) {
      _disposeShared = _setupShared()
    }
    _initRefCount++
    // Leak-class D diagnostic — emit per refcount++. Net (acquire -
    // release) = currently-mounted ColorModeToggle count; should be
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
 * import { ColorModeToggle } from "@pyreon/zero/color-mode"
 * <ColorModeToggle />
 */
export function ColorModeToggle(props: { class?: string; style?: string }): VNodeChild {
  initColorMode()

  return (
    <button
      class={props.class}
      style={props.style}
      onClick={toggleColorMode}
      aria-label="Toggle theme"
      title="Toggle theme"
      type="button"
    >
      {() =>
        resolvedColorMode() === 'dark' ? (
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
 *   <script>{colorModeScript}</script>
 *   ...
 * </head>
 */
export const colorModeScript = `(function(){try{var t=localStorage.getItem("${STORAGE_KEY}");var r=t==="light"?"light":t==="dark"?"dark":window.matchMedia("(prefers-color-scheme:dark)").matches?"dark":"light";document.documentElement.dataset.theme=r;document.documentElement.style.colorScheme=r;document.querySelectorAll("[data-favicon-theme]").forEach(function(l){l.media=l.dataset.faviconTheme===r?"":"not all"})}catch(e){}})()`

/**
 * CSP `script-src` source expression for {@link colorModeScript} — lets the
 * pre-paint theme script run under a STRICT Content-Security-Policy without
 * `'unsafe-inline'` and without threading per-request nonces (which static
 * SSG HTML cannot do at all — a baked nonce defeats CSP):
 *
 * ```ts
 * import { colorModeScriptCspHash } from '@pyreon/zero'
 * cspMiddleware({ directives: { scriptSrc: ["'self'", colorModeScriptCspHash] } })
 * ```
 *
 * Precomputed literal (this module is client-safe — no runtime crypto).
 * Drift-locked by `theme-script-csp-hash.test.ts`, which recomputes
 * sha256(colorModeScript) and fails if this constant goes stale after a script
 * edit.
 */
export const colorModeScriptCspHash = "'sha256-vTmFs4mipg0+eZlcNjmmhe4O/naCfnF0kTpVpixVa34='"
