import { describe, expect, it } from 'vitest'
import {
  addMiddleware,
  applyPatch,
  applySnapshot,
  arrayOf,
  destroy,
  getSnapshot,
  isAlive,
  model,
  onAction,
  onPatch,
  onSnapshot,
  type MiddlewareFn,
  type Patch,
} from '../index'
import { onModelChange, registerInstance, unregisterInstance } from '../devtools'

/**
 * The app may change a list while state-tree walks it: record patches into the
 * list that is applied, or add and remove listeners inside a listener. Every
 * listener here stops the test after 20 calls, so a walk without end fails at
 * once instead of filling the memory.
 */
const LIMIT = 20

function guard() {
  let calls = 0
  return () => {
    if (++calls > LIMIT) throw new Error(`more than ${LIMIT} calls`)
  }
}

const Counter = model({ state: { count: 0, name: 'a' } }).actions((self) => ({
  inc: () => self.count.update((n) => n + 1),
}))

const settled = () => new Promise<void>((resolve) => queueMicrotask(resolve))

describe('applyPatch with a listener that records into the same list', () => {
  it('applies the patches it was given and ends', () => {
    const counter = Counter.create()
    const history: Patch[] = []
    const tick = guard()
    onPatch(counter, (patch) => {
      tick()
      history.push(patch)
    })
    counter.inc()
    counter.inc()

    const given = [...history]
    applySnapshot(counter, { count: 0, name: 'a' })
    history.length = 0
    history.push(...given)

    applyPatch(counter, history)

    expect(counter.count()).toBe(2)
    // The two given patches, and the two that applying them reported.
    expect(history.map((patch) => patch.value)).toEqual([1, 2, 1, 2])
  })

  it('applies every given patch when a listener empties the list', () => {
    const counter = Counter.create()
    const list: Patch[] = [
      { op: 'replace', path: '/count', value: 5 },
      { op: 'replace', path: '/name', value: 'b' },
    ]
    onPatch(counter, () => {
      list.length = 0
    })

    applyPatch(counter, list)

    expect(getSnapshot(counter)).toEqual({ count: 5, name: 'b' })
  })
})

describe('listeners that change the listeners', () => {
  const subscribe = {
    onPatch: (counter: object, listener: () => void) => onPatch(counter, listener),
    onSnapshot: (counter: object, listener: () => void) => onSnapshot(counter, listener),
  }

  for (const [name, on] of Object.entries(subscribe)) {
    it(`${name}: one that subscribes again is called once per change`, async () => {
      const counter = Counter.create()
      const tick = guard()
      let calls = 0
      let stop = () => {}
      const again = () => {
        tick()
        calls++
        stop()
        stop = on(counter, () => again())
      }
      stop = on(counter, () => again())
      on(counter, () => {}) // a second listener, so that the set is walked

      counter.inc()
      await settled()
      expect(calls).toBe(1)

      counter.inc()
      await settled()
      expect(calls).toBe(2)
    })

    it(`${name}: one that is removed before its turn is not called`, async () => {
      const counter = Counter.create()
      let removed = 0
      let stopSecond = () => {}
      on(counter, () => stopSecond())
      stopSecond = on(counter, () => {
        removed++
      })

      counter.inc()
      await settled()
      expect(removed).toBe(0)
    })

    it(`${name}: one that is added waits for the next change`, async () => {
      const counter = Counter.create()
      let added = 0
      let once = true
      on(counter, () => {
        if (once) on(counter, () => added++)
        once = false
      })
      on(counter, () => {})

      counter.inc()
      await settled()
      expect(added).toBe(0)

      counter.inc()
      await settled()
      expect(added).toBe(1)
    })
  }

  it('onModelChange: one that subscribes again is called once per change', () => {
    const tick = guard()
    let calls = 0
    let stop = () => {}
    const again = () => {
      tick()
      calls++
      stop()
      stop = onModelChange(() => again())
    }
    stop = onModelChange(() => again())
    const stopOther = onModelChange(() => {})

    registerInstance('lists-that-change', Counter.create())
    expect(calls).toBe(1)

    stop()
    stopOther()
    unregisterInstance('lists-that-change')
  })
})

