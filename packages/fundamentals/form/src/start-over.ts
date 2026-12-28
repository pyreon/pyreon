import { isServer } from '@pyreon/reactivity'
import { _currentScope, _held, _holdsInstance, type Holder } from '@pyreon/reactivity/internal'

/** Starts one thing over. What it returns runs once more at the end of the reset. */
type StartOver = () => (() => void) | void
type Kit = Parameters<Holder>[0]

/** After every other holder; and again when the app's own async resets are done too. */
const atLast = (kit: Kit, startOver: StartOver): void =>
  void kit.last.push(() => {
    const again = startOver()
    if (again) kit.shown.push(again)
  })

/**
 * What starts over when the user signs out, until its component leaves. One
 * holder for all of them: a registration each costs the square of their number.
 */
const mounted = /* @__PURE__ */ _held(new Set<StartOver>(), (kit, all) => {
  for (const startOver of all) atLast(kit, startOver)
})

/** A function of its own, so that what it returns does not hold the owner. */
const weakly =
  <T>(startOver: (owner: T) => ReturnType<StartOver>): Holder<T> =>
  (kit, owner) =>
    atLast(kit, () => startOver(owner))

/**
 * Run `startOver(owner)` in the last phase of `resetScope()`, when the stores
 * and what the app clears itself hold nothing of the user any more. For as long
 * as the component made here is mounted. Made outside one, for as long as
 * somebody uses `owner`: so make `startOver` where it cannot see `owner`, a
 * closure holds everything around it.
 */
export function startsOver<T extends object>(owner: T, startOver: (owner: T) => ReturnType<StartOver>): void {
  if (isServer) return
  const scope = _currentScope()
  if (scope === null) return _holdsInstance(owner, weakly(startOver))
  const run = () => startOver(owner)
  mounted.add(run)
  scope.add(() => mounted.delete(run))
}
