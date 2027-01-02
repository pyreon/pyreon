/** `onMount` after insertion (#5537): what happens when hooks and mounts get in each other's way. */
import { createContext, ErrorBoundary, For, h, onMount, onUnmount, Portal, provide, registerErrorHandler, useContext } from '@pyreon/core'
import { _bind, batch, signal } from '@pyreon/reactivity'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { hydrateRoot, KeepAlive, mount, TransitionGroup } from '../index'

const ends: (() => void)[] = []
const log: string[] = []

function host(): HTMLElement {
  const el = document.createElement('div')
  document.body.append(el)
  ends.push(() => el.remove())

  return el
}

/** Logs its hook with whether its element is in the document, and its cleanup. */
function Probe(props: { name: string }) {
  let el: HTMLElement | null = null
  onMount(() => {
    log.push(`${props.name} ${el!.isConnected}`)

    return () => log.push(`${props.name} end`)
  })

  return h('i', { ref: (e: HTMLElement | null) => (el = e ?? el) }, props.name)
}

afterEach(() => {
  for (const end of ends.splice(0).reverse()) end()
  log.length = 0
  vi.restoreAllMocks()
})

describe('a hook that removes its own content', () => {
  it('in a condition: one cleanup, nothing stays, and it can open again', () => {
    const open = signal(false)
    const el = host()
    const once = signal(true)
    const Closer = () => {
      onMount(() => {
        if (once.peek()) open.set(false)

        return () => log.push('closer end')
      })
      onUnmount(() => log.push('closer unmount'))

      return h('b', null, 'closer')
    }
    ends.push(mount(h('main', null, () => (open() ? h(Closer, null) : null)), el))
    open.set(true)
    expect(el.querySelectorAll('b')).toHaveLength(0)
    expect(log).toEqual(['closer unmount', 'closer end'])
    once.set(false)
    open.set(true)
    expect(el.querySelectorAll('b')).toHaveLength(1)
  })
})

describe('what a hook returns', () => {
  /** A component with this hook is mounted, or hydrated, and removed. Gives back what was logged and reported. */
  async function withHook(hook: () => unknown, start: 'mount' | 'hydrate' = 'mount'): Promise<string[]> {
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {})
    const reported: string[] = []
    const stopReports = registerErrorHandler((context) => reported.push(`${context.component} ${context.phase}`))
    const Page = () => {
      // What a JavaScript app can write: TypeScript refuses some of these.
      onMount(hook as () => void)

      return h('p', null, 'page')
    }
    const el = host()
    if (start === 'hydrate') el.innerHTML = '<p>page</p>'
    const end = start === 'hydrate' ? hydrateRoot(el, h(Page, null)) : mount(h(Page, null), el)
    await Promise.resolve()
    end()
    stopReports()

    return [...logged.mock.calls.map((call) => String(call[0])), ...reported]
  }

  it.each(['mount', 'hydrate'] as const)('an async callback runs, and its promise is no cleanup (%s)', async (start) => {
    expect(
      await withHook(async () => {
        log.push('before')
        await Promise.resolve()
        log.push('after')
      }, start),
    ).toEqual([])
    expect(log).toEqual(['before', 'after'])
  })

  it('a function that an async callback returns is not run', async () => {
    expect(await withHook(async () => () => log.push('end'))).toEqual([])
    expect(log).toEqual([])
  })

  it.each([['true', true], ['a number', 7], ['an object', {}]])('%s is no cleanup', async (_name, value) => {
    expect(await withHook(() => value)).toEqual([])
  })

  it('a function is the cleanup, and it runs once', async () => {
    expect(await withHook(() => () => log.push('end'))).toEqual([])
    expect(log).toEqual(['end'])
  })

  it('an async callback that removes its own component logs nothing', async () => {
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {})
    const open = signal(true)
    const Closer = () => {
      onMount(async () => open.set(false))

      return h('b', null, 'closer')
    }
    const el = host()
    ends.push(mount(h('main', null, () => (open() ? h(Closer, null) : null)), el))
    await Promise.resolve()
    expect(el.querySelectorAll('b')).toHaveLength(0)
    expect(logged).not.toHaveBeenCalled()
  })
})

