import { clearReactiveTrace, signal } from '@pyreon/reactivity'
import { _markFlowControl } from '@pyreon/reactivity/internal'
import type { ErrorContext } from '../telemetry'
import { registerErrorHandler, reportError } from '../telemetry'

describe('registerErrorHandler', () => {
  test('registers handler that receives error context', () => {
    const contexts: ErrorContext[] = []
    const unsub = registerErrorHandler((ctx) => {
      contexts.push(ctx)
    })

    const ctx: ErrorContext = {
      component: 'TestComp',
      phase: 'render',
      error: new Error('test'),
      timestamp: 1234567890,
    }
    reportError(ctx)
    expect(contexts).toHaveLength(1)
    expect(contexts[0]).toBe(ctx)

    unsub()
  })

  test('returns unregister function', () => {
    let count = 0
    const unsub = registerErrorHandler(() => {
      count++
    })

    reportError({ component: 'A', phase: 'setup', error: 'e1', timestamp: 0 })
    expect(count).toBe(1)

    unsub()

    reportError({ component: 'B', phase: 'render', error: 'e2', timestamp: 0 })
    expect(count).toBe(1) // not called after unregister
  })

  test('multiple handlers are all called', () => {
    let count = 0
    const unsub1 = registerErrorHandler(() => count++)
    const unsub2 = registerErrorHandler(() => count++)
    const unsub3 = registerErrorHandler(() => count++)

    reportError({ component: 'X', phase: 'mount', error: 'err', timestamp: 0 })
    expect(count).toBe(3)

    unsub1()
    unsub2()
    unsub3()
  })

  test('handler errors are swallowed — subsequent handlers still called', () => {
    let secondCalled = false
    let thirdCalled = false

    const unsub1 = registerErrorHandler(() => {
      throw new Error('handler crash')
    })
    const unsub2 = registerErrorHandler(() => {
      secondCalled = true
    })
    const unsub3 = registerErrorHandler(() => {
      thirdCalled = true
    })

    // Should not throw
    expect(() =>
      reportError({ component: 'Y', phase: 'unmount', error: 'err', timestamp: 0 }),
    ).not.toThrow()
    expect(secondCalled).toBe(true)
    expect(thirdCalled).toBe(true)

    unsub1()
    unsub2()
    unsub3()
  })

  test('unregistering one handler does not affect others', () => {
    const calls: string[] = []
    const unsub1 = registerErrorHandler(() => calls.push('a'))
    const unsub2 = registerErrorHandler(() => calls.push('b'))
    const unsub3 = registerErrorHandler(() => calls.push('c'))

    unsub2() // remove middle handler

    reportError({ component: 'Z', phase: 'effect', error: 'e', timestamp: 0 })
    expect(calls).toEqual(['a', 'c'])

    unsub1()
    unsub3()
  })
})

describe('reportError', () => {
  test('no-op when no handlers registered', () => {
    // Should not throw
    expect(() =>
      reportError({ component: 'None', phase: 'setup', error: 'err', timestamp: 0 }),
    ).not.toThrow()
  })

  test('passes full ErrorContext to handler', () => {
    let received: ErrorContext | null = null
    const unsub = registerErrorHandler((ctx) => {
      received = ctx
    })

    const ctx: ErrorContext = {
      component: 'MyComp',
      phase: 'render',
      error: new Error('detail'),
      timestamp: 999,
      props: { a: 1, b: 'two' },
    }
    reportError(ctx)

    expect(received).not.toBeNull()
    expect(received!.component).toBe('MyComp')
    expect(received!.phase).toBe('render')
    expect(received!.error).toBeInstanceOf(Error)
    expect(received!.timestamp).toBe(999)
    expect(received!.props).toEqual({ a: 1, b: 'two' })

    unsub()
  })

  test('leaves out flow control: `redirect()` and `notFound()` are no errors', () => {
    const heard: unknown[] = []
    const off = registerErrorHandler((ctx) => heard.push(ctx.error))
    const answer = new Error('Not Found')
    _markFlowControl(answer)
    const error = new Error('x')
    for (const thrown of [answer, error, undefined, 'text']) {
      reportError({ component: 'Page', phase: 'setup', error: thrown, timestamp: 0 })
    }
    expect(heard).toEqual([error, undefined, 'text'])
    off()
  })

  test('handles all phase types', () => {
    const phases: ErrorContext['phase'][] = ['setup', 'render', 'mount', 'unmount', 'effect']
    const seen: string[] = []
    const unsub = registerErrorHandler((ctx) => {
      seen.push(ctx.phase)
    })

    for (const phase of phases) {
      reportError({ component: 'X', phase, error: 'e', timestamp: 0 })
    }
    expect(seen).toEqual(phases)

    unsub()
  })
})