describe('a listener of a child that changes the list which holds the child', () => {
  it('gives the parent one patch for the change of the child', () => {
    const Todo = model({ state: { id: 0, done: false } })
    const List = model({ state: { todos: arrayOf(Todo) } })
    const list = List.create({
      todos: [
        { id: 1, done: false },
        { id: 2, done: false },
      ],
    })
    const [first] = list.todos()
    const tick = guard()
    const paths: string[] = []
    let once = true
    onPatch(first!, () => {
      tick()
      if (once) list.todos.update((todos) => [...todos].reverse())
      once = false
    })
    onPatch(list, (patch) => paths.push(patch.path))

    first!.done.set(true)
    expect(paths.filter((path) => path.endsWith('/done'))).toHaveLength(1)
    expect(paths.filter((path) => path === '/todos')).toHaveLength(1)
  })
})

describe('a middleware that changes the middlewares', () => {
  it('does not skip the next one when it removes itself', () => {
    const counter = Counter.create()
    const seen: string[] = []
    const stop = addMiddleware(counter, (call, next) => {
      seen.push('first')
      stop()
      return next(call)
    })
    addMiddleware(counter, (call, next) => {
      seen.push('second')
      return next(call)
    })

    counter.inc()
    expect(seen).toEqual(['first', 'second'])
    expect(counter.count()).toBe(1)

    counter.inc()
    expect(seen).toEqual(['first', 'second', 'second'])
  })

  it('runs one that is added with the next action', () => {
    const counter = Counter.create()
    const seen: string[] = []
    let once = true
    addMiddleware(counter, (call, next) => {
      if (once) {
        once = false
        addMiddleware(counter, (c, n) => {
          seen.push('added')
          return n(c)
        })
      }

      return next(call)
    })

    counter.inc()
    expect(seen).toEqual([])
    counter.inc()
    expect(seen).toEqual(['added'])
  })

  it('does not run one that was removed since the call began', () => {
    const counter = Counter.create()
    const seen: string[] = []
    let stopSecond = () => {}
    addMiddleware(counter, (call, next) => {
      seen.push('first')
      stopSecond()

      return next(call)
    })
    stopSecond = addMiddleware(counter, (call, next) => {
      seen.push('second')

      return next(call)
    })
    onAction(counter, () => seen.push('third'))

    counter.inc()
    expect(seen).toEqual(['first', 'third'])
    expect(counter.count()).toBe(1)
  })

  it('runs no other one after a middleware destroyed the instance', () => {
    const counter = Counter.create()
    const seen: string[] = []
    addMiddleware(counter, (call, next) => {
      seen.push('first')
      destroy(counter)

      return next(call)
    })
    onAction(counter, () => seen.push('second'))

    counter.inc()
    expect(seen).toEqual(['first'])
  })

  it('removes the registration that the function belongs to', () => {
    const counter = Counter.create()
    const seen: string[] = []
    const same: MiddlewareFn = (call, next) => {
      seen.push('same')

      return next(call)
    }
    addMiddleware(counter, same)
    addMiddleware(counter, (call, next) => {
      seen.push('other')

      return next(call)
    })
    const stopLast = addMiddleware(counter, same)

    stopLast()
    counter.inc()
    expect(seen).toEqual(['same', 'other'])
  })

  it('removes only one registration of a middleware that was added twice', () => {
    const counter = Counter.create()
    let calls = 0
    const count: MiddlewareFn = (call, next) => {
      calls++
      return next(call)
    }
    const stop = addMiddleware(counter, count)
    addMiddleware(counter, count)

    stop()
    counter.inc()
    expect(calls).toBe(1)
  })
})

