// @vitest-environment happy-dom
/**
 * What fails in an update goes to the nearest boundary. Here without a renderer: `component()` does for a component what a
 * renderer does, and `boundary()` shows its fallback as text. `@pyreon/runtime-dom` tests the same on a page.
 */
import { _bind, computed, effect, effectScope, renderEffect, setContextOwner, setErrorHandler, signal } from '@pyreon/reactivity'
import { _markFlowControl } from '@pyreon/reactivity/internal'
import { _keepErrorsIn, runWithHooks } from '../component'
import { createErrorBoundary, ErrorBoundary, type ErrorBoundaryProps } from '../error-boundary'
import { registerErrorHandler } from '../telemetry'
import type { VNodeChild } from '../types'

/** What `registerErrorHandler()` hears, which is everything, and `setErrorHandler()`: what no boundary took. */
let reported: unknown[]
let told: unknown[]
let stopReports: () => void
const root = effectScope()

beforeEach(() => {
  reported = []
  told = []
  stopReports = registerErrorHandler(({ error }) => void reported.push(error))
  setErrorHandler((error) => void told.push(error))
  setContextOwner(root)
})

afterEach(() => {
  setContextOwner(null)
  setErrorHandler(undefined as never)
  stopReports()
})

/** Builds a component inside the one that is being built. Its scope. */
function component(build: () => void) {
  const scope = effectScope()
  const around = setContextOwner(scope)
  scope._parent = around
  try {
    scope.runInScope(() => runWithHooks(() => void build() as never, {}))
  } finally {
    setContextOwner(around)
  }

  return scope
}

/** A boundary around `content`, which ends when the fallback takes its place. What it shows. */
function boundary(content: () => void, options: { Boundary?: (props: ErrorBoundaryProps) => VNodeChild; fallback?: ErrorBoundaryProps['fallback'] } = {}) {
  let shown: unknown
  component(() => {
    const render = (options.Boundary ?? ErrorBoundary)({
      fallback: options.fallback ?? ((error) => `failed: ${error instanceof Error ? error.message : String(error)}`),
      children: 'content',
    }) as () => VNodeChild
    const inside = component(content)
    effect(() => {
      shown = render()
      if (shown !== 'content') inside.dispose()
    })
  })

  return () => shown
}

/** Fails when `n` is 2. */
function world() {
  const n = signal(1)
  const read = (): number => {
    if (n() === 2) throw new Error('two')

    return n()
  }

  return { n, read, fail: () => n.set(2) }
}

const messages = (errors: unknown[]): string[] => errors.map((error) => (error as Error).message)

describe('the nearest boundary shows what fails in an update', () => {
  const PARTS: Record<string, (read: () => number) => void> = {
    'an effect': (read) => void effect(() => void read()),
    'a renderEffect': (read) => void renderEffect(() => void read()),
    'a binding of a template': (read) => void _bind(() => void read()),
    'a computed that an effect reads': (read) => {
      const value = computed(read)
      effect(() => void value())
    },
    'a computed with equals': (read) => {
      const value = computed(read, { equals: Object.is })
      effect(() => void value())
    },
    'a computed behind a computed': (read) => {
      const value = computed(read)
      const twice = computed(() => value() * 2)
      effect(() => void twice())
    },
    'a computed behind one with equals': (read) => {
      const value = computed(read)
      const twice = computed(() => value() * 2, { equals: Object.is })
      effect(() => void twice())
    },
  }

  it.each(Object.keys(PARTS))('%s', (part) => {
    const { fail, read } = world()
    let inner!: () => unknown
    const outer = boundary(() => {
      inner = boundary(() => PARTS[part]!(read))
    })
    fail()
    expect([inner(), outer()]).toEqual(['failed: two', 'content'])
    expect([messages(reported), told]).toEqual([['two'], []])
  })
})

describe('a computed', () => {
  it('that two boundaries read is shown by both, and reported once', () => {
    const { fail, read } = world()
    const value = computed(read)
    const shown = [1, 2].map(() => boundary(() => void effect(() => void value())))
    fail()
    expect(shown.map((shows) => shows())).toEqual(['failed: two', 'failed: two'])
    expect([messages(reported), told]).toEqual([['two'], []])
  })

  it('that is read twice in a boundary stays with it: the one outside keeps its content', () => {
    const { fail, read } = world()
    const value = computed(read)
    let inner!: () => unknown
    const outer = boundary(() => {
      inner = boundary(() => {
        effect(() => void value())
        effect(() => void value())
      })
    })
    fail()
    expect([inner(), outer()]).toEqual(['failed: two', 'content'])
    expect(messages(reported)).toEqual(['two'])
  })

  it('that nobody reads belongs to the component that asks for its value', () => {
    const { fail, read } = world()
    const value = computed(read)
    fail()
    const [asks, other] = [boundary(() => void value()), boundary(() => {})]
    expect([asks(), other()]).toEqual(['failed: two', 'content'])
    expect(told).toEqual([])
  })

  it('that only a listener of the app reads goes to the error handler, and the listener is not called', () => {
    const heard = vi.fn()
    const { fail, read } = world()
    const value = computed(read)
    const shows = boundary(() => {
      value()
      value.direct(heard)
    })
    fail()
    expect([shows(), messages(told)]).toEqual(['content', ['two']])
    expect(heard).not.toHaveBeenCalled()
  })

  it('that an effect reads by two ways is one error of it', () => {
    const { fail, read } = world()
    const value = computed(read)
    const [twice, half] = [computed(() => value() * 2), computed(() => value() / 2)]
    const shown = [1, 2].map(() => boundary(() => void effect(() => void (twice() + half()))))
    fail()
    expect(shown.map((shows) => shows())).toEqual(['failed: two', 'failed: two'])
    expect([messages(reported), told]).toEqual([['two'], []])
  })
})