// ─── Regression: reactivity effect errors reach core's registerErrorHandler ──
//
// Pre-fix: `@pyreon/reactivity` had its own `setErrorHandler` API that drove
// effect errors to `console.error`. `@pyreon/core`'s `registerErrorHandler`
// captured component / mount / render / unmount errors only — effect errors
// never reached it. Sentry/Datadog wiring missed the entire reactive surface.
//
// Post-fix: `registerErrorHandler` installs a `globalThis.__pyreon_report_error__`
// bridge. Reactivity's effect-error path forwards through that bridge, so
// effect errors flow into the same `reportError` pipeline as component
// errors with phase='effect'.
describe('registerErrorHandler — reactivity bridge (regression)', () => {
  test('effect() errors forward into registered telemetry handler', async () => {
    // Use a clean global state. The bridge install is idempotent within one
    // global; re-importing reactivity here re-uses the same module instance.
    const { effect, signal } = await import('@pyreon/reactivity')

    const captured: ErrorContext[] = []
    const unsub = registerErrorHandler((ctx) => captured.push(ctx))

    const trigger = signal(0)
    effect(() => {
      if (trigger() > 0) throw new Error('boom in effect')
    })

    // Trigger the throw
    trigger.set(1)
    await new Promise<void>((r) => queueMicrotask(() => r()))

    // Captured exactly once — through the bridge.
    expect(captured).toHaveLength(1)
    expect(captured[0]?.phase).toBe('effect')
    expect(captured[0]?.component).toBe('Effect')
    expect((captured[0]?.error as Error)?.message).toBe('boom in effect')

    unsub()
  })

  test('multiple handlers all receive forwarded effect errors', async () => {
    const { effect, signal } = await import('@pyreon/reactivity')

    let count1 = 0
    let count2 = 0
    const unsub1 = registerErrorHandler(() => count1++)
    const unsub2 = registerErrorHandler(() => count2++)

    const trigger = signal(0)
    effect(() => {
      if (trigger() > 0) throw new Error('boom')
    })
    trigger.set(1)
    await new Promise<void>((r) => queueMicrotask(() => r()))

    expect(count1).toBe(1)
    expect(count2).toBe(1)

    unsub1()
    unsub2()
  })
})

