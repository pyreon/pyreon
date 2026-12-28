/**
 * One run of the body of a compat component: what belongs to the run, what belongs to the instance, and what a run
 * that fails leaves behind. The layers' own tests drive it through their entry functions; these pin the rule on its own.
 */
import { effect, effectScope, getCurrentScope, setCurrentScope, setErrorHandler, signal } from '@pyreon/reactivity'
import { _lasting, _setRequestOwnerReader } from '@pyreon/reactivity/internal'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { _setAppComponent } from '../app-component'
import {
  _compatRuns,
  _devCause,
  _devCountStart,
  _devEvent,
  _forInstance,
  _hooksOfRun,
  _instanceOwner,
  _instanceScope,
  _nextRun,
  _takeRunHooks,
} from '../compat-run'
import { _lendParts, _nextParts, _showParts, type Part, type PartsHolder } from '../compat-parts'
import { popErrorBoundary, pushErrorBoundary, runWithHooks } from '../component'
import { createContext, provide, useContext } from '../context'
import { onMount, onUnmount, onUpdate } from '../lifecycle'
import type { ComponentFn, VNode, VNodeChild } from '../types'

const newInstance = () => ({ unmounted: false, unmountCallbacks: [] as (() => void)[] })

/** Does with what `show()` gives what a renderer does: the body in a scope, then `onMount`. `end()` takes it off again. */
function mount(shown: VNodeChild) {
  const { type, props } = shown as VNode
  const scope = effectScope()
  const outer = getCurrentScope()
  setCurrentScope(scope)
  try {
    const { vnode, hooks } = runWithHooks(type as ComponentFn, props)
    const cleanups = (hooks.mount ?? []).map((fn) => fn())

    return {
      name: (type as Function).name,
      content: vnode,
      end() {
        for (const cleanup of cleanups) cleanup?.()
        for (const fn of hooks.unmount ?? []) fn()
        scope.dispose()
      },
    }
  } finally {
    setCurrentScope(outer)
  }
}

/** The error that `run` throws. */
function thrownBy(run: () => unknown): unknown {
  try {
    run()
  } catch (error) {
    return error
  }
  throw new Error('nothing was thrown')
}

afterEach(() => {
  setCurrentScope(null)
})

describe('the part of a hook that lasts over the runs', () => {
  it('outlives the content of its run, and ends at once when the run that made it is not shown', () => {
    const log: string[] = []
    const instance = newInstance()
    let asked = ['a']
    const usePart = (name: string): string =>
      _lasting(name, null, () => {
        onMount(() => {
          log.push(`${name} starts`)

          return () => void log.push(`${name} stops`)
        })
        onUnmount(() => log.push(`${name} ends`))

        return name
      })
    const run = _compatRuns(instance, function Page() {}, () => asked.map(usePart).join(' '))
    const steps = (): string[] => log.splice(0)

    let page = mount(run().show())
    expect(steps()).toEqual(['a starts'])
    asked = ['a', 'b']
    run().drop()
    expect(steps()).toEqual(['b ends'])
    page.end()
    page = mount(run().show())
    expect([page.content, steps()]).toEqual(['a b', ['b starts']])
    asked = ['b']
    page.end()
    page = mount(run().show())
    expect(steps()).toEqual(['a ends', 'a stops'])
    asked = []
    page.end()
    page = mount(run().show())
    expect(steps()).toEqual(['b ends', 'b stops'])
    asked = ['a']
    page.end()
    page = mount(run().show())
    page.end()
    for (const end of instance.unmountCallbacks) end()
    expect(steps()).toEqual(['a starts', 'a ends', 'a stops'])
  })

  it('is made once when it has no hooks of its own, and one whose onMount returns nothing starts once', () => {
    const instance = newInstance()
    const make = vi.fn(() => ({}))
    const started = vi.fn(() => undefined)
    const seen: unknown[] = []
    const run = _compatRuns(instance, function Page() {}, () => {
      seen.push(_lasting('plain', null, make))
      _lasting('starts', null, () => onMount(started))

      return null
    })
    mount(run().show()).end()
    mount(run().show()).end()

    expect(make).toHaveBeenCalledTimes(1)
    expect(seen[1]).toBe(seen[0])
    expect(started).toHaveBeenCalledTimes(1)
    expect(() => instance.unmountCallbacks.forEach((end) => end())).not.toThrow()
  })

  it('leaves nothing when it cannot be made, and the run has failed', () => {
    const error = new Error('no socket')
    const source = signal(0)
    const inside = vi.fn()
    const ended = vi.fn()
    const run = _compatRuns(newInstance(), function Page() {}, () => {
      _lasting('socket', null, () => {
        effect(() => inside(source()))
        onUnmount(ended)
        throw error
      })

      return null
    })()
    source.set(1)

    expect(run.failed).toEqual({ error })
    expect(inside).toHaveBeenCalledTimes(1)
    expect(ended).toHaveBeenCalledTimes(1)
  })

  it('ends when the content of its run is replaced before it was on the page', () => {
    const ended: string[] = []
    const instance = newInstance()
    let asked = ['a']
    const usePart = (name: string): string =>
      _lasting(name, null, () => {
        onUnmount(() => ended.push(name))

        return name
      })
    const run = _compatRuns(instance, function Page() {}, () => asked.map(usePart).join(' '))
    mount(run().show())
    asked = ['a', 'b']
    // Its body has run, and its mount hooks never do.
    const { type, props } = run().show() as VNode
    runWithHooks(type as ComponentFn, props)
    expect(ended).toEqual([])
    asked = ['a', 'c']
    expect(mount(run().show()).content).toBe('a c')

    expect(ended).toEqual(['b'])
  })
})

