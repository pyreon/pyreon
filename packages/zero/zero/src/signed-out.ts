/**
 * What the page does when an answer ended the session (signed-out-mark.ts):
 * `resetScope('user')`, before anything else happens with that answer.
 *
 * Every caller checks `__ZERO_SESSION__` inline before it calls in here. It is
 * `false` in an app that does not use `@pyreon/zero/session`
 * (client-flags-plugin.ts), whose client then carries none of this. Nothing
 * of the router here: an islands-only page loads this module too.
 */
import { registerReset, resetScope } from '@pyreon/reactivity'
import { _resetBeforeStart } from '@pyreon/reactivity/internal'
import type { ActionAnswer } from './action-wire'
import { removeMark, SIGNED_OUT_HEADER } from './signed-out-mark'

/** Runs `reset` and takes the mark off. Says whether everything was cleared. */
async function clear(reset: () => Promise<void>): Promise<boolean> {
  // In the step that clears, not before it: a tab that closes earlier leaves the mark for the next page. Nor after it:
  // the other tabs load again in that moment.
  const unregister = registerReset(removeMark)
  try {
    await reset()
    return true
  } catch (err) {
    // oxlint-disable-next-line no-console
    console.error('[Pyreon] The session ended, but not everything was cleared:', err)
    return false
  } finally {
    unregister()
  }
}

/**
 * Clear the page when this response ended the session. Returns the answer to
 * go on with, or `null` when it did not end one. A reset that failed loads the
 * page again; an answer that says where to go is loaded instead.
 */
export async function afterSignOut(answer: ActionAnswer, response: Response | undefined): Promise<ActionAnswer | null> {
  if (!response?.headers.has(SIGNED_OUT_HEADER)) return null

  if (await clear(() => resetScope('user'))) return answer

  return answer.kind === 'redirect' ? { ...answer, document: true } : answer
}

/**
 * Start a page that loaded after a sign-out (a link, a form without
 * JavaScript): memory went with the old document, what the user stored did
 * not. So that goes first, then `start` runs. Returns the page's cleanup.
 */
export function startSignedOut(start: () => () => void): () => void {
  let stop: (() => void) | undefined
  let disposed = false
  void clear(_resetBeforeStart).then(() => {
    if (!disposed) stop = start()
  })

  return () => {
    disposed = true
    stop?.()
  }
}
