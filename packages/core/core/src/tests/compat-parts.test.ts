/**
 * The parts of a hook that last over the runs of a body, without a layer. What the hooks of the packages do with them is tested
 * against the React layer (`pyreon-hooks-last*.test.ts` there).
 */
import { effect, effectScope, type EffectScope, onScopeDispose, signal } from '@pyreon/reactivity'
import { _lasting, _lastingOn, _lastingWith } from '@pyreon/reactivity/internal'
import { beforeEach, describe, expect, it } from 'vitest'
import { _endParts, _lendParts, _nextParts, _showParts, type PartsHolder } from '../compat-parts'
import { h } from '../h'
import type { ComponentFn } from '../types'

/** Make a value in a scope of its own, as a layer does. */
const outlive = <T>(make: () => T): { value: T; scope: EffectScope } => {
  const scope = effectScope()

  return { value: scope.runInScope(make), scope }
}

/** The smallest layer: it runs a body again, and says whether the page shows that run. */
function component<P>(body: (given: P) => void): { run: (given: P, isShown?: boolean) => void; end: () => void } {
  const x: PartsHolder = {}

  return {
    run(given, isShown = true) {
      const scope = effectScope()
      const parts = _lendParts(x, scope, outlive)
      scope.runInScope(() => body(given))
      _nextParts(x, parts)
      if (isShown) _showParts(x)
    },
    end: () => _endParts([...(x.parts ?? []), ...(x.nextParts ?? [])]),
  }
}

let made = 0
let open: number[] = []

/** Says that a part was made, and when it ends. */
const count = (): number => {
  const id = ++made
  open.push(id)
  onScopeDispose(() => void open.splice(open.indexOf(id), 1))

  return id
}

beforeEach(() => {
  made = 0
  open = []
})

describe('_lasting', () => {
  const hook = (): void => {}
  const other = (): void => {}

  it('makes a part once, and tells it what each run gives', () => {
    const seen: string[] = []
    const { run, end } = component<string>((given) => {
      _lasting(hook, given, (now) => {
        effect(() => void seen.push(now()))

        return count()
      })
    })
    run('a')
    run('b')
    run('b')
    expect([made, seen]).toEqual([1, ['a', 'b']])
    end()
    expect(open).toEqual([])
  })

  it('tells two calls of a hook apart by their order, and hooks with a list by its members', () => {
    const got: number[][] = []
    const editors = [{}, {}] as const
    const { run } = component<object>((editor) => {
      got.push([_lasting(hook, 0, count), _lasting(hook, 0, count), _lasting([other, editor], 0, count)])
    })
    run(editors[0])
    run(editors[0])
    run(editors[1])
    expect(got).toEqual([
      [1, 2, 3],
      [1, 2, 3],
      [1, 2, 4],
    ])
    expect(open).toEqual([1, 2, 4])
  })

  it('ends a part with the first run that does not call the hook', () => {
    const { run } = component<boolean>((calls) => {
      if (calls) _lasting(hook, 0, count)
    })
    run(true)
    run(false)
    expect(open).toEqual([])
    run(true)
    expect(open).toEqual([2])
  })

  it('ends what a run has made that is never shown, and keeps the rest as the page has it', () => {
    let now!: () => string
    const { run, end } = component<string>((given) => {
      _lasting(hook, given, (what) => {
        now = what

        return count()
      })
      if (given === 'waits') _lasting(other, 0, count)
    })
    run('shown')
    run('waits', false)
    expect([now(), open]).toEqual(['shown', [1, 2]])
    run('next', false)
    expect([now(), open]).toEqual(['shown', [1]])
    run('last')
    expect([now(), open]).toEqual(['last', [1]])
    end()
    expect(open).toEqual([])
  })

  it('says that there is nothing to show when no run is waiting', () => {
    const x: PartsHolder = {}
    _showParts(x)
    expect(x).toEqual({ nextParts: null })
  })
})

