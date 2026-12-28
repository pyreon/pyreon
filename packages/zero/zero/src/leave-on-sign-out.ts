/**
 * What a page does without the code that follows a sign-out in another tab
 * (follow-sign-outs.ts), when that did not load: a deploy replaced the file, or
 * the network failed. The page shows the user all the same, so it goes with
 * them: it is emptied and loaded again.
 *
 * In short what @pyreon/reactivity's reset-tabs.ts does, with the same keys: the
 * next document, which may have that code, reads what this one leaves. A chunk
 * could fail as well, so this is in the entry. It imports nothing
 * (client-marker.ts says why).
 */
// pyreon-lint-disable-file pyreon/no-window-in-ssr -- client-only: both entries call it when something did not load in the browser

/** In `localStorage` the last sign-out, in `sessionStorage` the one the page was loaded again for and when that was, in the history a mark. */
const KEY = 'pyreon:reset'

/** `follows` is set once that code is here after all: an island that signs out brings it. */
const isFollowed = (): boolean => (globalThis as { [key: symbol]: { follows?: boolean } | undefined })[Symbol.for('pyreon/reset')]?.follows === true

/** Not the first `pageshow`, and of the presses those that count in reset-tabs.ts (`isPress`): no second click of a double click, no key that is held down or that is a modifier. */
function asksAgain(event: Event): boolean {
  const { type, persisted, detail = 0, repeat, key = '' } = event as Event & { persisted?: boolean; detail?: number; repeat?: boolean; key?: string }

  return type === 'keydown' ? !repeat && !/^(Meta|Control|Alt|Shift)/.test(key) : detail < 2 && persisted !== false
}

export function leaveOnSignOut(): void {
  const lastSignOut = (): string => localStorage.getItem(KEY) ?? ''
  let known: string
  let note: string[]
  try {
    known = lastSignOut()
    note = sessionStorage.getItem(KEY)?.split(' ') ?? []
  } catch {
    return // Blocked: then this page cannot hear of another tab.
  }
  /** The sign-out that ends this page. */
  let ended = ''

  const leave = (): void => {
    // Not only hidden: Firefox would fill the same page with what stands in the fields.
    document.documentElement.textContent = ''
    // Loaded for it once already, and still older than it by its own clock: the next one takes the word of the note, or
    // it would never end.
    const again = sessionStorage.getItem(KEY)?.startsWith(ended)
    sessionStorage.clear()
    // Without a network Firefox would show its copy of this page. So it stays empty until there is one.
    if (!navigator.onLine) return
    sessionStorage.setItem(KEY, `${ended} ${again ? 0 : Math.floor(performance.timeOrigin + performance.now())}`)
    try {
      history.replaceState({ ...history.state, [KEY]: 1 }, '')
    } catch {
      // Refused, as Safari does after very many of them.
    }
    // With an entry that was written, browsers ask for the page with a GET, also when it was the answer to a form.
    // Without the `#`: that would only scroll.
    if (history.state?.[KEY]) location.reload()
    else location.replace(location.href.replace(/#.*/, ''))
  }

  const check = ({ key, newValue }: Partial<StorageEvent>): void => {
    // The event says what was written: the app may have emptied the storage since.
    const stamp = (key === KEY && newValue) || lastSignOut()
    // The stamp of a sign-out starts with its time, the one before the first with a zero.
    if (ended || stamp < '1' || stamp === known || isFollowed()) return
    ended = stamp
    // Chromium says these of a field that is taken off the page, and an app may save a draft then.
    for (const type of ['change', 'blur', 'focusout']) addEventListener(type, (event) => event.stopImmediatePropagation(), true)
    // Still here afterwards: the visitor chose to stay, there was no network, or "Back" shows this document once more.
    for (const type of ['click', 'keydown', 'pageshow', 'online']) {
      addEventListener(type, (event) => {
        if (asksAgain(event)) leave()
      })
    }
    leave()
  }

  addEventListener('storage', check)
  // `storage` does not reach a page in the back/forward cache: that one looks when it is shown again.
  addEventListener('pageshow', check)
  // It may have come after this page was asked for and before this line, unless the page was asked for because of it.
  if (Number.parseInt(known) > performance.timeOrigin && !(note[0] === known && Number(note[1]) <= performance.timeOrigin)) {
    known = ''
    check({})
  }
}
