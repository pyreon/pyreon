/**
 * Content waits for its owner (`_waits` in batch.ts): what a text slot owns, what
 * is let go of on dispose, and what the queue keeps per owner. The guarantee
 * itself is C26 in `contract/content-waits.test.ts`.
 */
import v8 from 'node:v8'
import vm from 'node:vm'
import { _bind, batch, computed, effect, renderEffect, runUntracked, signal } from '../index'
import { _captureOwners, _captureRun, _contentOwner, _directRunner, _newRun, _ownContent, _releaseRun, _renderBind, _slotValue } from '../internal'

describe('a text slot', () => {
  // The slot reads a computed, so its content (which reads `s`) is queued first.
  function setUp(own: boolean) {
    const s = signal(0)
    const twice = computed(() => s() * 2)
    twice()
    const log: string[] = []
    const slot = () => void log.push(`slot ${twice()}`)
    // What `direct()` queues for the slot in development.
    const queued = _directRunner(slot)
    _ownContent(own ? queued : null, () => _bind(() => log.push(`content ${s()}`)))
    twice.direct(slot)
    log.length = 0
    s.set(1)

    return log
  }

  test('owns what is mounted into it: the slot runs first', () => {
    expect(setUp(true)).toEqual(['slot 2', 'content 1'])
  })

  test('without a slot, content keeps its place', () => {
    expect(setUp(false)).toEqual(['content 1', 'slot 2'])
  })

  test('belongs to the boundary it was first used in, also when it runs with nothing around it', () => {
    const user = signal<string | null>('a')
    const has = computed(() => user() !== null)
    const seen: unknown[] = []
    const slot = () => {}
    let end: (() => void) | null = null
    const content = () => _ownContent(slot, () => _bind(() => seen.push(user() ?? 'BAD')))
    effect(() => {
      if (has()) end ??= runUntracked(content)
      else end?.()
    })
    // The slot mounts other content, from a direct updater: no owner is around it.
    end!()
    end = content()
    expect(_contentOwner()).toBe(null)
    user.set(null)
    expect(seen).toEqual(['a', 'a'])
  })
})

// The accessor of a slot runs before anybody knows what will hold what it shows.
test('content that was built before its owner waits for the run that takes it over (`_captureRun`)', () => {
  const user = signal<string | null>('a')
  const seen: unknown[] = []
  const run = _newRun()
  const end = _captureRun(() => _bind(() => seen.push(user() ?? 'BAD')), run)
  expect(_contentOwner()).toBe(null)
  let first = true
  effect(() => {
    if (user() === null) end()
    else if (first) _releaseRun(run)
    first = false
  })
  batch(() => user.set('b'))
  expect(seen).toEqual(['a', 'b'])
  user.set(null)
  expect(seen).toEqual(['a', 'b'])
})

const call = <R>(_at: null, read: () => R): R => read()

test('what a text slot builds in a later run waits for that slot, and the slot for its own owner (`_slotValue`)', () => {
  const [user, on] = [signal<string | null>(null), signal(true)]
  const has = computed(() => user() !== null)
  const isOn = computed(() => on())
  const log: string[] = []
  let end: (() => void) | undefined
  const slot = () => {
    end?.()
    end = has() ? _bind(() => log.push(`${on() ? '' : 'BAD '}${user() ?? 'BAD'}`)) : undefined
  }
  let stop: (() => void) | undefined
  effect(() => {
    if (isOn()) runUntracked(() => (stop = _renderBind(() => _slotValue(call, null, slot))))
    else {
      stop!()
      end?.()
    }
  })
  user.set('a')
  user.set(null)
  user.set('b')
  expect(_contentOwner()).toBe(null)
  on.set(false)
  expect(log).toEqual(['a', 'b'])
})