describe('_lastingWith', () => {
  /** Run a hook with each of `given`, and hand its options to `look` after the last one. */
  function options<O>(...given: O[]): O {
    let held!: O
    const { run } = component<O>((now) => {
      _lastingWith('hook', now, (all) => {
        held = all
      })
    })
    for (const now of given) run(now)

    return held
  }

  it('calls the function of the last run, and it is the same function for the hook', () => {
    const all = options<{ onSubmit?: (n: number) => string }>({ onSubmit: (n) => `first ${n}` }, { onSubmit: (n) => `last ${n}` })
    const { onSubmit } = all
    expect(onSubmit!(1)).toBe('last 1')
    expect(all.onSubmit).toBe(onSubmit)
  })

  it('gives nothing for a function that the last run has left out', () => {
    let held!: { onDrop?: () => string }
    const { run } = component<{ onDrop?: () => string }>((now) => {
      _lastingWith('hook', now, (all) => {
        held = all
        void all.onDrop
      })
    })
    run({ onDrop: () => 'dropped' })
    const { onDrop } = held
    run({})
    expect(onDrop!()).toBeUndefined()
    expect('onDrop' in held).toBe(false)
  })

  it('reads data as it is, and goes into an object that holds functions', () => {
    const data = { name: 'Ann' }
    const validate = (text: string) => ({ validators: { name: () => text }, data })
    const all = options(validate('first'), validate('last'))
    const { validators } = all
    expect(validators.name()).toBe('last')
    expect(all.validators).toBe(validators)
    expect(all.data).toBe(data)
  })

  it('has the names of the last run', () => {
    const all = options<Record<string, number>>({ a: 1 }, { b: 2, c: 3 })
    expect(Object.keys(all)).toEqual(['b', 'c'])
    expect({ ...all }).toEqual({ b: 2, c: 3 })
    expect(['a' in all, 'b' in all, Object.hasOwn(all, 'a')]).toEqual([false, true, false])
  })

  it('takes a function for all the options, with its members', () => {
    const [first, last] = [signal('first'), signal('last')]
    const all = options(first, last)
    expect(all()).toBe('last')
    expect([all.peek(), 'peek' in all, 'nothing' in all]).toEqual(['last', true, false])
    const labelled = options<(() => number) & { label: string }>(Object.assign(() => 0, { label: 'one' }), Object.assign(() => 1, { label: 'two' }))
    expect([labelled(), labelled.label]).toEqual([1, 'two'])
  })

  it('answers for options that the last run has left out as a whole', () => {
    const none = options<(() => number) | undefined>(() => 1, undefined)
    expect([none!(), 'name' in none!, none!.length]).toEqual([undefined, false, undefined])
    const empty = options<{ a: number } | undefined>({ a: 1 }, undefined)
    expect([empty!.a, Object.keys(empty!)]).toEqual([undefined, []])
  })

  it.each([['a word', 'word'], ['a list', [1]], ['nothing', undefined]])('gives %s as it is', (_, given) => {
    expect(options<unknown>(given)).toBe(given)
  })

  it('shows a body its own options, and everybody else those of the page', () => {
    type Given = { of: () => string }
    let held!: Given
    const read: string[] = []
    const { run } = component<Given>((now) => {
      _lastingWith('hook', now, (all) => {
        held = all
        void all.of
      })
      read.push(held.of())
    })
    run({ of: () => 'first' })
    run({ of: () => 'second' }, false)
    expect([read, held.of()]).toEqual([['first', 'second'], 'first'])
  })
})