describe('frames', () => {
  it('provide() in a hook stays in its component', () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    const Name = createContext('none')
    const Late = () => {
      onMount(() => {
        provide(Name, 'late')
      })

      return null
    }
    const Reader = () => {
      onMount(() => {
        log.push(useContext(Name))
      })

      return null
    }
    ends.push(mount(h('main', null, h(Late, null), h(Reader, null)), host()))
    expect(log).toEqual(['none'])
  })
})

describe('a part of the page that a setup opens', () => {
  /** A page part with a condition in it, and a component whose setup opens it, does `then` and throws. */
  const page = (wrap: (content: () => unknown) => unknown = (content) => content) => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const open = signal(false)
    const el = host()
    ends.push(mount(h('aside', null, wrap(() => (open() ? h('div', null, h(Probe, { name: 'part' })) : null)) as never), el))
    const build = (then?: () => void) => {
      const Broken = () => {
        open.set(true)
        then?.()
        throw new Error('broken')
      }
      const Tree = () => h('main', null, h(Probe, { name: 'dropped' }), h(Broken, null))
      ends.push(mount(h(ErrorBoundary, { fallback: () => h(Probe, { name: 'fallback' }) }, h(Tree, null)), host()))
    }

    return { open, el, build }
  }

  it('gets its hooks when the setup throws afterwards; the fallback gets its own, what was dropped none', () => {
    const { build } = page()
    build()
    expect(log).toEqual(['part true', 'fallback true'])
  })

  it('the same when the part is in an ErrorBoundary and a component of its own', () => {
    const Toaster = (props: { children?: unknown }) => h('section', null, props.children as never)
    const { build } = page((content) => h(ErrorBoundary, { fallback: () => 'no' }, h(Toaster, null, content as never)))
    build()
    expect(log).toEqual(['part true', 'fallback true'])
  })

  it('closed again before the throw: its hook ran once, and its cleanup once', () => {
    const { open, el, build } = page()
    build(() => open.set(false))
    expect(log).toEqual(['part true', 'part end', 'fallback true'])
    expect(el.querySelector('i')).toBe(null)
  })

  it('a list row that a setup adds', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const rows = signal(['a'])
    ends.push(
      mount(h('ul', null, h(For as never, { each: rows, by: (r: string) => r, children: (r: string) => h(Probe, { name: r }) } as never)), host()),
    )
    const Broken = () => {
      rows.set(['a', 'b'])
      throw new Error('broken')
    }
    ends.push(mount(h(ErrorBoundary, { fallback: () => 'failed' }, h(Broken, null)), host()))
    expect(log).toEqual(['a true', 'b true'])
  })

  it('a text that becomes an element', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const ready = signal(false)
    ends.push(mount(h('p', null, () => (ready() ? h(Probe, { name: 'text' }) : 'wait')), host()))
    const Broken = () => {
      ready.set(true)
      throw new Error('broken')
    }
    ends.push(mount(h(ErrorBoundary, { fallback: () => 'failed' }, h(Broken, null)), host()))
    expect(log).toEqual(['text true'])
  })

  it('a part of the tree that is being built still waits for the insertion', () => {
    const open = signal(false)
    const Opener = () => {
      open.set(true)

      return null
    }
    ends.push(mount(h('main', null, () => (open() ? h(Probe, { name: 'inner' }) : null), h(Opener, null)), host()))
    expect(log).toEqual(['inner true'])
  })
})

describe('a mount() in a setup', () => {
  for (const isCaught of [false, true]) {
    it(`that fails: what it had built ends with the component around it, ${isCaught ? 'which fails later' : 'which it takes along'}`, () => {
      const inner = host()
      const count = signal(0)
      let reads = 0
      const half = h('p', null, () => `${count()} ${++reads}`, () => {
        throw new Error('half way')
      })
      const Outer = () => {
        try {
          mount(half, inner)
        } catch (error) {
          if (!isCaught) throw error
        }

        throw new Error('later')
      }
      ends.push(mount(h('main', null, h(ErrorBoundary, { fallback: () => 'failed' }, h(Outer, null))), host()))
      expect(reads).toBe(1)
      count.set(1)
      expect(reads).toBe(1)
    })
  }
})

