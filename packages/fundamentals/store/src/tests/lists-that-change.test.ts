import { batch, signal } from '@pyreon/reactivity'
import { afterEach, describe, expect, it } from 'vitest'
import { onStoreChange } from '../devtools'
import { addStorePlugin, defineStore, resetAllStores, type MutationInfo } from '../index'

/**
 * A listener may add and remove listeners while the store calls them. One that
 * is added waits for the next change, one that is removed before its turn is not
 * called. Every listener here stops the test after 20 calls, so a walk without
 * end fails at once.
 */
const LIMIT = 20

function guard() {
  let calls = 0

  return () => {
    if (++calls > LIMIT) throw new Error(`more than ${LIMIT} calls`)
  }
}

const useCounter = defineStore('counter', () => {
  const count = signal(0)

  return { count, inc: () => count.update((n) => n + 1) }
})

type Listener = () => void
type Listen = (listener: Listener) => () => void

/** The three places where a store calls listeners, and what makes it call them. */
const channels: Record<string, () => { listen: Listen; change: () => void }> = {
  subscribe: () => {
    const counter = useCounter()

    return { listen: (fn) => counter.subscribe(fn), change: () => counter.store.inc() }
  },
  onAction: () => {
    const counter = useCounter()

    return { listen: (fn) => counter.onAction(fn), change: () => counter.store.inc() }
  },
  onStoreChange: () => {
    let id = 0
    const change = () => {
      defineStore(`store-${id++}`, () => ({ value: signal(0) }))()
    }

    return { listen: onStoreChange, change }
  },
}

const stops: (() => void)[] = []

afterEach(() => {
  for (const stop of stops.splice(0)) stop()
  resetAllStores()
})

describe.each(Object.keys(channels))('%s with listeners that change the listeners', (name) => {
  it('calls one that subscribes again once per change', () => {
    const { listen, change } = channels[name]!()
    const tick = guard()
    const seen: string[] = []
    let stop = () => {}
    const again = () => {
      tick()
      seen.push('again')
      stop()
      stop = listen(again)
    }
    stop = listen(again)
    stops.push(() => stop(), listen(() => seen.push('other')))

    change()
    expect(seen.sort()).toEqual(['again', 'other'])
    change()
    expect(seen).toHaveLength(4)
  })

  it('calls one that is added with the next change', () => {
    const { listen, change } = channels[name]!()
    const seen: string[] = []
    let once = true
    stops.push(
      listen(() => {
        if (once) stops.push(listen(() => seen.push('added')))
        once = false
      }),
      listen(() => {}),
    )

    change()
    expect(seen).toEqual([])
    change()
    expect(seen).toEqual(['added'])
  })

  it('does not call one that is removed before its turn', () => {
    const { listen, change } = channels[name]!()
    const seen: string[] = []
    let stopSecond = () => {}
    stops.push(listen(() => stopSecond()))
    stopSecond = listen(() => seen.push('second'))
    stops.push(stopSecond)

    change()
    expect(seen).toEqual([])
  })
})