describe('the error handler of the app hears it, and the boundary keeps its content', () => {
  it('when a scope that lives on its own fails, also when it was made in the boundary', () => {
    const { fail, read } = world()
    const store = effectScope()
    const shows = boundary(() => store.runInScope(() => void effect(() => void read())))
    fail()
    expect([shows(), messages(told)]).toEqual(['content', ['two']])
    store.dispose()
  })

  it('when no boundary around it takes such an error', () => {
    const { fail, read } = world()
    const Boundary = createErrorBoundary({ accepts: (error) => error instanceof TypeError })
    const shows = boundary(() => void effect(() => void read()), { Boundary })
    fail()
    expect([shows(), messages(told)]).toEqual(['content', ['two']])
  })

  it('once and without delay, when many ways lead from the computed that fails to the effect', () => {
    const { fail, read } = world()
    let value = computed(read)
    for (let step = 0; step < 26; step++) {
      const below = value
      const [left, right] = [computed(() => below()), computed(() => below())]
      value = computed(() => left() + right())
    }
    const last = value
    const shows = boundary(() => void effect(() => void last()), { Boundary: createErrorBoundary({ accepts: () => false }) })
    fail()
    expect([shows(), messages(told)]).toEqual(['content', ['two']])
    // Milliseconds. Asked again on each way, it takes longer than this limit.
  }, 2000)

  it('when it is a redirect() or a notFound(), whatever the boundary takes', () => {
    const n = signal(1)
    const notFound = new Error('not found')
    _markFlowControl(notFound)
    const Boundary = createErrorBoundary({ accepts: () => true })
    const shows = boundary(
      () =>
        void effect(() => {
          if (n() === 2) throw notFound
        }),
      { Boundary },
    )
    n.set(2)
    expect([shows(), told]).toEqual(['content', [notFound]])
  })

  it('when the content is out of view, and only then', () => {
    const { fail, n, read } = world()
    let isOut = true
    const shows = boundary(() => {
      _keepErrorsIn(() => isOut)
      component(() => void effect(() => void read()))
    })
    fail()
    expect([shows(), messages(told)]).toEqual(['content', ['two']])
    isOut = false
    n.set(1)
    fail()
    expect([shows(), messages(told)]).toEqual(['failed: two', ['two']])
  })

  it.each([true, false])('when there is no boundary, with content that is out of view: %s', (isOut) => {
    const { fail, read } = world()
    component(() => {
      _keepErrorsIn(() => isOut)
      component(() => void effect(() => void read()))
    })
    fail()
    expect(messages(told)).toEqual(['two'])
  })
})

describe('the boundary outside', () => {
  it('shows what the one inside does not take', () => {
    const { fail, read } = world()
    let inner!: () => unknown
    const outer = boundary(() => {
      inner = boundary(() => void effect(() => void read()), { Boundary: createErrorBoundary({ accepts: () => false }) })
    })
    fail()
    expect([inner(), outer()]).toEqual(['content', 'failed: two'])
    expect([messages(reported), told]).toEqual([['two'], []])
  })

  it('shows what fails in the fallback of the one inside', () => {
    const { fail, read } = world()
    const isBad = signal(false)
    const fallback = () => {
      effect(() => {
        if (isBad()) throw new Error('fallback')
      })

      return 'fallback'
    }
    let inner!: () => unknown
    const outer = boundary(() => {
      inner = boundary(() => void effect(() => void read()), { fallback })
    })
    fail()
    expect([inner(), outer()]).toEqual(['fallback', 'content'])
    isBad.set(true)
    expect(outer()).toBe('failed: fallback')
    expect([messages(reported), told]).toEqual([['two', 'fallback'], []])
  })

  it('shows an error that the fallback throws on, reported once', () => {
    const { fail, read } = world()
    const outer = boundary(() => {
      boundary(() => void effect(() => void read()), {
        fallback: (error) => {
          throw error
        },
      })
    })
    fail()
    expect(outer()).toBe('failed: two')
    expect(messages(reported)).toEqual(['two'])
  })
})

it.each([undefined, null])('a thrown %s comes to the fallback as an error, and is reported as it is', (thrown) => {
  const n = signal(1)
  const shows = boundary(
    () =>
      void effect(() => {
        if (n() === 2) throw thrown
      }),
  )
  n.set(2)
  expect(shows()).toBe(`failed: ${thrown}`)
  expect([reported, told]).toEqual([[thrown], []])
})
