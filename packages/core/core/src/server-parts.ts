/**
 * The parts of the server's page that wait for their code: hydration has left their HTML standing. It counts them, and
 * calls `done` when none is left. `@pyreon/head` keeps what the server wrote for them until then. One `done` is enough:
 * whichever head runs takes away all that nobody has asked for.
 *
 * @internal
 */
export const _serverParts: { waiting: number; done?: (() => void) | undefined } = { waiting: 0 }
