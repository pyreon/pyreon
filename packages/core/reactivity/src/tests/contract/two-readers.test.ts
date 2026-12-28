/**
 * Contract — a signal with an updater and one binding or listener ("INLINE batch
 * window" in signal.ts). The write calls both directly. They must run as they do from
 * the queue, which is what `batch()` always uses: every program here runs both ways.
 */
import { _bind, batch, computed, effect, renderEffect, runUntracked, setErrorHandler, signal } from '../../index'
import { _contentOwner, _directRunner, _waits } from '../../internal'

type Source = ReturnType<typeof signal<number>>
type Log = (entry: string) => void

let handled: string[] = []

beforeEach(() => {
  handled = []
  setErrorHandler((err) => handled.push((err as Error).message))
})

afterEach(() => {
  setErrorHandler((err) => console.error('[pyreon] Unhandled effect error:', err))
})

/** Everything the program logs after its setup, for each value written to its signal. */
function run(program: (s: Source, log: Log) => void, how: 'direct' | 'queue', values = [1, 2]): string[] {
  const s = signal(0)
  const log: string[] = []
  program(s, (entry) => log.push(entry))
  log.length = 0
  handled = []
  for (const value of values) {
    log.push(`write ${value}`)
    try {
      if (how === 'direct') s.set(value)
      else batch(() => s.set(value))
    } catch (err) {
      log.push(`writer got ${(err as Error).message}`)
    }
  }

  return [...log, ...handled.map((message) => `handler got ${message}`)]
}

/** An updater as a template makes it (`_bindDirect`): it waits for what it is content of. */
function ownedUpdater(s: Source, body: () => void): () => void {
  const owner = _contentOwner()
  const updater = (): void => {
    // `direct()` stores a wrapper in development: that is what the queue holds.
    if (!_waits(owner, _directRunner(updater))) body()
  }

  return s.direct(updater)
}

const fail = (name: string): never => {
  throw new Error(name)
}

/** The second reader, in each kind that owns nothing. */
const SECOND: [string, (s: Source, body: (value: number) => void) => () => void][] = [
  ['a binding', (s, body) => _bind(() => body(s()))],
  ['a renderEffect', (s, body) => renderEffect(() => body(s()))],
  ['a listener', (s, body) => s.subscribe(() => body(s.peek()))],
]

