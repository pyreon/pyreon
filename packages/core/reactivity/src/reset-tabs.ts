/**
 * A sign-out in one tab reaches the others. The tabs of a browser share the
 * session cookie and the storage: when one of them signs the user out, the
 * others still show that user's page and would act as whoever signs in next.
 * So each of them starts over, like a tab that was closed and opened again.
 *
 * It comes with `resetScope`, with `<UserScope>` and with the `signOut()` of
 * `@pyreon/auth`. The sign-out may sit in a chunk that another tab never loads;
 * the shell of an app with users is on every page.
 */
import { isClient } from './environment'
import { _localStorage, _userStamp, RESET_STAMP } from './reset-disk'
import { _resetState, type WithUsers } from './reset-registry'

/**
 * @internal A build without users that has `resetScope` or `<UserScope>` in it
 * all the same has this name in it: `@pyreon/vite-plugin` looks for it in the
 * finished files. Not a text, which a page could quote, and not a console call,
 * which a build can drop.
 */
export const _NO_USERS = 'pyreon:no-users'

/** What such a build says when somebody signs out in it. */
const LACKS =
  '[Pyreon] resetScope() was not found in the app when it was built: what clears the memory of a page was left out, so the page is loaded again. ' +
  'Set `users: true` in the options of zero(), or of pyreon() without zero, in the Vite config and build again.'

/** @internal Start over when another tab signs the user out. Once per page, however often it is called. */
export function _followSignOuts(): void {
  const state = _resetState()
  if ((globalThis as WithUsers).__PYREON_USERS__ === false) state[_NO_USERS] = LACKS
  if (!isClient || state.follows) return
  state.follows = true
  const local = _localStorage()
  const stamp = local?.getItem(RESET_STAMP) ?? ''
  state.startedOver = whenLoaded()
  // The sign-out may have come after this page was asked for and before this line.
  // What it shows may be of the user who left: it stores nothing for the next one.
  if (Number.parseInt(stamp) > performance.timeOrigin && !isNoNews(stamp)) state.stamp = ''
  if (_userStamp(local) === undefined) startOver()
  // Something with a `document` and no window (a test, a partial DOM on a server) has no tabs.
  if (!('addEventListener' in globalThis)) return
  addEventListener('storage', check)
  // `storage` does not reach a page in the back/forward cache: that one looks when it is shown again.
  addEventListener('pageshow', check)
  if (state.startedOver) hearUse()
}

/**
 * A `click` too: a screen reader or voice control can click without a
 * `pointerdown`. Not `navigator.userActivation.hasBeenActive`: Chromium keeps
 * that when a page is loaded again.
 */
function hearUse(): void {
  for (const type of ['pointerdown', 'keydown', 'click']) addEventListener(type, usedBy, true)
}

/** An event of a script is nobody. */
function usedBy(event: Event): void {
  // While it is hidden the press loads the next one ({@link back}).
  if (hidden.el || !event.isTrusted || !isPress(event)) return
  forget()
  // This document stayed, and a later reset cleared everything: what is loaded from here is one like any other. Not
  // before somebody uses it: until then it can still be on its way out, and what comes has to know.
  takeMarks()
  // With the click, not already when the finger is down: the page moves, and the click would hit something else.
  if (event.type !== 'pointerdown') putBack()
}

/**
 * Not the second click of a double click, nor a key that is held down (Enter,
 * from the page before), a modifier alone (Cmd+Tab only looks away) or a field
 * that the browser fills in: that is a `keydown` without a `key`.
 */
function isPress(event: Event): boolean {
  const { type, detail = 0, key, repeat } = event as Event & { detail?: number; key?: string; repeat?: boolean }

  return detail < 2 && (type !== 'keydown' || (!!key && !repeat && !/^(Meta|Control|Alt|Shift)/.test(key)))
}

function check({ key, newValue }: Partial<StorageEvent>): void {
  const found = _localStorage()?.getItem(RESET_STAMP) ?? ''
  // This page signed out after the one that the event tells of.
  const ours = found !== '' && found === _resetState().stamp
  // The event says what was written: the app may have emptied the storage since.
  const stamp = (key === RESET_STAMP && !ours && newValue) || found
  if (_userStamp(null, stamp) === undefined) startOver()
}

function startOver(): void {
  sessionStorage.clear()
  // It can name the old user, and the tab shows it as long as the page is here. It is not put back.
  document.title = ''
  load()
}

/**
 * @internal Leave this document behind, with everything a reset could not clear:
 * load the page, or the one at `url`, in a new one. Not from a document that was
 * loaded for this itself ({@link _isLoadedAgain}): what fails in both would load
 * the page for ever.
 */
export function _loadAgain(url?: string): void {
  if (_isLoadedAgain()) _loadWhenBack(true)
  else load(url)
}

/**
 * @internal After a reset that failed the page is empty, and it can stay on the
 * screen although it was to leave: the visitor chose to stay, what the app went
 * to opened elsewhere, or "Back" shows this document once more. Then the next
 * click or key loads it. No timer: that would cut off a slow page that is on
 * its way. There may also have been no network: then it loads when there is
 * one. `false` when a later reset has cleared everything: it is shown,
 * unless another tab signed its user out since. Then it still has to go.
 */
