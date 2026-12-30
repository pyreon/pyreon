import { effect } from './effect'
import { _currentScope } from './scope'

/** Hands the options of a hook to `use`: now, and again when a signal that they read has changed. */
type Follow<O> = (use: (options: O) => void) => void

const start = <O>(options: () => O, use: (options: O) => void): void => void effect(() => use(options()))

/**
 * @internal `_lastingWith` for a hook that follows its options, a function: a query, a table. `make` gets a `follow` to call once.
 * The next run of a body brings other options, and `use` gets them where the body calls the hook. So the body reads what follows
 * from its own options, and one that brings new objects in each run (`data: []`) does not ask for another run.
 */
export function _lastingOn<O, T>(hook: unknown, options: () => O, make: (follow: Follow<O>) => T): T {
  const scope = _currentScope()

  return scope?._lastOn ? scope._lastOn(hook, options, make, start) : make((use) => start(options, use))
}