for (const [kind, second] of SECOND) {
  // [what happens, the program, what it logs for the writes 1 and 2]
  const PROGRAMS: [string, (s: Source, log: Log) => void, string[]][] = [
    [
      'both run once per write, the updater first, whichever was there first',
      (s, log) => {
        second(s, (v) => log(`second ${v}`))
        s.direct(() => log(`updater ${s.peek()}`))
      },
      ['write 1', 'updater 1', 'second 1', 'write 2', 'updater 2', 'second 2'],
    ],
    [
      'the updater writes the signal again: the second sees the last value, once',
      (s, log) => {
        s.direct(() => {
          log(`updater ${s.peek()}`)
          if (s.peek() === 1) s.set(10)
        })
        second(s, (v) => log(`second ${v}`))
      },
      ['write 1', 'updater 1', 'second 10', 'updater 10', 'write 2', 'updater 2', 'second 2'],
    ],
    [
      'the second writes the signal again: both run again, the updater first',
      (s, log) => {
        s.direct(() => log(`updater ${s.peek()}`))
        second(s, (v) => {
          log(`second ${v}`)
          if (v === 1) s.set(10)
        })
      },
      ['write 1', 'updater 1', 'second 1', 'updater 10', 'second 10', 'write 2', 'updater 2', 'second 2'],
    ],
    [
      'the updater writes another signal: its reader runs after the second',
      (s, log) => {
        const other = signal(0)
        effect(() => log(`other ${other()}`))
        s.direct(() => {
          log(`updater ${s.peek()}`)
          other.set(s.peek())
        })
        second(s, (v) => log(`second ${v}`))
      },
      ['write 1', 'updater 1', 'second 1', 'other 1', 'write 2', 'updater 2', 'second 2', 'other 2'],
    ],
    [
      'the second takes the updater out: it ran before, and does not run again',
      (s, log) => {
        const stop = s.direct(() => log(`updater ${s.peek()}`))
        second(s, (v) => {
          log(`second ${v}`)
          if (v === 1) stop()
        })
      },
      ['write 1', 'updater 1', 'second 1', 'write 2', 'second 2'],
    ],
    [
      'the updater throws: the second runs, and the handler gets the error',
      (s, log) => {
        s.direct(() => {
          if (s.peek() === 1) fail('updater')
        })
        second(s, (v) => log(`second ${v}`))
      },
      ['write 1', 'second 1', 'write 2', 'second 2', 'handler got updater'],
    ],
    [
      'both throw: the handler gets both errors, the one of the updater first',
      (s) => {
        s.direct(() => {
          if (s.peek() === 1) fail('updater')
        })
        second(s, (v) => {
          if (v === 1) fail('second')
        })
      },
      ['write 1', 'write 2', 'handler got updater', 'handler got second'],
    ],
    [
      'the updater throws and is taken out by the second: its error is dropped',
      (s, log) => {
        const stop = s.direct(() => fail('updater'))
        second(s, (v) => {
          log(`second ${v}`)
          if (v === 1) stop()
        })
      },
      ['write 1', 'second 1', 'write 2', 'second 2'],
    ],
    [
      'the updater adds a listener: it waits for the next write',
      (s, log) => {
        let isAdded = false
        s.direct(() => {
          log(`updater ${s.peek()}`)
          if (!isAdded) s.subscribe(() => log(`added ${s.peek()}`))
          isAdded = true
        })
        second(s, (v) => log(`second ${v}`))
      },
      ['write 1', 'updater 1', 'second 1', 'write 2', 'updater 2', 'second 2', 'added 2'],
    ],
  ]

  describe(`an updater and ${kind}`, () => {
    test.each(PROGRAMS)('%s', (_what, program, expected) => {
      expect(run(program, 'direct')).toEqual(expected)
      expect(run(program, 'queue')).toEqual(expected)
    })
  })
}

for (const [kind, second] of SECOND.slice(0, 2)) {
  describe(`an updater and ${kind}, which can be content`, () => {
    test('the updater takes the second out: it does not run', () => {
      const program = (s: Source, log: Log): void => {
        let stop = (): void => {}
        s.direct(() => {
          log(`updater ${s.peek()}`)
          stop()
        })
        stop = second(s, (v) => log(`second ${v}`))
      }
      const expected = ['write 1', 'updater 1', 'write 2', 'updater 2']
      expect(run(program, 'direct')).toEqual(expected)
      expect(run(program, 'queue')).toEqual(expected)
    })

    test('the updater closes the condition the second is content of: it does not run', () => {
      const program = (s: Source, log: Log): void => {
        const user = signal<{ name: string } | null>({ name: 'Ada' })
        let stop: (() => void) | null = null
        // A `<Show when={user()}>` around content that also reads `s`.
        effect(() => {
          if (user()) stop ??= runUntracked(() => second(s, () => log(user.peek()!.name)))
          else {
            log('closed')
            stop?.()
          }
        })
        s.direct(() => {
          log('updater')
          if (s.peek() === 2) user.set(null)
        })
      }
      const expected = ['write 1', 'updater', 'Ada', 'write 2', 'updater', 'closed']
      expect(run(program, 'direct')).toEqual(expected)
      expect(run(program, 'queue')).toEqual(expected)
    })

    test('the same with a condition that is a computed', () => {
      const program = (s: Source, log: Log): void => {
        const user = signal<{ name: string } | null>({ name: 'Ada' })
        const hasUser = computed(() => user() !== null, { equals: Object.is })
        let stop: (() => void) | null = null
        effect(() => {
          if (hasUser()) stop ??= runUntracked(() => second(s, () => log(user.peek()!.name)))
          else {
            log('closed')
            stop?.()
          }
        })
        s.direct(() => {
          log('updater')
          if (s.peek() === 2) user.set(null)
        })
      }
      const expected = ['write 1', 'updater', 'Ada', 'write 2', 'updater', 'closed']
      expect(run(program, 'direct')).toEqual(expected)
      expect(run(program, 'queue')).toEqual(expected)
    })
  })
}