describe('what one can see of the options', () => {
  class Client {}
  const client = new Client()
  const loop = (name: string): object => {
    const all: { name: string; self?: object } = { name }
    all.self = all

    return all
  }
  const shared = { c: 1 }
  const other = new Client()
  const save = (): number => 1
  const cancel = (): number => 2
  const icon = (): ComponentFn => () => null
  const [sun, moon] = [icon(), icon()]

  it.each<[string, () => unknown, () => unknown, boolean]>([
    ['nothing', () => undefined, () => undefined, false],
    ['a word', () => 'a', () => 'b', true],
    ['new objects', () => ({ a: [{ b: 1 }] }), () => ({ a: [{ b: 1 }] }), false],
    ['another value', () => ({ a: [{ b: 1 }] }), () => ({ a: [{ b: 2 }] }), true],
    ['one more', () => ({ a: 1 }), () => ({ a: 1, b: 1 }), true],
    ['another name', () => ({ a: undefined }), () => ({ b: undefined }), true],
    ['a list for an object', () => ({ a: [] }), () => ({ a: {} }), true],
    ['nothing for an object', () => ({ a: {} }), () => ({ a: null }), true],
    ['a new function', () => ({ run: () => 1 }), () => ({ run: () => 2 }), false],
    ['another function', () => ({ run: save }), () => ({ run: cancel }), true],
    ['a function for a value', () => ({ enabled: true }), () => ({ enabled: () => true }), true],
    ['the same instance, such as an element', () => ({ target: client }), () => ({ target: client }), false],
    ['the same day', () => ({ from: new Date(0) }), () => ({ from: new Date(0) }), false],
    ['another day', () => ({ from: new Date(0) }), () => ({ from: new Date(1) }), true],
    ['another instance', () => ({ target: client }), () => ({ target: other }), true],
    ['a new element', () => ({ icon: h(sun, { size: 1 }) }), () => ({ icon: h(sun, { size: 1 }) }), false],
    ['an element of another component', () => ({ icon: h(sun, null) }), () => ({ icon: h(moon, null) }), true],
    ['an object that holds itself', () => loop('a'), () => loop('a'), false],
    ['another one that holds itself', () => loop('a'), () => loop('b'), true],
    ['one object in two places', () => ({ a: shared, b: shared }), () => ({ a: { c: 1 }, b: { c: 2 } }), true],
  ])('%s', (_, first, second, isOther) => {
    let told = 0
    const { run, end } = component<unknown>((given) => {
      _lastingWith('hook', given, (all, now, changed) => {
        effect(() => {
          changed()
          told++
        })
      })
      _lastingWith('other', given, count, true)
    })
    run(first())
    run(second())
    run(second())
    const times = isOther ? 2 : 1
    expect([told, made, open]).toEqual([times, times, [times]])
    end()
    expect(open).toEqual([])
  })

  it('is that of the page, also for the first who asks', () => {
    let ask!: () => { title: string }
    const { run } = component<{ title: string }>((given) => {
      _lastingWith('hook', given, (all, now, changed) => {
        ask = changed
      })
    })
    run({ title: 'first' })
    run({ title: 'second' })
    run({ title: 'waits' }, false)
    expect(ask()).toEqual({ title: 'second' })
    run({ title: 'third' })
    expect(ask()).toEqual({ title: 'third' })
  })

  it('keeps the part on the page when a run with other options is never shown', () => {
    const got: number[] = []
    const { run } = component<string>((given) => void got.push(_lastingWith('hook', given, count, true)))
    run('a')
    run('b', false)
    run('a')
    expect([got, open]).toEqual([[1, 2, 1], [1]])
  })
})

describe('_lastingOn', () => {
  it('hands the options on now, after a change, and when another run brings others', () => {
    const [a, b] = [signal('a0'), signal('b0')]
    const used: string[] = []
    const first = (): string => a()
    const { run, end } = component<() => string>((given) => {
      const id = _lastingOn('query', given, (follow) => {
        follow((options) => void used.push(options))

        return count()
      })
      expect(id).toBe(1)
    })
    run(first)
    expect(used).toEqual(['a0'])
    a.set('a1')
    // The same function again asks for nothing.
    run(first)
    expect(used).toEqual(['a0', 'a1'])
    run(() => b())
    a.set('a2')
    b.set('b1')
    expect(used).toEqual(['a0', 'a1', 'b0', 'b1'])
    end()
    b.set('b2')
    expect([used.length, open]).toEqual([4, []])
  })
})