describe('a setup that mounts a page of its own and then fails', () => {
  it('that page stays alive, also what its hook has bound: it belongs to the handle of mount()', () => {
    const inner = host()
    const count = signal(0)
    const Widget = () => {
      onMount(() => {
        // What an element binds that the hook builds with JSX.
        _bind(() => void log.push(`bound ${count()}`))
      })

      return h('p', null, () => `text ${count()}`)
    }
    const Outer = () => {
      ends.push(mount(h(Widget, null), inner))
      throw new Error('after')
    }
    ends.push(mount(h('main', null, h(ErrorBoundary, { fallback: () => 'failed' }, h(Outer, null))), host()))
    count.set(1)
    expect(inner.textContent).toBe('text 1')
    expect(log).toEqual(['bound 0', 'bound 1'])
  })
})

describe('a hook that changes what still waits', () => {
  it('takes a sibling off the page: its hook never runs, its onUnmount does', () => {
    const shown = signal(true)
    const Closer = () => {
      onMount(() => shown.set(false))

      return null
    }
    const Sibling = () => {
      onUnmount(() => log.push('sibling unmount'))

      return h(Probe, { name: 'sibling' })
    }
    const el = host()
    ends.push(mount(h('main', null, h(Closer, null), () => (shown() ? h(Sibling, null) : null), h(Probe, { name: 'last' })), el))
    expect(log).toEqual(['sibling unmount', 'last true'])
    expect(el.textContent).toBe('last')
  })

  it('adds a sibling: that one is on the page and has its hook run before the others go on', () => {
    const shown = signal(false)
    const Opener = () => {
      onMount(() => shown.set(true))

      return null
    }
    ends.push(
      mount(h('main', null, h(Opener, null), () => (shown() ? h(Probe, { name: 'added' }) : null), h(Probe, { name: 'last' })), host()),
    )
    expect(log).toEqual(['added true', 'last true'])
  })

  it('adds and removes list rows', () => {
    const rows = signal(['a', 'b', 'c'])
    const Change = () => {
      onMount(() => rows.set(['c', 'd']))

      return null
    }
    const list = h(For as never, { each: rows, by: (r: string) => r, children: (r: string) => h(Probe, { name: r }) } as never)
    ends.push(mount(h('main', null, h(Change, null), h('ul', null, list)), host()))
    expect(log).toEqual(['d true', 'c true'])
  })

  it('unmounts the whole page: no other hook runs, every onUnmount does', () => {
    const el = host()
    const open = signal(false)
    let stop = (): void => {}
    const Leave = () => {
      onMount(() => {
        stop()

        return () => log.push('leave end')
      })

      return null
    }
    const Other = (props: { name: string }) => {
      onUnmount(() => log.push(`${props.name} unmount`))

      return h(Probe, { name: props.name })
    }
    stop = mount(h('main', null, () => (open() ? h('div', null, h(Leave, null), h(Other, { name: 'x' })) : null)), el)
    open.set(true)
    expect(log).toEqual(['x unmount', 'leave end'])
    expect(el.childNodes).toHaveLength(0)
  })

  it('a condition that changes twice in one batch: one run, one hook', () => {
    const open = signal(false)
    const name = signal('a')
    ends.push(mount(h('main', null, () => (open() ? h(Probe, { name: name() }) : null)), host()))
    batch(() => {
      open.set(true)
      name.set('b')
    })
    expect(log).toEqual(['b true'])
    batch(() => {
      open.set(false)
      open.set(true)
      name.set('c')
    })
    expect(log).toEqual(['b true', 'b end', 'c true'])
  })
})

describe('a setup that unmounts the page', () => {
  it('in a part that was empty: what is built ends once, without onMount', () => {
    const open = signal(false)
    const el = host()
    let stop = (): void => {}
    const Leave = () => {
      stop()
      onUnmount(() => log.push('leave unmount'))

      return h(Probe, { name: 'never' })
    }
    stop = mount(h('main', null, () => (open() ? h(Leave, null) : null)), el)
    open.set(true)
    expect(log).toEqual(['leave unmount'])
    expect(el.childNodes).toHaveLength(0)
    open.set(false)
    open.set(true)
    expect(log).toEqual(['leave unmount'])
  })
})