describe('the parts of a layer that keeps them itself', () => {
  const lend = (holder: PartsHolder, names: string[], ended: string[]): Part[] => {
    const scope = effectScope()
    const parts = _lendParts(holder, scope, (make) => {
      const own = effectScope()

      return { value: own.runInScope(make), scope: own }
    })
    for (const name of names) scope._last!(name, `${name} next`, () => getCurrentScope()!.add(() => void ended.push(name)))

    return parts
  }

  it('the last ones that come next are the ones on the page', () => {
    const ended: string[] = []
    const holder: PartsHolder = {}
    _showParts(holder)
    expect(holder.parts).toBeUndefined()

    _nextParts(holder, lend(holder, ['a'], ended))
    _nextParts(holder, lend(holder, ['b'], ended))
    expect(ended).toEqual(['a'])
    _showParts(holder)
    expect(holder.parts?.map((part) => part.now())).toEqual(['b next'])

    _nextParts(holder, lend(holder, [], ended))
    _showParts(holder)
    expect(ended).toEqual(['a', 'b'])
  })
})

describe('a run of the body', () => {
  it('is mounted as a component with the name of the one the app wrote', () => {
    const run = _compatRuns(newInstance(), function Clock() {}, () => 'content')()

    expect(run.failed).toBeNull()
    expect(run.content).toBe('content')
    expect(mount(run.show())).toMatchObject({ name: 'Clock', content: 'content' })
  })

  it('starts the hooks of Pyreon with its content, and ends them when the content goes', () => {
    const order: string[] = []
    const run = _compatRuns(newInstance(), () => {}, () => {
      onMount(() => {
        order.push('mount')

        return () => order.push('end of mount')
      })
      onUnmount(() => order.push('unmount'))

      return null
    })()
    expect(order).toEqual([])

    const mounted = mount(run.show())
    expect(order).toEqual(['mount'])
    mounted.end()
    expect(order).toEqual(['mount', 'end of mount', 'unmount'])
  })

  it('has the effects of its body to itself: the next run starts its own', () => {
    const source = signal(0)
    const seen: string[] = []
    let n = 0
    const next = _compatRuns(newInstance(), () => {}, () => {
      const name = `run ${++n}`
      effect(() => void seen.push(`${name}: ${source()}`))

      return null
    })
    const first = mount(next().show())
    const second = mount(next().show())
    first.end()
    seen.length = 0
    source.set(1)
    expect(seen).toEqual(['run 2: 1'])

    second.end()
    source.set(2)
    expect(seen).toEqual(['run 2: 1'])
  })

  it('tells onUpdate when an effect of the body has run again', async () => {
    const source = signal(0)
    const updated = vi.fn()
    const mounted = mount(
      _compatRuns(newInstance(), () => {}, () => {
        onUpdate(updated)
        effect(() => void source())

        return null
      })().show(),
    )
    source.set(1)
    await Promise.resolve()
    expect(updated).toHaveBeenCalledTimes(1)
    mounted.end()
  })

  it('gives its content what the body provides, and nothing to the component around it', () => {
    const Name = createContext('none')
    const around = effectScope()
    setCurrentScope(around)
    const seen: string[] = []
    const run = _compatRuns(newInstance(), () => {}, () => {
      provide(Name, 'own')

      return null
    })()
    seen.push(useContext(Name))
    const { type, props } = run.show() as VNode
    runWithHooks(() => {
      ;(type as ComponentFn)(props)
      seen.push(useContext(Name))

      return null
    }, {})

    expect(seen).toEqual(['none', 'own'])
    around.dispose()
  })

  it('ends what the body has set up when its content is not shown', () => {
    const source = signal(0)
    const inside = vi.fn()
    const mounted = vi.fn()
    const unmounted = vi.fn()
    const run = _compatRuns(newInstance(), () => {}, () => {
      effect(() => inside(source()))
      onMount(mounted)
      onUnmount(unmounted)

      return null
    })()
    run.drop()
    source.set(1)

    expect(inside).toHaveBeenCalledTimes(1)
    expect(mounted).not.toHaveBeenCalled()
    expect(unmounted).toHaveBeenCalledTimes(1)
  })
})

