/**
 * The light/dark mode in scope — one source every package reads.
 *
 * Before this, four packages each owned a mode: `<PyreonUI mode>` (ui-core),
 * `<ChartThemeProvider mode>` and `systemChartMode()` (charts),
 * `useColorScheme()` (hooks, OS only) and zero's `theme` signal. None read
 * another, so an app wrapped in `<PyreonUI mode="dark">` still drew light
 * charts unless it also wired `<ChartThemeProvider mode>` to it, and a
 * zero theme toggle never reached a chart. It lives here, in core, because
 * every consumer already depends on core — putting it anywhere else would add
 * a dependency edge to each of them.
 *
 * Resolution, nearest first: a `<ColorModeProvider>` / `provideColorMode()`
 * above the component (`<PyreonUI>` calls it), else the page's scheme — the
 * CSS `color-scheme` `<html>` declares, when it names exactly one — else the
 * OS preference; light on the server.
 */
import { computed, getContextOwner, getCurrentScope, isClient, runUntracked, signal } from '@pyreon/reactivity'
import type { Signal } from '@pyreon/reactivity'
import { _hasRequestOwnerReader, _t } from '@pyreon/reactivity/internal'
import { nativeCompat } from './compat-marker'
import { createContext, provide, useContext } from './context'
import { _peekCurrentHooks } from './lifecycle'
import { _showsChildren } from './shows-children'
import { _suspenseHydrating } from './suspense'
import type { VNodeChild } from './types'

export type ColorMode = 'light' | 'dark'
/** A mode to provide: a fixed one, or `'system'` to follow the page and the OS. */
export type ColorModeInput = ColorMode | 'system'

// ─── The server's mode while a page hydrates ─────────────────────────────────

/** What a server renders for `'system'`, which it cannot ask. */
let serverMode = (): ColorMode => 'light'

/** @internal zero answers with the mode of the current request. */
export function _setServerMode(read: () => ColorMode): void {
  serverMode = read
}

/** @internal The tag that tells the browser which mode the server used. A page without it was rendered light. */
export function _serverModeTag(): string {
  return serverMode() === 'dark' ? '<meta name="pyreon-color-mode" content="dark">' : ''
}

let _pageMode: ColorMode | undefined

/** The mode the server used for this page. */
function pageMode(): ColorMode {
  // pyreon-lint-disable-next-line pyreon/no-dom-in-setup, pyreon/no-window-in-ssr -- asked only while a page hydrates, and the tag is there before the app starts
  return (_pageMode ??= document.querySelector('meta[name="pyreon-color-mode"]') ? 'dark' : 'light')
}

/** Whose mode the code that runs now asks for; `null`: whoever reads decides. */
let _view: 'server' | 'browser' | null = null

function inView<T>(view: 'server' | 'browser', read: () => T): T {
  const outer = _view
  _view = view
  try {
    return read()
  } finally {
    _view = outer
  }
}

/** @internal `read()`, or the mode the server used where that is asked for. */
export function _servedOr(read: () => ColorMode): ColorMode {
  return _view === 'server' ? pageMode() : read()
}

let _afterWalk: Signal<boolean> | null = null

/** Runs the reader again when the walk is over, in a microtask: the browser paints nothing in between. */
function afterWalk(): void {
  if (_afterWalk === null) {
    const over = signal(false)
    _afterWalk = over
    queueMicrotask(() => {
      _afterWalk = null
      over.set(true)
    })
  }
  _afterWalk()
}

/**
 * Whether a page hydrates right now; the reader runs again when that is over.
 * For a write that has to wait for the mode of the browser.
 *
 * @internal
 */
export function _hydratesNow(): boolean {
  if (!_suspenseHydrating()) return false
  afterWalk()

  return true
}