describe('what goes through the queue also without a batch', () => {
  test('an effect that owns the updater runs before it', () => {
    const program = (s: Source, log: Log): void => {
      let stop: (() => void) | null = null
      effect(() => {
        log(`effect ${s()}`)
        if (s() === 2) stop?.()
        else stop ??= runUntracked(() => ownedUpdater(s, () => log(`updater ${s.peek()}`)))
      })
    }
    const expected = ['write 1', 'effect 1', 'updater 1', 'write 2', 'effect 2']
    expect(run(program, 'direct')).toEqual(expected)
    expect(run(program, 'queue')).toEqual(expected)
  })

  test('a computed is marked before the updater reads it', () => {
    const program = (s: Source, log: Log): void => {
      const double = computed(() => s() * 2)
      double()
      s.direct(() => log(`updater ${double()}`))
    }
    const expected = ['write 1', 'updater 2', 'write 2', 'updater 4']
    expect(run(program, 'direct')).toEqual(expected)
    expect(run(program, 'queue')).toEqual(expected)
  })
})

/**
 * Where the plain write is not the queue. The values are the same in the end, unless a
 * reader counts its runs. A sole reader, which is always called directly, has all of
 * this as well.
 */
describe('a reader that is called directly runs before the first round, not in it', () => {
  test('the updater builds an effect that writes the signal: the updater runs again before that effect', () => {
    const program = (s: Source, log: Log): void => {
      let isBuilt = false
      s.direct(() => {
        log(`updater ${s.peek()}`)
        if (isBuilt) return
        isBuilt = true
        runUntracked(() =>
          effect(() => {
            log(`built ${s()}`)
            if (s() === 1) s.set(3)
          }),
        )
      })
      renderEffect(() => log(`second ${s()}`))
    }
    const start = ['write 1', 'updater 1', 'built 1']
    expect(run(program, 'direct', [1])).toEqual([...start, 'second 3', 'updater 3', 'built 3'])
    // In the queue the updater has had its turn in this round, so it is in the next one.
    expect(run(program, 'queue', [1])).toEqual([...start, 'second 3', 'built 3', 'updater 3'])
  })

  test('the second takes back what the updater wrote: a reader of a computed in between runs once more', () => {
    const program = (s: Source, log: Log): void => {
      const other = signal(0)
      const isBig = computed(() => other() > 1, { equals: Object.is })
      effect(() => log(`isBig ${isBig()}`))
      s.direct(() => other.set(5))
      renderEffect(() => {
        if (s() > 0) other.set(0)
      })
    }
    expect(run(program, 'direct', [1])).toEqual(['write 1', 'isBig false'])
    expect(run(program, 'queue', [1])).toEqual(['write 1'])
  })

  // A binding does not record its reads when it runs again, so in the queue the computed
  // cannot tell that this reader has seen the new value.
  test('the updater writes what a binding reads through a computed: the binding runs once, not twice', () => {
    const program = (s: Source, log: Log): void => {
      const other = signal(0)
      const double = computed(() => other() * 2)
      s.direct(() => other.set(s.peek()))
      _bind(() => log(`second ${s()} ${double()}`))
    }
    expect(run(program, 'direct', [1])).toEqual(['write 1', 'second 1 2'])
    expect(run(program, 'queue', [1])).toEqual(['write 1', 'second 1 2', 'second 1 2'])
  })
})
