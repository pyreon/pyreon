/** What a control waits with; an own property that dies with the element. */
export const WAIT = Symbol('pyreon.valueWait')

export type Waiting = Element & { [WAIT]?: string | MutationObserver | undefined }

const endWait = (event: Event): void => setValueWait(event.currentTarget as Waiting)

/**
 * A control that could not take the app's value waits for it: a range whose
 * `max` still cuts it (`wait` is what the browser made of it), a select without
 * such an option (the observer of its options). The wait ends when the user
 * changes the control or the app writes again (no `wait`), so nothing overrides
 * the user later.
 */
export function setValueWait(el: Waiting, wait?: string | MutationObserver): void {
  const was = el[WAIT]
  if (was === wait) return
  if (typeof was === 'object') was.disconnect()
  // Capture: they run before the app's own handler, whose write may wait again.
  for (const type of ['input', 'change']) {
    if (wait === undefined) el.removeEventListener(type, endWait, true)
    else el.addEventListener(type, endWait, true)
  }

  el[WAIT] = wait
}