export function _loadWhenBack(on: boolean): void {
  if (!isClient || !('addEventListener' in globalThis) || (!on && _userStamp(_localStorage()) === undefined)) return
  const change = on ? addEventListener : removeEventListener
  for (const type of ['pageshow', 'click', 'keydown', 'online']) change(type, back, true)
  if (on) hearUse()
  else show()
}

/** What is hidden because the document was to leave, with which property, and what that was before. */
const hidden: { el?: HTMLElement | undefined; by: string; value: string; priority: string } = { by: '', value: '', priority: '' }

/** What {@link takeFields} did, to be undone. */
const taken: (() => void)[] = []

/**
 * Until the new page is there. `content-visibility` on `<html>` hides all that
 * is in it, also what comes beside `<body>` or in its place, and `<html>` still
 * gets the click or the key that is the way back. A browser without it hides
 * `<body>`: an `<html>` with `display: none` gets no click. `<html>` only as long
 * as there is no body (a script in the head).
 */
function hide(): void {
  unhide() // So what is kept is never our own.
  // One or the other, never both: with `<body>` hidden as well Firefox gives no key press in most cases.
  const all = tried(() => CSS.supports('content-visibility', 'hidden'))
  const by = all ? 'content-visibility' : 'display'
  const el = (!all && document.body) || document.documentElement
  Object.assign(hidden, { el, by, value: el.style.getPropertyValue(by), priority: el.style.getPropertyPriority(by) })
  el.style.setProperty(by, all ? 'hidden' : 'none', 'important')
  tried(takeFields)
}

/**
 * Browsers keep what stands in the fields of a document that goes: Firefox
 * fills the same page with it when that is loaded again, all of them when "Back"
 * leads there. By then somebody else may be signed in. They are out of the page
 * until it is clear that it stays. Emptied, the empty value would come back, in
 * place of the one the server wrote for the next user.
 */
function takeFields(): void {
  // A script that sends a form now would send it without them, and what is required is no longer asked for.
  addEventListener('submit', unheard, true)
  taken.push(() => removeEventListener('submit', unheard, true))
  // Chromium says these of the field that has the focus, and an app may save a draft then.
  const heard = ['change', 'blur', 'focusout']
  for (const type of heard) addEventListener(type, unheard, true)
  for (const field of document.querySelectorAll('input,textarea,select')) {
    const place = document.createComment('')
    const kept = document.createElement('div')
    field.replaceWith(place)
    kept.append(field)
    // The app may have removed it in the meantime, or put it elsewhere: then that holds.
    taken.push(() => (field.parentNode === kept ? place.replaceWith(field) : place.remove()))
  }
  for (const type of heard) removeEventListener(type, unheard, true)
}

function unheard(event: Event): void {
  event.stopImmediatePropagation()
  event.preventDefault()
}

function putBack(): void {
  for (const undo of taken.splice(0)) undo()
}

function unhide(): void {
  hidden.el?.style.setProperty(hidden.by, hidden.value, hidden.priority)
  hidden.el = undefined
}

/** Without its fields while the next document is on its way, for that one gets them. When the visitor stays, the first click or key brings them back. */
function show(): void {
  unhide()
  if (!isLeaving()) putBack()
}

function back(event: Event): void {
  // The first `pageshow` of a page that signs out as it loads is no way back: the page is on its way.
  if (event.type === 'pageshow' ? !(event as PageTransitionEvent).persisted : !isPress(event)) return
  if (event.isTrusted) _isUsed()
  load()
}

