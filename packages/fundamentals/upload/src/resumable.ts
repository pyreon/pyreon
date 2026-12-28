import { toUploadError, uploadError } from './errors'
import { stopReason } from './xhr-part'
import type { TransportContext } from './types'

/** What an attempt learns about the upload it continues. */
export interface Saved {
  /** The error to go by when the attempt fails with `error`. Set by `partsOf` when the server called a finished upload gone. */
  cause?: (error: unknown) => unknown
}

/** What a transport can do with one upload on its server; `S` is the state it saves for it. */
export interface Resumable<S> {
  /** Start a new upload on the server. */
  create(): Promise<S>
  /** Send what the server does not have yet, and finish. With `saved`, `state` is from an earlier attempt: ask the server first. */
  send(state: S, saved?: Saved): Promise<unknown>
  /** Ask the server to throw the upload away. Not awaited, and its failure is ignored. */
  forget(state: S): Promise<unknown> | undefined
}

/** Whether a request failed because the server does not have the upload (any more): 404 or 410. */
function isGone(error: unknown): boolean {
  const status = (error as { status?: unknown } | null | undefined)?.status

  return status === 404 || status === 410
}

/** Whether `n` is the number of one of `total` parts, counted from `first`. */
export const isPart = (n: unknown, total: number, first = 0): boolean => Number.isInteger(n) && (n as number) >= first && (n as number) < first + total

/** The parts of a saved upload: what this client sent, and how to ask the server what it has. */
export interface Parts<P> {
  ask(): Promise<P[]>
  sent: P[]
  /** How many parts the file has, and the number of the first one. */
  total: number
  first: number
  numberOf(part: P): unknown
}

/**
 * The parts the server has of a saved upload, each once. A list with anything that is not a part of this file is about other
 * parts than this client counts, so nothing in it is used and every part is sent.
 *
 * When the server answers that the upload is gone although every part was sent, only the answer to the request that finished it
 * may be lost: go on with the parts that were sent, so that it is asked to finish once more. A server that kept the result
 * answers it. When it refuses for good, whatever the status, the upload is gone as it said first, and a new one starts: asking
 * the same two questions again would never end. A server that is only busy is asked again, and so is one that did not answer (an
 * error with no status): only an answer can say that the upload is not known.
 */
export async function partsOf<P>(saved: Saved, { ask, sent, total, first, numberOf }: Parts<P>): Promise<P[]> {
  try {
    const parts = new Map((await ask()).map((part) => [numberOf(part), part]))

    return [...parts.keys()].every((n) => isPart(n, total, first)) ? [...parts.values()] : []
  } catch (error) {
    if (!isGone(error) || sent.length < total) throw error
    saved.cause = (later) => {
      const { status, retryable } = toUploadError(later)

      return status === undefined || retryable ? later : error
    }

    return sent
  }
}

/**
 * One attempt of a resumable upload: continue the saved one, or start a new one. The rule for all resumable transports when a
 * request about an upload answers 404 or 410: that upload is gone, so its saved state is dropped. A saved upload is then
 * replaced by a new one in the same attempt. An upload this attempt started itself is not, because the next one may vanish the
 * same way: the attempt fails, and a retry of the file starts a new upload.
 */
export async function resumable<S>(ctx: TransportContext, saved: S | null, upload: Resumable<S>): Promise<unknown> {
  let state = saved
  let unsaved = false
  const known: Saved = {}
  const drop = (error: unknown): boolean => {
    if (state === null || !isGone(error)) return false
    ctx.saveResumeState(undefined)

    return true
  }

  try {
    if (state !== null) {
      try {
        return await upload.send(state, known)
      } catch (error) {
        if (ctx.signal.aborted || !drop(known.cause === undefined ? error : known.cause(error))) throw error
        state = null
      }
    }
    state = await upload.create()
    // Stopped while the upload was started (a pause too): its state is not taken any more, so nothing would continue it.
    unsaved = ctx.signal.aborted
    if (unsaved) throw uploadError('aborted', 'The upload was cancelled.')

    return await upload.send(state)
  } catch (error) {
    const reason = stopReason(ctx)

    drop(error)
    if (state !== null && (unsaved || reason === 'cancel' || reason === 'remove')) void upload.forget(state)?.catch(() => {})
    throw error
  }
}
