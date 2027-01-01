/**
 * The parts of the server's page that nobody has taken over yet: hydration left the HTML of a part standing whose code still
 * loads, or a head has not written yet. `@pyreon/head` keeps what the server wrote for them until none is left, then `done`
 * runs. One `done` is enough: whichever head runs takes away all that nobody has asked for.
 *
 * @internal
 */
export const _serverParts: { waiting: number; done?: (() => void) | undefined } = { waiting: 0 }

/** @internal One part more that waits (1), or one less (-1). */
export function _countServerPart(by: number): void {
  _serverParts.waiting += by
  const { done } = _serverParts
  if (_serverParts.waiting || !done) return
  _serverParts.done = undefined
  done()
}
