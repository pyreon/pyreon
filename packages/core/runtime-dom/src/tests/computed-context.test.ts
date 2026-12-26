/**
 * A computed resolves context where it was CREATED, like an effect, not where it happens to be read (#5360). Before, a
 * computed first read outside a component (an event handler, a test) got the context default, and never tracked the
 * provided value.
 */
import { setFlagsFromString } from 'node:v8'
import { runInNewContext } from 'node:vm'
import { createContext, h, provide, useContext } from '@pyreon/core'
import type { Computed, EffectScope } from '@pyreon/reactivity'
import { computed, effectScope, getContextOwner, runWithContextOwner, setCurrentScope, signal } from '@pyreon/reactivity'
import { hydrateRoot, mount } from '../index'

const Lang = createContext<() => string>(() => 'default')

function mountUnder(value: () => string, setup: () => void): () => void {
  const root = document.createElement('div')
  const Child = () => {
    setup()
    return h('p', null)
  }
  const Owner = () => {
    provide(Lang, value)
    return h(Child, null)
  }

  return mount(h(Owner, null), root)
}

describe('useContext inside a computed', () => {
  it('first read outside the component: the provided value, tracked', () => {
    const lang = signal('de')
    let label!: Computed<string>
    const unmount = mountUnder(lang, () => {
      label = computed(() => useContext(Lang)())
    })

    expect(getContextOwner()).toBeNull()
    expect(label()).toBe('de')
    lang.set('fr')
    expect(label()).toBe('fr')
    unmount()
  })

  it('read inside first, then recomputed from outside: still the provided value', () => {
    const lang = signal('de')
    let label!: Computed<string>
    const unmount = mountUnder(lang, () => {
      label = computed(() => useContext(Lang)())
      expect(label()).toBe('de')
    })

    lang.set('fr')
    expect(label()).toBe('fr')
    unmount()
  })

  it('read by a component under a nearer provider: the provider it was created under wins', () => {
    let label!: Computed<string>
    const outer = mountUnder(
      () => 'outer',
      () => {
        label = computed(() => useContext(Lang)())
      },
    )
    let seen = ''
    const inner = mountUnder(
      () => 'inner',
      () => {
        seen = `${label()}|${useContext(Lang)()}`
      },
    )

    expect(seen, 'the reader keeps its own context after the read').toBe('outer|inner')
    inner()
    outer()
  })

  it('a chain of computeds, with `equals` and without, resolves each in its own place', () => {
    const lang = signal('de')
    let label!: Computed<string>
    const unmount = mountUnder(lang, () => {
      const inner = computed(() => useContext(Lang)(), { equals: (a, b) => a === b })
      label = computed(() => `${inner()}/${useContext(Lang)()}`)
    })

    expect(label()).toBe('de/de')
    lang.set('fr')
    expect(label()).toBe('fr/fr')
    unmount()
  })

  it('a throwing body restores the reader context', () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {})
    let bad!: Computed<string>
    const unmount = mountUnder(
      () => 'de',
      () => {
        bad = computed(() => {
          throw new Error('boom')
        })
      },
    )

    try {
      bad()
    } catch {
      // whether it rethrows is the error handler's business, not this test's
    }
    expect(getContextOwner()).toBeNull()
    unmount()
    error.mockRestore()
  })

  it('created outside any component: resolves where it is read, as before', () => {
    const label = computed(() => useContext(Lang)())
    let seen = ''
    const unmount = mountUnder(
      () => 'de',
      () => {
        seen = label()
      },
    )

    expect(seen).toBe('de')
    unmount()
    label.dispose()
  })

  it('outlives its component: reading it does not throw, evaluated before the unmount or not', () => {
    const lang = signal('de')
    let read!: Computed<string>
    let unread!: Computed<string>
    const unmount = mountUnder(lang, () => {
      read = computed(() => useContext(Lang)())
      unread = computed(() => useContext(Lang)())
    })

    expect(read()).toBe('de')
    unmount()
    lang.set('fr')
    expect(read(), 'a disposed computed keeps its last value').toBe('de')
    expect(() => unread()).not.toThrow()
  })
})

describe('a stopped owner', () => {
  // A store's computed: created by the first page that used the store, disposed by nobody, read by the next page.
  function storeLabel(): { label: Computed<string>; bump: () => void; unmount: () => void } {
    const n = signal(0)
    let label!: Computed<string>
    const unmount = mountUnder(
      () => 'de',
      () => {
        setCurrentScope(null)
        label = computed(() => `${useContext(Lang)()}${n()}`)
      },
    )

    return { label, bump: () => n.update((v) => v + 1), unmount }
  }

  function readUnder(value: string, label: () => string): string {
    let seen = ''
    mountUnder(
      () => value,
      () => {
        seen = label()
      },
    )()

    return seen
  }

  it('a computed that outlives the page that created it resolves where it is read', () => {
    const { label, bump, unmount } = storeLabel()
    expect(label()).toBe('de0')
    bump()
    expect(readUnder('fr', label), 'its page is still mounted').toBe('de1')

    unmount()
    bump()
    expect(readUnder('fr', label), 'its page is gone').toBe('fr2')
    label.dispose()
  })

  it('so does one whose first read comes after its page is gone, and one from a page with no provider', () => {
    const { label, unmount } = storeLabel()
    unmount()
    expect(readUnder('fr', label)).toBe('fr0')
    label.dispose()

    let bare!: Computed<string>
    const App = () => {
      setCurrentScope(null)
      bare = computed(() => useContext(Lang)())
      return h('p', null)
    }
    mount(h(App, null), document.createElement('div'))()
    expect(readUnder('fr', bare)).toBe('fr')
    bare.dispose()
  })

  it('the same for a page that was hydrated', () => {
    let bare!: Computed<string>
    const App = () => {
      setCurrentScope(null)
      bare = computed(() => useContext(Lang)())

      return h('p', null)
    }
    const page = document.createElement('div')
    page.innerHTML = '<p></p>'
    hydrateRoot(page, h(App, null))()
    expect(readUnder('fr', bare)).toBe('fr')
    bare.dispose()
  })

  it('is not kept alive by a disposed computed that is still referenced', async () => {
    // Production: the dev registry holds nodes and scopes by design.
    const env = process.env.NODE_ENV
    process.env.NODE_ENV = 'production'
    const held: Computed<string>[] = []
    let ref!: WeakRef<EffectScope>
    try {
      ;(() => {
        const owner = effectScope()
        ref = new WeakRef(owner)
        const [read, unread] = runWithContextOwner(owner, () => [computed(() => useContext(Lang)()), computed(() => useContext(Lang)())])
        read!()
        owner.dispose()
        read!.dispose()
        unread!.dispose()
        unread!() // its one late evaluation, at the place of its reader
        held.push(read!, unread!)
      })()
    } finally {
      if (env === undefined) delete process.env.NODE_ENV
      else process.env.NODE_ENV = env
    }
    setFlagsFromString('--expose-gc')
    const gc = runInNewContext('gc') as () => void
    await new Promise((r) => setTimeout(r, 0))
    gc()

    expect(ref.deref()).toBeUndefined()
    expect(held.map((c) => c())).toEqual(['default', 'default'])
  })
})