describe('destroy while handlers run', () => {
  it('runs beforeDestroy once when the handler destroys the instance again', () => {
    const seen: number[] = []
    const tick = guard()
    let instance: object | undefined
    const Timer = model({ state: { count: 0 } })
      .actions((self) => ({ inc: () => self.count.update((n) => n + 1) }))
      .lifecycle((self) => ({
        beforeDestroy: () => {
          tick()
          // Still alive for its own handler: the action works.
          self.inc()
          seen.push(self.count())
          destroy(instance!)
        },
      }))
    const timer = Timer.create()
    instance = timer

    destroy(timer)
    expect(seen).toEqual([1])
    expect(isAlive(timer)).toBe(false)

    destroy(timer)
    expect(seen).toEqual([1])
  })

  it('ends when the handler of a child destroys the parent', () => {
    const tick = guard()
    let parent: object | undefined
    const Child = model({ state: { id: 1 } }).lifecycle(() => ({
      beforeDestroy: () => {
        tick()
        destroy(parent!)
      },
    }))
    const Parent = model({ state: { child: Child } })
    const instance = Parent.create()
    parent = instance
    const child = instance.child()

    destroy(instance)
    expect(isAlive(instance)).toBe(false)
    expect(isAlive(child)).toBe(false)
  })

  it('destroys a child that the handler of another child adds', () => {
    let whenFirstGoes = () => {}
    const First = model({ state: { id: 1 } }).lifecycle(() => ({
      beforeDestroy: () => whenFirstGoes(),
    }))
    const Second = model({ state: { id: 2 } })
    const parent = model({ state: { first: First, second: Second } }).create()
    const replaced = parent.second()
    const late = Second.create()
    whenFirstGoes = () => parent.second.set(late)

    destroy(parent)
    expect(isAlive(late)).toBe(false)
    // This one left the tree before its turn.
    expect(isAlive(replaced)).toBe(true)
  })

  it('in afterCreate: the lifecycle blocks after it do not start', () => {
    const seen: string[] = []
    const instance = model({ state: { id: 1 } })
      .lifecycle((self) => ({
        afterCreate: () => {
          seen.push('first created')
          destroy(self)
        },
        beforeDestroy: () => seen.push('first destroyed'),
      }))
      .lifecycle(() => {
        seen.push('second')

        return { afterCreate: () => seen.push('second created') }
      })
      .create()

    expect(isAlive(instance)).toBe(false)
    expect(seen).toEqual(['first created', 'first destroyed'])
  })

  it('in a lifecycle block itself: its afterCreate does not run', () => {
    const seen: string[] = []
    model({ state: { id: 1 } })
      .lifecycle((self) => {
        destroy(self)

        return { afterCreate: () => seen.push('created') }
      })
      .create()

    expect(seen).toEqual([])
  })

  it('does not repeat the handlers that returned before one that threw', () => {
    const seen: string[] = []
    let broken = true
    const handler = (name: string, fails = false) => () => ({
      beforeDestroy: () => {
        seen.push(name)
        if (fails && broken) throw new Error(`${name} failed`)
      },
    })
    const instance = model({ state: { id: 1 } })
      .lifecycle(handler('first'))
      .lifecycle(handler('second', true))
      .lifecycle(handler('third'))
      .create()

    expect(() => destroy(instance)).toThrow('second failed')
    broken = false
    destroy(instance)
    expect(seen).toEqual(['third', 'second', 'second', 'first'])
    expect(isAlive(instance)).toBe(false)
  })

  it('can be called again after a handler that threw', () => {
    let broken = true
    const Fragile = model({ state: { id: 1 } }).lifecycle(() => ({
      beforeDestroy: () => {
        if (broken) throw new Error('not yet')
      },
    }))
    const instance = Fragile.create()

    expect(() => destroy(instance)).toThrow('not yet')
    expect(isAlive(instance)).toBe(true)

    broken = false
    destroy(instance)
    expect(isAlive(instance)).toBe(false)
  })
})