describe('a body that throws', () => {
  const error = new Error('the body failed')

  /** Runs that fail when `fails()` says so. */
  function failing(fails: () => boolean, before: () => void = () => {}) {
    return _compatRuns(newInstance(), function Broken() {}, () => {
      before()
      if (fails()) throw error

      return 'content'
    })
  }

  it('leaves nothing it had set up before', () => {
    const source = signal(0)
    const inside = vi.fn()
    const unmounted = vi.fn()
    const run = failing(() => true, () => {
      effect(() => inside(source()))
      onUnmount(unmounted)
    })()
    source.set(1)

    expect(run.failed).toEqual({ error })
    expect(inside).toHaveBeenCalledTimes(1)
    expect(unmounted).toHaveBeenCalledTimes(1)
  })

  it('is thrown by the component to mount in the first run, under the name of the component', () => {
    const shown = failing(() => true)().show() as VNode

    expect((shown.type as Function).name).toBe('Broken')
    expect(thrownBy(() => mount(shown))).toBe(error)
  })

  it('goes to the error boundary when an earlier run is on the page', () => {
    const taken = vi.fn(() => true)
    let fails = false
    const next = failing(() => fails)
    mount(next().show())
    fails = true
    const run = next()
    pushErrorBoundary(taken)
    try {
      expect(run.show()).toBeNull()
    } finally {
      popErrorBoundary(taken)
    }
    expect(taken.mock.calls[0]).toEqual([error, undefined])

    // No boundary: it is an error of whoever asked for the run
    expect(thrownBy(() => run.show())).toBe(error)
  })
})

describe('a run on a server', () => {
  const request = effectScope()

  beforeEach(() => {
    _setRequestOwnerReader(() => request)
  })

  afterEach(() => {
    _setRequestOwnerReader(() => undefined)
  })

  it('throws what the body threw where the boundary waits for it, also the first time', () => {
    const error = new Error('the body failed')
    const unmounted = vi.fn()
    const run = _compatRuns(newInstance(), () => {}, () => {
      onUnmount(unmounted)
      throw error
    })()

    expect(thrownBy(() => run.show())).toBe(error)
    expect(unmounted).not.toHaveBeenCalled()
  })

  it('shows the content, and has no scope of its own', () => {
    let owner: unknown = 'not asked'
    const run = _compatRuns(newInstance(), () => {}, () => {
      owner = _instanceOwner(newInstance())

      return 'content'
    })()

    expect(mount(run.show()).content).toBe('content')
    expect(owner).toBe(getCurrentScope())
    run.drop()
  })
})

describe('what belongs to the instance', () => {
  it('lives on in the next run, and ends when the instance is removed', () => {
    const instance = newInstance()
    const source = signal(0)
    const seen = vi.fn()
    const next = _compatRuns(instance, () => {}, () => {
      _forInstance(instance, () => effect(() => seen(source())))

      return null
    })
    mount(next().show()).end()
    source.set(1)
    expect(seen).toHaveBeenLastCalledWith(1)

    for (const fn of instance.unmountCallbacks) fn()
    source.set(2)
    expect(seen).toHaveBeenLastCalledWith(1)
  })

  it('leaves the rest of the body to its run, which ends first', () => {
    const instance = newInstance()
    const source = signal(0)
    const rest = vi.fn()
    const next = _compatRuns(instance, () => {}, () => {
      _forInstance(instance, () => effect(() => void source()))
      effect(() => rest(source()))

      return null
    })
    mount(next().show()).end()
    source.set(1)

    expect(rest).toHaveBeenCalledTimes(1)
  })

  it('ends with an owner inside the body too, when it was made under one', () => {
    const instance = newInstance()
    const source = signal(0)
    const seen = vi.fn()
    const own = effectScope()
    _compatRuns(instance, () => {}, () => {
      own.runInScope(() => _forInstance(instance, () => effect(() => seen(source()))))

      return null
    })()
    own.dispose()
    source.set(1)

    expect(seen).toHaveBeenCalledTimes(1)
  })

  it('has one scope, which the body hands out as its owner', () => {
    const instance = newInstance()
    const stopped = vi.fn()
    const owners: unknown[] = []
    const next = _compatRuns(instance, () => {}, () => {
      owners.push(_instanceOwner(instance))

      return null
    })
    mount(next().show()).end()
    next()
    const scope = _instanceScope(instance)
    expect(owners).toEqual([scope, scope])

    scope.add({ dispose: stopped })
    expect(stopped).not.toHaveBeenCalled()
    for (const fn of instance.unmountCallbacks) fn()
    expect(stopped).toHaveBeenCalledTimes(1)
  })

  it('is not asked for outside a body: the owner is the one of the code that asks', () => {
    const instance = newInstance()
    const own = effectScope()

    expect(_instanceOwner(instance)).toBeNull()
    expect(own.runInScope(() => _instanceOwner(instance))).toBe(own)
    expect(instance.unmountCallbacks).toEqual([])
  })
})