/**
 * An accessor over a value that follows the mode of the system. A reader that
 * runs while the server's HTML is taken over gets the value the server had, so
 * that both agree, and the browser's value right after. It holds for a part
 * that hydrates later as well (an island, a lazy component), where the rest of
 * the page has the browser's value already.
 *
 * A read that nothing repeats, in the setup of a component, gets the browser's
 * value at once: it would keep the server's for ever. So does every read between
 * the walk and that change, in `onMount`: it asks no cache, which can still hold
 * the server's.
 *
 * `derive` works the value out, `now` is the same with a cache in front of it.
 *
 * @internal
 */
export function _hydratesAsServed<T>(derive: () => T, now: () => T = derive): () => T {
  return () => {
    if (_view !== null) return derive()
    const walking = _suspenseHydrating()
    if (walking ? _t.e === null : _afterWalk !== null) return inView('browser', derive)
    const value = now()
    if (!walking) return value
    const served = runUntracked(() => inView('server', derive))
    if (Object.is(value, served)) return value
    afterWalk()

    return served
  }
}

// ─── The system's mode ───────────────────────────────────────────────────────

let _os: Signal<ColorMode> | null = null

/** What the system prefers. One listener for the document, made on the first read. */
function osSignal(): Signal<ColorMode> {
  if (_os !== null) return _os
  const os = signal<ColorMode>('light')
  _os = os
  if (typeof window.matchMedia === 'function') {
    const mq = window.matchMedia('(prefers-color-scheme: dark)')
    const update = (e: { matches: boolean }): void => os.set(e.matches ? 'dark' : 'light')
    update(mq)
    // pyreon-lint-ignore pyreon/no-raw-addeventlistener
    mq.addEventListener('change', update)
  }

  return os
}

/**
 * The mode the system prefers, whatever the page declares: what `mode="system"`
 * means for `<PyreonUI>`, which writes the page's scheme itself.
 *
 * @internal
 */
export function _osColorMode(): ColorMode {
  return isClient ? _servedOr(osSignal()) : serverMode()
}

let _system: Signal<ColorMode> | null = null

function systemSignal(): Signal<ColorMode> {
  if (_system !== null) return _system
  const os = osSignal()
  const s = signal(os.peek())
  _system = s
  if (typeof window.matchMedia === 'function') {
    // The scheme `<html>` declares through CSS `color-scheme` when it names
    // exactly one (`dark` / `light`, optionally `only …`); null otherwise. A
    // site with its own theme toggle states its scheme there (it is also
    // what makes native form controls and scrollbars match), and a component
    // should agree with the page it sits on rather than with an OS setting
    // the page overrode.
    const pageScheme = (): ColorMode | null => {
      const cs = getComputedStyle(document.documentElement).colorScheme.trim()
      if (cs === 'dark' || cs === 'only dark') return 'dark'
      if (cs === 'light' || cs === 'only light') return 'light'

      return null
    }
    const update = (): void => s.set(pageScheme() ?? os.peek())
    update()
    os.subscribe(update)
    // An effect of the app can write the mode to `<html>`. While a page hydrates
    // that is the server's, which must not be taken for the page's own scheme: wait
    // until the effect has run again.
    const changed = (): void => (_afterWalk === null ? update() : queueMicrotask(update))
    // Every environment with `matchMedia` has MutationObserver.
    new MutationObserver(changed).observe(document.documentElement, { attributes: true })
  }

  return s
}

const _systemNow = (): ColorMode => (isClient ? _servedOr(systemSignal()) : serverMode())
const _systemMode = /* @__PURE__ */ _hydratesAsServed(_systemNow)

/**
 * The page's own mode as an accessor: the scheme `<html>` declares, else the OS
 * preference (`prefers-color-scheme`). While a page from a server hydrates it is
 * the mode the server used, and light on the server itself.
 *
 * One document-lifetime listener and observer on a module singleton, created
 * on first read — never per component. A theme toggle flips an attribute on
 * `<html>` (class / `data-theme` / style), and the observer re-reads the
 * declared scheme then.
 */
export function systemColorMode(): () => ColorMode {
  return _systemMode
}

/**
 * A plain context holding an ACCESSOR, not a reactive context: its default
 * must itself be live (the system scheme can flip), and a reactive context's
 * default is a constant.
 */
