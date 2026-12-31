// While server HTML is taken over, the system's mode is the one the server
// used; right after, the one of the browser. Core runs in Node, so the browser
// globals are stubbed BEFORE the first import. The walk of the renderer is one
// flag here; real pages are in `color-mode-hydration.browser.test.tsx` of
// `@pyreon/ui-core`.
let changed: ((e: { matches: boolean }) => void) | undefined
const g = globalThis as Record<string, unknown>

g.window = {
  matchMedia: () => ({
    matches: true,
    addEventListener: (_: string, fn: (e: { matches: boolean }) => void) => {
      changed = fn
    },
  }),
}

g.document = { documentElement: {}, querySelector: () => null }
let scheme = ''
g.getComputedStyle = () => ({ colorScheme: scheme })
let observed: (() => void) | undefined

g.MutationObserver = class {
  constructor(tell: () => void) {
    observed = tell
  }

  observe(): void {}
}

/** Writes on `<html>`, which its observer hears in a microtask: one for all writes until then. */
let told = false

const writeOnHtml = (declared: string): void => {
  scheme = declared
  if (told) return
  told = true
  queueMicrotask(() => {
    told = false
    observed?.()
  })
}

const { computed, effect, effectScope, setContextOwner, signal } = await import('@pyreon/reactivity')
const { _hydratesAsServed, _hydratesNow, _osColorMode, _serverModeTag, _setServerMode } = await import('../internal')
const { _setSuspenseHydrating } = await import('../suspense')
const { provideColorMode, systemColorMode, useColorMode } = await import('../color-mode')

/** `fn` as the renderer runs it over server HTML. */
function walk<T>(fn: () => T): T {
  const outer = _setSuspenseHydrating(true)
  try {
    return fn()
  } finally {
    _setSuspenseHydrating(outer)
  }
}

/** A part of the page that shows `read()`, with everything it has shown. */
function part(read: () => unknown): unknown[] {
  const shown: unknown[] = []
  effect(() => void shown.push(read()))

  return shown
}

function below(provider: () => void): () => 'light' | 'dark' {
  const outer = effectScope()
  const prev = setContextOwner(outer)
  try {
    provider()
    const child = effectScope()
    child._parent = outer
    setContextOwner(child)

    return useColorMode()
  } finally {
    setContextOwner(prev)
  }
}

afterEach(() => {
  changed?.({ matches: true })
  scheme = ''
  observed?.()
})

describe('the mode while a page hydrates, on a dark system', () => {
  test('is the one of the server, then the one of the browser', async () => {
    const shown = walk(() => part(systemColorMode()))
    expect(shown).toEqual(['light'])
    await Promise.resolve()
    expect(shown).toEqual(['light', 'dark'])
    changed!({ matches: false })
    expect(shown).toEqual(['light', 'dark', 'light'])
  })

  test('a part that hydrates later gets the one of the server too, and nobody else runs again', async () => {
    const first = part(systemColorMode())
    expect(first).toEqual(['dark'])
    const late = walk(() => part(systemColorMode()))
    expect(late).toEqual(['light'])
    await Promise.resolve()
    expect(late).toEqual(['light', 'dark'])
    expect(first).toEqual(['dark'])
  })

  test('the same below a provider that has the mode of the browser already', async () => {
    const mode = below(() => provideColorMode('system'))
    expect(mode()).toBe('dark')
    const late = walk(() => part(mode))
    expect(late).toEqual(['light'])
    await Promise.resolve()
    expect(late).toEqual(['light', 'dark'])
  })

  test('the same through a computed and a provider over it', async () => {
    const { mode, late } = walk(() => {
      const wish = computed(() => systemColorMode()())
      const read = below(() => provideColorMode(() => wish()))

      return { mode: read, late: part(read) }
    })
    expect(late).toEqual(['light'])
    await Promise.resolve()
    expect(late).toEqual(['light', 'dark'])
    expect(mode()).toBe('dark')
  })

  test('a provider with a fixed mode has it at once', async () => {
    const shown = walk(() => part(below(() => provideColorMode('dark'))))
    await Promise.resolve()
    expect(shown).toEqual(['dark'])
  })

  test('a read that nothing repeats gets the mode of the browser', () => {
    expect(walk(() => systemColorMode()())).toBe('dark')
    expect(walk(() => below(() => provideColorMode('system'))())).toBe('dark')
  })

  test('so does a read or an effect in onMount, which runs before the rest of the page has changed', async () => {
    const { mode, shown } = walk(() => {
      const read = below(() => provideColorMode(systemColorMode()))

      return { mode: read, shown: part(read) }
    })
    expect(shown).toEqual(['light'])
    expect(mode()).toBe('dark')
    const drawn = part(mode)
    await Promise.resolve()
    expect(shown).toEqual(['light', 'dark'])
    expect(mode()).toBe('dark')
    expect(drawn).toEqual(['dark'])
    changed!({ matches: false })
    expect(drawn).toEqual(['dark', 'light'])
  })

  test('a write that is not for the page of the server waits for the mode of the browser', async () => {
    const mode = systemColorMode()
    const written: string[] = []
    walk(() => effect(() => {
      if (!_hydratesNow()) written.push(mode())
    }))
    expect(written).toEqual([])
    await Promise.resolve()
    expect(written).toEqual(['dark'])
    changed!({ matches: false })
    expect(written).toEqual(['dark', 'light'])
  })

  test('an effect that writes the mode to <html> does not make the one of the server the scheme of the page', async () => {
    const mode = systemColorMode()
    const shown = walk(() => {
      mode()
      writeOnHtml('')

      return part(() => {
        writeOnHtml(mode())

        return mode()
      })
    })
    expect(shown).toEqual(['light'])
    await new Promise((done) => setTimeout(done))
    expect(shown).toEqual(['light', 'dark'])
    expect(scheme).toBe('dark')
  })

  test('a part that is only mounted has the mode of the browser', async () => {
    const shown = part(systemColorMode())
    await Promise.resolve()
    expect(shown).toEqual(['dark'])
  })

  test('on a light system nobody runs twice', async () => {
    changed!({ matches: false })
    const other = signal(0)
    const shown = walk(() => [
      part(systemColorMode()),
      part(below(() => provideColorMode('system'))),
      part(() => [_hydratesAsServed(_osColorMode)(), other()].join()),
    ])
    await Promise.resolve()
    expect(shown).toEqual([['light'], ['light'], ['light,0']])
  })
})

describe('the tag of a page', () => {
  test('is there when the server did not use light', () => {
    expect(_serverModeTag()).toBe('')
    _setServerMode(() => 'dark')
    expect(_serverModeTag()).toBe('<meta name="pyreon-color-mode" content="dark">')
    _setServerMode(() => 'light')
  })
})