test('content that is mounted later waits for the condition it was set up under (`_captureOwners`)', () => {
  const user = signal<string | null>('a')
  const has = computed(() => user() !== null)
  const seen: unknown[] = []
  let later: ReturnType<typeof _captureOwners> | undefined
  let end: (() => void) | undefined
  effect(() => {
    if (has()) later = _captureOwners()
    else end?.()
  })
  end = later!(() => _bind(() => seen.push(user() ?? 'BAD')))
  expect(_contentOwner()).toBe(null)
  user.set(null)
  expect(seen).toEqual(['a'])
})

test('nothing is left open after a re-run in a flush', () => {
  const s = signal(0)
  const owners: unknown[] = []
  effect(() => runUntracked(() => void renderEffect(() => void s())))
  effect(() => {
    s()
    owners.push(_contentOwner())
  })
  batch(() => s.set(1))
  expect(owners).toHaveLength(2)
  expect(owners).not.toContain(null)
  expect(_contentOwner()).toBe(null)
})

// A handle that somebody keeps (JSX held by the module, a store) must not keep
// the page it was made on: a binding holds its owner, and the owner everything
// the page's effect has captured.
describe('a disposed reader that somebody keeps does not keep what was above it', () => {
  const HANDLES: [string, (s: ReturnType<typeof signal<number>>) => () => void][] = [
    ['an effect', (s) => effect(() => void s()).dispose],
    ['a renderEffect', (s) => renderEffect(() => void s())],
    ['a binding', (s) => _bind(() => void s())],
    [
      'a text slot that built content',
      (s) => {
        let end = () => {}
        const stop = _renderBind(() => _slotValue(call, null, () => void (s(), (end = _bind(() => void s())))))

        return () => {
          end()
          stop()
        }
      },
    ],
    [
      'a direct updater that owns content',
      (s) => {
        const slot = () => {}
        const end = _ownContent(slot, () => _bind(() => void s()))
        const stop = s.direct(slot)

        // The slot is kept as well: a text binding holds its updater.
        return Object.assign(
          () => {
            end()
            stop()
          },
          { slot },
        )
      },
    ],
  ]
  for (const [kind, make] of HANDLES) {
    test(kind, async () => {
      v8.setFlagsFromString('--expose-gc')
      const gc = vm.runInNewContext('gc') as () => void
      // Development records where a reader was created, and that holds the page.
      vi.stubEnv('NODE_ENV', 'production')
      const s = signal(0)
      const refs: WeakRef<object>[] = []
      const kept: (() => void)[] = []
      const page = () => {
        const big = { rows: new Array(100).fill(0) }
        refs.push(new WeakRef(big))

        return effect(() => {
          big.rows.at(0)
          runUntracked(() => kept.push(make(s)))
        })
      }
      for (let i = 0; i < 5; i++) {
        const p = page()
        s.set(s.peek() + 1)
        kept.at(-1)!()
        p.dispose()
      }
      vi.unstubAllEnvs()
      await new Promise((done) => setTimeout(done, 0))
      gc()
      expect(kept).toHaveLength(5)
      // The last page may still be on a stack or in an inline cache.
      expect(refs.filter((r) => r.deref()).length).toBeLessThanOrEqual(1)
    })
  }
})

test('an owner is looked at once per booking, however much content is below it', () => {
  // Counted at the field itself: nothing else tells how much work the queue does.
  const [s, t] = [signal(0), signal(0)]
  let runs = 0
  // Ten levels of owners; a hundred bindings below the last one.
  const nest = (depth: number): void => {
    if (depth > 0) {
      effect(() => nest(depth - 1))

      return
    }
    for (let i = 0; i < 100; i++) {
      _bind(() => {
        s()
        runs++
      })
    }
    effect(() => void t())
  }
  let looks = 0
  effect(() => {
    nest(9)
  })
  type Owner = { _eq: number; _o: Owner | null }
  let top = (t as unknown as { _s1: Owner })._s1
  while (top._o) top = top._o
  let state = top._eq
  Object.defineProperty(top, '_eq', {
    get() {
      looks++

      return state
    },
    set(v: number) {
      state = v
    },
  })
  runs = 0
  s.set(1)
  expect(runs).toBe(100)
  expect(looks).toBeGreaterThan(0)
  expect(looks).toBeLessThan(10)
})
