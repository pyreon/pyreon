/**
 * Call the listeners that are subscribed now, each at most once.
 *
 * A listener may change the set while it is walked. One that is added waits for
 * the next call (a walk of the live set would visit it at once, and a listener
 * that unsubscribes and subscribes again would be visited without end). One that
 * is removed before its turn is not called.
 */
export function callListeners<A extends unknown[]>(
  listeners: Set<(...args: A) => void>,
  ...args: A
): void {
  // One listener is the common case, and it needs no copy.
  if (listeners.size === 1) {
    for (const listener of listeners) {
      listener(...args)
      return
    }
  }
  for (const listener of [...listeners]) if (listeners.has(listener)) listener(...args)
}