describe('a plugin that changes the plugins', () => {
  it('does not make the next one be skipped when it removes itself', () => {
    const seen: string[] = []
    const stop = addStorePlugin(() => {
      seen.push('first')
      stop()
    })
    stops.push(stop, addStorePlugin(() => void seen.push('second')))

    useCounter()
    expect(seen).toEqual(['first', 'second'])

    resetAllStores()
    useCounter()
    expect(seen).toEqual(['first', 'second', 'second'])
  })

  it('runs one that a plugin installs for the current store too', () => {
    const seen: string[] = []
    let once = true
    stops.push(
      addStorePlugin(() => {
        if (once) stops.push(addStorePlugin(() => void seen.push('added')))
        once = false
      }),
    )

    useCounter()
    expect(seen).toEqual(['added'])
    resetAllStores()
    useCounter()
    expect(seen).toEqual(['added', 'added'])
  })

  it('runs one that installs itself again once for each store', () => {
    const seen: string[] = []
    let stop = () => {}
    const again = () => {
      // The store reports what a plugin throws as a warning, so the limit ends
      // the loop and does not throw.
      if (seen.length > 20) return
      seen.push('again')
      stop()
      stop = addStorePlugin(again)
    }
    stop = addStorePlugin(again)
    stops.push(() => stop(), addStorePlugin(() => void seen.push('other')))

    useCounter()
    expect(seen).toEqual(['again', 'other'])
    resetAllStores()
    useCounter()
    expect(seen).toEqual(['again', 'other', 'other', 'again'])
  })

  it('runs the helper that a plugin installs for each store', () => {
    const seen: string[] = []
    stops.push(
      addStorePlugin(() => {
        seen.push('plugin')
        stops.push(addStorePlugin(() => void seen.push('helper')))
      }),
    )

    useCounter()
    expect(seen).toEqual(['plugin', 'helper'])
    resetAllStores()
    seen.length = 0
    useCounter()
    expect(seen).toEqual(['plugin', 'helper', 'helper'])
  })

  it('runs a chain of plugins that install each other', () => {
    const seen: string[] = []
    const third = () => void seen.push('third')
    const second = () => {
      seen.push('second')
      stops.push(addStorePlugin(third))
    }
    stops.push(
      addStorePlugin(() => {
        seen.push('first')
        stops.push(addStorePlugin(second))
      }),
    )

    useCounter()
    expect(seen).toEqual(['first', 'second', 'third'])
  })

  it('runs a plugin that was added twice two times', () => {
    const seen: string[] = []
    const plugin = () => void seen.push('plugin')
    const stopFirst = addStorePlugin(plugin)
    stops.push(stopFirst, addStorePlugin(plugin))

    useCounter()
    expect(seen).toEqual(['plugin', 'plugin'])
    stopFirst()
    resetAllStores()
    useCounter()
    expect(seen).toEqual(['plugin', 'plugin', 'plugin'])
  })
})

describe('the events of a change', () => {
  const usePair = defineStore('pair', () => ({ a: signal(0), b: signal(0) }))
  const text = (mutation: MutationInfo) =>
    mutation.events.map((e) => `${e.key} ${e.oldValue}>${e.newValue}`).join(', ')

  it('a patch inside a subscriber reports only its own changes', () => {
    const pair = usePair()
    const seen: string[] = []
    let once = true
    pair.subscribe((mutation) => {
      seen.push(text(mutation))
      if (!once) return
      once = false
      pair.patch((state) => state.b.set(1))
    })

    pair.patch((state) => state.a.set(1))
    expect(seen).toEqual(['a 0>1', 'b 0>1'])
  })

  it('a patch after a subscriber that threw reports only its own changes', () => {
    const pair = usePair()
    const seen: string[] = []
    let broken = true
    pair.subscribe((mutation) => {
      seen.push(text(mutation))
      if (broken) throw new Error('broken')
    })

    expect(() => pair.patch((state) => state.a.set(1))).toThrow('broken')
    broken = false
    pair.patch((state) => state.b.set(1))
    expect(seen).toEqual(['a 0>1', 'b 0>1'])
  })

  it('keeps the old values when the only subscriber subscribes again in a batch', () => {
    const pair = usePair()
    const tick = guard()
    const seen: string[] = []
    let stop = () => {}
    const again = (mutation: MutationInfo) => {
      tick()
      seen.push(text(mutation))
      stop()
      stop = pair.subscribe(again)
    }
    stop = pair.subscribe(again)

    batch(() => {
      pair.store.a.set(1)
      pair.store.b.set(1)
    })
    expect(seen).toEqual(['a 0>1', 'b 0>1'])

    stop()
    pair.store.a.set(2)
    expect(seen).toHaveLength(2)
  })

  it('stops watching the fields when the only subscriber leaves while it runs', () => {
    const pair = usePair()
    const seen: string[] = []
    const stop = pair.subscribe((mutation) => {
      seen.push(text(mutation))
      stop()
    })

    pair.store.a.set(1)
    pair.store.a.set(2)
    expect(seen).toEqual(['a 0>1'])

    // A new subscriber starts from the current value.
    pair.subscribe((mutation) => seen.push(text(mutation)))
    pair.store.a.set(3)
    expect(seen).toEqual(['a 0>1', 'a 2>3'])
  })
})