describe('_nextRun', () => {
  const reported = vi.fn()

  beforeEach(() => {
    reported.mockClear()
    setErrorHandler(reported)
  })

  afterEach(() => {
    setErrorHandler((error) => {
      throw error
    })
  })

  it('stops a component that asks for the next run in each run, and says so', () => {
    let runs = 0
    const instance = {}
    const again = () => {
      if (++runs < 1000) _nextRun(instance, Loop)(again)
    }
    function Loop() {}
    _nextRun(instance, Loop)(again)

    expect(runs).toBe(50)
    expect(reported).toHaveBeenCalledTimes(1)
    expect(reported.mock.calls[0]?.[0]).toMatchObject({
      message: expect.stringMatching(/^\[Pyreon\] Stopped <Loop> after 50 renders in a row\. It sets state each time/),
    })
  })

  it('calls a component without a name Anonymous', () => {
    const instance = {}
    const again = () => _nextRun(instance, (() => () => {})())(again)
    again()

    expect(String(reported.mock.calls[0]?.[0])).toContain('Stopped <Anonymous>')
  })

  it('goes on along a chain of many components, and counts anew when nothing is running', () => {
    let runs = 0
    const row = () => {
      if (++runs < 200) _nextRun({}, row)(row)
    }
    _nextRun({}, row)(row)
    expect(runs).toBe(200)

    const instance = {}
    for (let i = 0; i < 200; i++) _nextRun(instance, row)(() => runs++)
    expect(runs).toBe(400)
    expect(reported).not.toHaveBeenCalled()
  })

  it('stops in production too, and says only that it did', () => {
    vi.stubEnv('NODE_ENV', 'production')
    let runs = 0
    const instance = {}
    const again = () => {
      if (++runs < 1000) _nextRun(instance, Loop)(again)
    }
    function Loop() {}
    try {
      _nextRun(instance, Loop)(again)
    } finally {
      vi.unstubAllEnvs()
    }

    expect(runs).toBe(50)
    expect(String(reported.mock.calls[0]?.[0])).toBe('Error: [Pyreon] Stopped <Loop> after 50 renders in a row.')
  })

  it('forgets the chain when a run throws', () => {
    const instance = {}
    const error = new Error('the run failed')
    for (let i = 0; i < 60; i++) {
      const next = _nextRun(instance, () => {})
      expect(thrownBy(() => next(() => { throw error }))).toBe(error)
    }
    expect(reported).not.toHaveBeenCalled()
  })
})

