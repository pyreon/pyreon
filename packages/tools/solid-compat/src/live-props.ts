import { batch, type Signal, signal } from '@pyreon/reactivity'
import { _t } from '@pyreon/reactivity/internal'

interface State {
  /** The props of the last render of the parent. */
  now: object
  /** One signal for each prop that an effect or a memo has read. */
  followed: Map<PropertyKey, Signal<unknown>>
}

/** What tells one render from the next: the value, or the getter of a live prop. */
function partOf({ now }: State, key: PropertyKey): unknown {
  const prop = Object.getOwnPropertyDescriptor(now, key)

  return prop?.get ?? prop?.value
}

function follow(state: State, key: PropertyKey): void {
  let part = state.followed.get(key)
  if (!part) {
    part = signal<unknown>(partOf(state, key))
    state.followed.set(key, part)
  }
  part()
}

const handler: ProxyHandler<State> = {
  get(state, key) {
    if (_t.e !== null) follow(state, key)

    return Reflect.get(state.now, key)
  },
  set: ({ now }, key, value) => Reflect.set(now, key, value),
  has: ({ now }, key) => key in now,
  ownKeys: ({ now }) => Reflect.ownKeys(now),
  // `splitProps` and `mergeProps` take the getter along, so their results are live too
  getOwnPropertyDescriptor: (state, key) =>
    Object.hasOwn(state.now, key)
      ? { get: () => handler.get?.(state, key, state), enumerable: true, configurable: true }
      : undefined,
}

/**
 * The props of a component that is kept while its parent renders again. It has
 * one object for them, as in Solid: an effect or a memo made at the first render
 * reads the props of the last one, and runs again when a prop it read changes.
 */
export interface LiveProps {
  props: object
  take: (next: object) => void
}

export function liveProps(first: object): LiveProps {
  const state: State = { now: first, followed: new Map() }

  return {
    props: new Proxy(state, handler),
    take(next) {
      state.now = next
      batch(() => {
        for (const [key, part] of state.followed) part.set(partOf(state, key))
      })
    },
  }
}