const ColorModeContext = /* @__PURE__ */ createContext<() => ColorMode>(_systemMode)

let _warnedNoComponent = false

/**
 * The mode in scope, as an accessor. Get it in the component's setup and call it
 * wherever the mode is needed: inside an effect, a computed or JSX it follows a
 * flip, and in an event handler or a timer it gives the mode of that moment.
 *
 * @example
 * const mode = useColorMode()
 * return <div class={() => (mode() === 'dark' ? 'is-dark' : 'is-light')} />
 */
export function useColorMode(): () => ColorMode {
  // Without a component there is no provider to find. One warning in total: its
  // stack trace names the call, and there is nothing to remember per call. A
  // component is active in its setup (hooks) and in `onMount` (scope); an
  // effect, a computed or a JSX accessor is running when a read is tracked. A
  // context owner exists only below a provider, so it cannot be the only test.
  if (
    process.env.NODE_ENV !== 'production' &&
    isClient &&
    !_warnedNoComponent &&
    _t.e === null &&
    _peekCurrentHooks() === null &&
    getCurrentScope() === null &&
    getContextOwner() === null &&
    !_hasRequestOwnerReader() // a test that renders on the server with a DOM
  ) {
    _warnedNoComponent = true
    // oxlint-disable-next-line no-console
    console.warn(
      '[Pyreon] useColorMode() was called while no component was active, for example in an event handler, in a timer ' +
        'or after an `await`. It cannot see the provider there and follows the page and the system. Call it in the ' +
        "component's setup and keep the accessor: `const mode = useColorMode()`, then `mode()` in the handler.",
    )
  }

  return useContext(ColorModeContext)
}

/**
 * The mode an app EXPLICITLY set above this component — a `<ColorModeProvider>`,
 * `provideColorMode()` or `<PyreonUI mode>` — or `undefined` when none did.
 *
 * For a component whose own default is not "follow the system": it takes the
 * app's choice when there is one and keeps its default otherwise, so adopting
 * the shared mode never flips it on a page that never asked (a dark OS under a
 * light page with no declared `color-scheme`).
 *
 * @example
 * const provided = useProvidedColorMode()
 * const mode = () => props.colorMode ?? provided?.() ?? 'light'
 */
export function useProvidedColorMode(): (() => ColorMode) | undefined {
  const mode = useContext(ColorModeContext)
  return mode === _systemMode ? undefined : mode
}

/**
 * Provide a mode to every component below the caller. `'system'` follows the
 * page and the OS; an accessor makes it reactive. Returns the resolved mode.
 *
 * @example
 * // in a layout component
 * const dark = signal(false)
 * provideColorMode(() => (dark() ? 'dark' : 'light'))
 */
export function provideColorMode(mode: ColorModeInput | (() => ColorModeInput)): () => ColorMode {
  const resolve = (): ColorMode => {
    const m = typeof mode === 'function' ? mode() : mode
    return m === 'system' ? _systemNow() : m
  }
  const read = _hydratesAsServed(resolve, computed(resolve))
  provide(ColorModeContext, read)

  return read
}

export interface ColorModeProviderProps {
  /** `'light'`, `'dark'` or `'system'`, or an accessor over one. */
  mode: ColorModeInput | (() => ColorModeInput)
  children?: VNodeChild
}

function ColorModeProviderImpl(props: ColorModeProviderProps): VNodeChild {
  provideColorMode(() => {
    const m = props.mode
    return typeof m === 'function' ? m() : m
  })

  return props.children
}

/**
 * Sets the mode for a subtree — the component form of `provideColorMode`.
 * `<PyreonUI mode>` provides it too, so an app using the UI system needs
 * neither.
 *
 * @example
 * <ColorModeProvider mode="dark">
 *   <Chart data={rows} x="month"><Line y="revenue" /></Chart>
 * </ColorModeProvider>
 */
export const ColorModeProvider = /* @__PURE__ */ _showsChildren(/* @__PURE__ */ nativeCompat(ColorModeProviderImpl))