describe('a hook that mounts', () => {
  it('mount() in a hook: its own hooks have run when it returns', () => {
    const inner = host()
    const Widget = () => {
      onMount(() => {
        const stop = mount(h('div', null, h(Probe, { name: 'widget' })), inner)
        log.push('mounted')

        return stop
      })

      return null
    }
    const stop = mount(h('main', null, h(Widget, null), h(Probe, { name: 'after' })), host())
    expect(log).toEqual(['widget true', 'mounted', 'after true'])
    stop()
    expect(log.slice(3).toSorted()).toEqual(['after end', 'widget end'])
    expect(inner.childNodes).toHaveLength(0)
  })

  // Both build their content in a hook of their own. Also in an element that is not in the document yet.
  for (const isDetached of [false, true]) {
    const place = (): HTMLElement => (isDetached ? document.createElement('div') : host())
    const probe = (name: string) => `${name} ${!isDetached}`

    it(`<KeepAlive>: children before their parents, ${isDetached ? 'detached' : 'in the document'}`, () => {
      const Parent = () => {
        onMount(() => void log.push('parent'))

        return h('main', null, h(KeepAlive, { active: () => true }, h(Probe, { name: 'kept' })), h(Probe, { name: 'after' }))
      }
      ends.push(mount(h(Parent, null), place()))
      expect(log).toEqual([probe('kept'), probe('after'), 'parent'])
    })

    it(`<TransitionGroup>: children before their parents, ${isDetached ? 'detached' : 'in the document'}`, () => {
      const group = {
        items: () => ['a', 'b'],
        by: (name: string) => name,
        render: (name: string) => h('li', null, h(Probe, { name })),
      }
      const Parent = () => {
        onMount(() => void log.push('parent'))

        return h('main', null, h(TransitionGroup<string>, group), h(Probe, { name: 'after' }))
      }
      ends.push(mount(h(Parent, null), place()))
      expect(log).toEqual([probe('a'), probe('b'), probe('after'), 'parent'])
    })
  }

  it('content of a Portal: with the page around it, in document order of the components', () => {
    const target = host()
    const page = h('main', null, h(Probe, { name: 'a' }), h(Portal, { target }, h(Probe, { name: 'dialog' })), h(Probe, { name: 'b' }))
    ends.push(mount(page, host()))
    expect(log).toEqual(['a true', 'dialog true', 'b true'])
    expect(target.textContent).toBe('dialog')
  })

  it('a Portal that a hook opens', () => {
    const target = host()
    const open = signal(false)
    const Opener = () => {
      onMount(() => open.set(true))

      return () => (open() ? h(Portal, { target }, h(Probe, { name: 'dialog' })) : null)
    }
    ends.push(mount(h('main', null, h(Opener, null), h(Probe, { name: 'b' })), host()))
    expect(log).toEqual(['dialog true', 'b true'])
  })
})

describe('a hook that throws', () => {
  /** What the app's error handler got. */
  const watched = () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const got: string[] = []
    ends.push(registerErrorHandler((ctx) => got.push(`${ctx.component} ${ctx.phase} ${(ctx.error as Error).message}`)))

    return got
  }

  it('is logged and reported with its component, the page stays, and the other hooks run', () => {
    const got = watched()
    const Broken = () => {
      onMount(() => {
        throw new Error('no width')
      })
      onMount(() => {
        log.push('second hook')
      })

      return h('b', null, 'broken')
    }
    const el = host()
    ends.push(mount(h('main', null, h(Broken, null), h(Probe, { name: 'next' })), el))
    expect(got).toEqual(['Broken mount no width'])
    expect(console.error).toHaveBeenCalledWith('[Pyreon] Error in onMount hook of <Broken>:', expect.any(Error))
    expect(el.textContent).toBe('brokennext')
    expect(log).toEqual(['second hook', 'next true'])
  })

  it('a hook that makes other content fail: what the ErrorBoundary removes runs none of its hooks', () => {
    watched()
    const bad = signal(false)
    const Trigger = () => {
      onMount(() => bad.set(true))

      return null
    }
    const Broken = () => {
      throw new Error('broken')
    }
    const Inner = () => h('main', null, h(Trigger, null), () => (bad() ? h(Broken, null) : 'fine'), h(Probe, { name: 'removed' }))
    const el = host()
    const page = h('div', null, h(ErrorBoundary, { fallback: () => h(Probe, { name: 'fallback' }) }, h(Inner, null)), h(Probe, { name: 'outside' }))
    ends.push(mount(page, el))
    expect(el.textContent).toBe('fallbackoutside')
    expect(log).toEqual(['fallback true', 'outside true'])
  })

  it('a cleanup of a hook that throws is reported as an unmount', () => {
    const got = watched()
    const Broken = () => {
      onMount(() => () => {
        throw new Error('too late')
      })

      return null
    }
    mount(h(Broken, null), host())()
    expect(got).toEqual(['Broken unmount too late'])
  })
})