function load(url?: string): void {
  _loadWhenBack(true)
  // The next document is on its way, and no other tab signed anybody out since: asked for once more it would only come later.
  // A click or a key of the visitor does ask once more ({@link back}): the page may have stayed.
  if (url === undefined && isLeaving() && tried(() => sessionStorage.getItem(RESET_STAMP)) === noteOf(diskStamp())) return hide()
  const nth = _isLoadedAgain() ? row.nth + 1 : 1
  if (nth > 2) {
    // Whatever the reason: a page that loads itself for ever is of no use. Hidden, so nothing old is seen.
    // pyreon-lint-disable-next-line pyreon/dev-guard-warnings
    console.error("[Pyreon] A sign-out loaded this page again twice in a row, so it waits for a click or a key now. Look for a `resetScope('user')` that runs whenever a page loads.")

    return hide()
  }
  // In both, for the next document: a browser can refuse either, and the app can go to another address right after.
  // Chrome refuses the history without an error.
  const inEntry = tried(() => {
    history.replaceState({ ...history.state, [RESET_STAMP]: nth }, '', url)

    return history.state[RESET_STAMP] === nth
  })
  const inStorage = tried(() => {
    sessionStorage.setItem(LOADED, `${nth}${failed.text}`)

    return true
  })
  if (!inEntry && !inStorage) {
    // The next document would not know, and a reset that fails there too would load it for ever.
    // pyreon-lint-disable-next-line pyreon/dev-guard-warnings
    console.error('[Pyreon] A reset failed, and the page could not be loaded again: the browser refuses both `history.replaceState` and `sessionStorage`. Reload it.')
    // Without users no part of the page has left it.
    if ((globalThis as WithUsers).__PYREON_USERS__ === false) hide()

    return
  }
  _resetState().leaves = Math.floor(now())
  note(diskStamp())
  hide()
  // Without a network Firefox would show its copy of this page. So this one stays hidden until there is one ({@link back}).
  if (navigator.onLine === false) return
  // With an entry that was written, browsers ask for the page with a GET. Else it could be the answer to a form, which
  // a reload would send once more, with the cookie of whoever is signed in now. Without the `#`: that would only scroll.
  if (inEntry) location.reload()
  else location.replace((url ?? location.href).replace(/#.*/, ''))
}

/**
 * For the next document: the last sign-out before it was asked for, and when
 * that was. By the clock of `timeOrigin`, which is not that of `Date.now()`:
 * it stands still while a computer sleeps.
 */
const note = (stamp: string): void => void tried(() => sessionStorage.setItem(RESET_STAMP, noteOf(stamp)))
const noteOf = (stamp: string): string => `${stamp} ${_resetState().leaves}`
const diskStamp = (): string => _localStorage()?.getItem(RESET_STAMP) ?? ''

const now = (): number => performance.timeOrigin + performance.now()

/**
 * Whether this document was asked for after that sign-out, by {@link load}. Not
 * one that the app went to before it, whose answer may show the user. The second
 * in a row takes its word for it: where the clocks differ that would never end.
 */
function isNoNews(stamp: string): boolean {
  const [known, asked] = sessionStorage.getItem(RESET_STAMP)?.split(' ') ?? []

  return known === stamp && (Number(asked) <= performance.timeOrigin || row.nth > 1)
}

/** Whether {@link load} asked for the next document and nobody has used this one since. Not for ever: the visitor may have chosen to stay. */
const isLeaving = (): boolean => now() - (_resetState().leaves ?? 0) < NEW_MS

/**
 * @internal Whether a sign-out on this page is none that the other tabs have to
 * know of: nobody was signed in here since the last one. It was just loaded
 * because of that ({@link _isLoadedAgain}), or it leaves because of it. Two tabs
 * that sign out whenever they load would load each other for ever, and take the
 * page from a user who has just signed in in one of them.
 */
export const _isNobodys = (): boolean => _isLoadedAgain() || (isLeaving() && _userStamp(_localStorage()) === undefined)

/** @internal This page has told the other tabs of a sign-out. The next document was asked for after the page had been cleared: to it that is no news. */
export function _hasStamped(stamp: string): void {
  if (isLeaving()) note(stamp)
}

function tried<T>(step: () => T): T | undefined {
  try {
    return step()
  } catch {
    return undefined
  }
}

/** When this document had loaded, if the one before loaded it, however long that took. It counts for this one only. */
function whenLoaded(): number | undefined {
  const mark = takeMarks() ?? '0'
  const text = mark.slice(1)
  row.nth = Number(mark[0])
  // oxlint-disable-next-line no-console
  if (process.env.NODE_ENV !== 'production' && text) console.error(`This page was loaded after a sign-out that failed in the page before it:\n${text}`)

  return row.nth ? loadedAt() : undefined
}

/** How many documents in a row {@link load} loaded, up to this one. */
const row = { nth: 0 }

/** What {@link load} left for the next document: how many it is in a row, then the text of what failed, where not only the history has it. */
function takeMarks(): string | undefined {
  const { [RESET_STAMP]: inEntry, ...state } = (globalThis.history?.state ?? {}) as Record<string, unknown>
  if (inEntry) tried(() => history.replaceState(state, ''))
  const text = tried(() => sessionStorage.getItem(LOADED))
  if (!text) return inEntry ? String(inEntry) : undefined
  sessionStorage.removeItem(LOADED)

  return text
}

/** Now, while it still loads. An app can load `resetScope` much later: by then somebody has worked in this document. */
function loadedAt(): number {
  const [page] = performance.getEntriesByType('navigation') as PerformanceNavigationTiming[]

  return page?.loadEventEnd ? performance.timeOrigin + page.loadEventEnd : Date.now()
}

const LOADED = 'pyreon:reset-loaded'
/** Development: a page load empties the console, so the next document says once more what failed. */
const failed = { text: '' }
export const _keepWhatFailed = (text: string): void => void (failed.text = text)

/** How long a document counts as just loaded. */
const NEW_MS = 30_000

/**
 * @internal Whether this document was just loaded because of a sign-out, and
 * nobody has used it yet. Everything was cleared before it began, and memory
 * went with the last one: what fails to clear here holds nothing of that user.
 */
export function _isLoadedAgain(): boolean {
  return Date.now() - (_resetState().startedOver ?? 0) < NEW_MS
}

/** @internal Somebody uses this page, or has signed in on it: from now on it is one like any other. */
export function _isUsed(): void {
  forget()
  if (!hidden.el) putBack()
}

const forget = (): void => void Object.assign(_resetState(), { startedOver: undefined, leaves: undefined })