describe('the warning about onMount in every run', () => {
  const page = globalThis as { event?: unknown }
  let warn: ReturnType<typeof vi.spyOn>

  beforeEach(() => {
    vi.useFakeTimers()
    warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
  })

  afterEach(() => {
    vi.useRealTimers()
    warn.mockRestore()
    delete page.event
    _devCause(undefined)
    _setAppComponent('', null)
  })

  /** `times` runs with an `onMount`, `pause` ms apart. */
  function start(times: number, pause = 0, component: Function = function Poll() {}) {
    const instance = {}
    for (let i = 0; i < times; i++) {
      _devCountStart(instance, component)
      vi.advanceTimersByTime(pause)
    }

    return (more: number) => {
      for (let i = 0; i < more; i++) _devCountStart(instance, component)
    }
  }

  it('comes at the 25th start in a row, once for a component', () => {
    _setAppComponent('vue', (component) => component)
    const Poll = function Poll() {}
    const go = start(25, 0, Poll)
    expect(warn).not.toHaveBeenCalled()
    go(1)
    expect(warn).toHaveBeenCalledTimes(1)
    expect(warn.mock.calls[0]?.[0]).toMatch(/^\[Pyreon\] <Poll>: onMount\(\).*has started 25 times in a row.* use onMounted\(\)\.$/)

    go(30)
    start(60, 0, Poll)
    expect(warn).toHaveBeenCalledTimes(1)
  })

  it('names the hook of the framework, or none when no layer is known', () => {
    start(60, 0, (() => () => {})())

    expect(warn.mock.calls[0]?.[0]).toMatch(/^\[Pyreon\] <Anonymous>: .* use the hook of your framework\.$/)
  })

  it('does not come in production, where a run starts and ends its hooks all the same', () => {
    vi.stubEnv('NODE_ENV', 'production')
    const log: string[] = []
    const run = _compatRuns(newInstance(), function Poll() {}, () => {
      onMount(() => {
        log.push('starts')

        return () => log.push('stops')
      })

      return 'content'
    })
    try {
      start(60)
      const page = mount(run().show())
      expect(page).toMatchObject({ name: 'Poll', content: 'content' })
      page.end()
    } finally {
      vi.unstubAllEnvs()
    }

    expect(log).toEqual(['starts', 'stops'])
    expect(warn).not.toHaveBeenCalled()
  })

  it('does not come for a clock, which pauses between two starts', () => {
    start(100, 1000)

    expect(warn).not.toHaveBeenCalled()
  })

  it('does not come for runs the user asked for, each with an event of its own', () => {
    const instance = {}
    for (let i = 0; i < 100; i++) {
      _devCause({})
      _devCountStart(instance, () => {})
    }
    expect(warn).not.toHaveBeenCalled()
  })

  it('counts an event once, however many runs follow it', () => {
    _devCause({})
    start(60)

    expect(warn).toHaveBeenCalledTimes(1)
  })

  it('counts what a run asks for with the event it was asked in', () => {
    page.event = { target: { nodeType: 1 } }
    const instance = {}
    for (let i = 0; i < 24; i++) _devCountStart(instance, () => {})
    const next = _nextRun(instance, () => {})
    delete page.event
    next(() => _devCountStart(instance, () => {}))
    for (let i = 0; i < 24; i++) _devCountStart(instance, () => {})

    expect(warn).not.toHaveBeenCalled()
  })

  it('takes an event of the page or its window, not one of a request', () => {
    expect(_devEvent()).toBeUndefined()
    for (const [target, counts] of [[{ nodeType: 1 }, true], [globalThis, true], [{ status: 200 }, false], [null, false]] as const) {
      const event = { target }
      page.event = event
      expect(_devEvent()).toBe(counts ? event : undefined)
    }
  })
})

describe('the hooks of a run in React and Preact', () => {
  it('are taken from the mount the body runs in, which keeps the others', () => {
    const mounted = () => undefined
    const unmounted = () => {}
    const captured = vi.fn()
    let own: ReturnType<typeof _takeRunHooks> = null
    const { hooks } = runWithHooks(() => {
      onMount(mounted)
      onUnmount(unmounted)
      onUpdate(captured)
      own = _takeRunHooks()

      return null
    }, {})

    expect(own).toMatchObject({ mount: [mounted], unmount: [unmounted] })
    expect(hooks).toMatchObject({ mount: null, unmount: null, update: [captured] })
  })

  it('are none when the body registered none, and none outside a body', () => {
    let own: unknown = 'not asked'
    runWithHooks(() => {
      own = _takeRunHooks()

      return null
    }, {})

    expect(own).toBeNull()
    expect(_takeRunHooks()).toBeNull()
  })

  it('are collected in a run without a mount, and the frame around it stays', () => {
    const inner = () => undefined
    const outer = () => undefined
    let own: ReturnType<typeof _hooksOfRun> = null
    const { hooks } = runWithHooks(() => {
      onMount(outer)
      own = _hooksOfRun(() => onMount(inner))

      return null
    }, {})

    expect(own).toMatchObject({ mount: [inner] })
    expect(hooks.mount).toEqual([outer])
    expect(_hooksOfRun(() => {})).toBeNull()
  })

  it('gives the frame back when the body throws', () => {
    const outer = () => undefined
    const error = new Error('the body failed')
    const { hooks } = runWithHooks(() => {
      expect(thrownBy(() => _hooksOfRun(() => { throw error }))).toBe(error)
      onMount(outer)

      return null
    }, {})

    expect(hooks.mount).toEqual([outer])
  })
})
