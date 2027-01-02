import type { VNodeChild, ColorModeInput } from '@pyreon/core'
import { h, mergeProps, onMount, splitProps } from '@pyreon/core'
import { _hydratesAsServed, _osColorMode, _servedOr, _setServerMode } from '@pyreon/core/internal'
import { effect, effectScope, isClient, isServer, signal } from '@pyreon/reactivity'
import { requestScopedSignal } from '@pyreon/reactivity/request-scope'
import { mediaFor, setInitThemeReset, setThemeReader } from './color-mode-state'

// Dev-mode counter sink — see packages/internals/perf-harness for contract.
const _countSink = globalThis as { __pyreon_count__?: (name: string, n?: number) => void }

// ─── Theme system ───────────────────────────────────────────────────────────
//
// Provides dark/light/system theme support with:
// - The system preference, from `@pyreon/core`, which the whole framework follows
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

  return _osColorMode()
}

// On the server the whole framework follows the theme of the request, and the
// page tells the browser which one it was.
_setServerMode(resolve)

/**
 * Reactive read of the resolved theme. Subscribes to `colorMode` (explicit
 * user choice) and — when `colorMode === 'system'` — to the OS color-scheme
 * preference. Components using `resolvedColorMode()`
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
// real setup (localStorage read + effect); subsequent mounts (other
// ColorModeToggles, or an explicit `initColorMode()` call in a layout alongside
// `<ColorModeToggle>`) only bump the refcount. Each unmount decrements; when the
// count returns to 0 the shared teardown runs.
//
// Without it N mounted ColorModeToggles (header + footer) are N effects, all
// writing the SAME values to the SAME `document.documentElement.dataset.theme`.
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
  // browser-only contract explicit so `localStorage` / `document` below can
  // never run server-side. Returns a no-op disposer on the server.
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

  // Re-apply when the theme or the system changes — updates data-theme + favicons.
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

  return () => scope.dispose()
}

/**
 * Initialize the theme system. Safe to call multiple times — uses a
 * mount-based refcount so multiple `<ColorModeToggle>` instances (or
 * `<ColorModeToggle>` plus an explicit `initColorMode()` in your layout) share
 * a SINGLE effect.
 *
 * Reads the choice from localStorage and keeps `<html>` in the resolved theme.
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
    // signals the refcount guard regressed (every mount makes a fresh
    // effect again).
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

  // This file is published without Pyreon's compiler, so `<button class={props.class}>`
  // would read the prop once.
  const [look] = splitProps(props, ['class', 'style'])

  return h(
    'button',
    mergeProps(look, {
      onClick: toggleColorMode,
      'aria-label': 'Toggle theme',
      title: 'Toggle theme',
      type: 'button',
    }),
    () =>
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
      ),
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