describe('reportError — reactiveTrace enrichment', () => {
  beforeEach(() => clearReactiveTrace())

  test('attaches recent signal writes to the error context (dev)', () => {
    const s = signal(0, { name: 'enrichTest' })
    s.set(1)
    s.set(2)

    let captured: ErrorContext | undefined
    const unsub = registerErrorHandler((ctx) => {
      captured = ctx
    })
    reportError({
      component: 'C',
      phase: 'render',
      error: new Error('boom'),
      timestamp: Date.now(),
    })
    unsub()

    expect(captured?.reactiveTrace).toBeDefined()
    expect(captured!.reactiveTrace).toHaveLength(2)
    expect(captured!.reactiveTrace![0]).toMatchObject({
      name: 'enrichTest',
      prev: '0',
      next: '1',
    })
    expect(captured!.reactiveTrace![1]).toMatchObject({ prev: '1', next: '2' })
  })

  test('does not overwrite a caller-supplied reactiveTrace', () => {
    const s = signal(0, { name: 'x' })
    s.set(99)

    let captured: ErrorContext | undefined
    const unsub = registerErrorHandler((ctx) => {
      captured = ctx
    })
    const supplied = [{ name: 'manual', prev: 'a', next: 'b', timestamp: 1 }]
    reportError({
      component: 'C',
      phase: 'effect',
      error: new Error('boom'),
      timestamp: Date.now(),
      reactiveTrace: supplied,
    })
    unsub()

    expect(captured!.reactiveTrace).toBe(supplied)
  })

  test('no trace field when there were no signal writes', () => {
    let captured: ErrorContext | undefined
    const unsub = registerErrorHandler((ctx) => {
      captured = ctx
    })
    reportError({
      component: 'C',
      phase: 'mount',
      error: new Error('boom'),
      timestamp: Date.now(),
    })
    unsub()

    // Empty buffer → field stays undefined (don't attach a noisy []).
    expect(captured?.reactiveTrace).toBeUndefined()
  })

  test('the effect-error bridge path is also enriched', () => {
    const s = signal('idle', { name: 'phase' })
    s.set('running')

    let captured: ErrorContext | undefined
    const unsub = registerErrorHandler((ctx) => {
      captured = ctx
    })
    // Drive the reactivity → core bridge the same way an effect throw does.
    const bridge = (globalThis as { __pyreon_report_error__?: (e: unknown, p: 'effect') => void })
      .__pyreon_report_error__
    bridge?.(new Error('effect boom'), 'effect')
    unsub()

    expect(captured?.component).toBe('Effect')
    expect(captured?.reactiveTrace).toBeDefined()
    expect(captured!.reactiveTrace![0]).toMatchObject({
      name: 'phase',
      prev: '"idle"',
      next: '"running"',
    })
  })
})

// Page markup can stand in for a global in a browser: an element with
// `id="__pyreon_report_error__"` is a truthy named property of `window`. The
// bridge must be recognised by type, never by truthiness (same class as #4887).
describe('the reactivity error bridge is never a non-function global', () => {
  const host = globalThis as { __pyreon_report_error__?: unknown }

  test('a truthy non-function in the slot: the bridge is installed and an effect error reaches the handler', async () => {
    const { effect, signal: sig, setErrorHandler } = await import('@pyreon/reactivity')
    const saved = host.__pyreon_report_error__
    const markup = { tagName: 'DIV', id: '__pyreon_report_error__' }
    host.__pyreon_report_error__ = markup
    const seen: unknown[] = []
    setErrorHandler(() => {})
    try {
      const off = registerErrorHandler((ctx) => seen.push(ctx.error))
      expect(typeof host.__pyreon_report_error__).toBe('function')
      const s = sig(0)
      const boom = new Error('effect boom')
      effect(() => {
        if (s() === 1) throw boom
      })
      expect(() => s.set(1)).not.toThrow()
      expect(seen).toContain(boom)
      off()
    } finally {
      host.__pyreon_report_error__ = saved
      setErrorHandler(undefined as unknown as (err: unknown) => void)
    }
  })

  test('the effect error path does not call a non-function in the slot', async () => {
    const { effect, signal: sig, setErrorHandler } = await import('@pyreon/reactivity')
    const saved = host.__pyreon_report_error__
    host.__pyreon_report_error__ = { id: '__pyreon_report_error__' }
    const handled: unknown[] = []
    setErrorHandler((err) => handled.push(err))
    try {
      const s = sig(0)
      effect(() => {
        if (s() === 1) throw new Error('boom')
      })
      expect(() => s.set(1)).not.toThrow()
      expect(handled).toHaveLength(1)
    } finally {
      host.__pyreon_report_error__ = saved
      setErrorHandler(undefined as unknown as (err: unknown) => void)
    }
  })
})
