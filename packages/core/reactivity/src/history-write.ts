// pyreon-lint-disable-file pyreon/no-window-in-ssr -- a write and `_isRefused` are asked for in a browser only, and `_location` looks first

/**
 * The last write that left the address on screen as it was: `url` was refused,
 * or says the same address. An app without {@link _location} pays for no more.
 */
let held: { shown: string; url: string } | null = null
let warned = false

/** Back and Forward: the entry the browser shows is where the app is, also when its address reads the same. */
const forget = (): void => {
  held = null
}

/**
 * Listens for Back and Forward, and returns the way to stop. In a browser only.
 * Every `popstate` listener of Pyreon is added here, so that {@link _location}
 * is right in it: a browser calls the listeners of the window in the order they
 * were added, capturing ones too, and runs promises between them.
 */
export function _onPopstate(listener: () => void): () => void {
  // Before the first of them. The same function is added at most once, and stays.
  addEventListener('popstate', forget)
  addEventListener('popstate', listener)

  return () => removeEventListener('popstate', listener)
}

/**
 * The one way Pyreon writes the browser's history. Browsers limit how often a
 * page may write it: Safari throws a SecurityError after 100 writes in 10
 * seconds, Chrome drops the write without an error. An address that lags behind
 * is no reason to stop the app; the next accepted write puts it right. Until
 * then {@link _location} is where the app is. In a browser only.
 */
export function _writeHistory(how: 'pushState' | 'replaceState', state: unknown, url: string): void {
  const shown = location.href
  let refusal: unknown
  try {
    history[how](state, '', url)
  } catch (error) {
    // Anything else (a state that cannot be cloned) is a bug in the caller.
    if ((error as { name?: unknown }).name !== 'SecurityError') throw error
    refusal = error
  }
  held = location.href === shown ? { shown, url } : null
  if (process.env.NODE_ENV !== 'production' && !warned && _isRefused()) {
    warned = true
    // oxlint-disable-next-line no-console
    console.warn(
      `[Pyreon] The browser refused to write "${url}" to the history, most likely because the page writes it too often (Safari allows 100 writes in 10 seconds). The app goes on; the address follows with the next accepted write. Debounce what changes the URL. Reported once.${refusal === undefined ? '' : ` ${String(refusal)}`}`,
    )
  }
}

/** The browser's address, or the newer one it refused to show. */
const current = (): Location | URL =>
  // Another address than the one left on screen: the browser moved on.
  held !== null && held.shown === location.href ? new URL(held.url, held.shown) : location

/** Did the browser refuse the last write? In a browser only. */
export const _isRefused = (): boolean => current().href !== location.href

/** Where the app is, also while the browser refuses to show it. The one place that knows. */
export const _location = (): Pick<URL, 'pathname' | 'search' | 'hash'> => (typeof location === 'undefined' ? { pathname: '/', search: '', hash: '' } : current())
