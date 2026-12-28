/**
 * The server resolves the context of a computed at the place where a browser does (#5360): where it was CREATED. Each
 * shape renders with the real server renderer (string and stream) and hydrates the result.
 */
import type { ComponentFn, VNodeChild } from '@pyreon/core'
import { createContext, h, provide, Suspense, useContext } from '@pyreon/core'
import { computed } from '@pyreon/reactivity'
import { renderToStream, renderToString } from '@pyreon/runtime-server'
import { hydrateRoot, onHydrationMismatch } from '../index'

const Lang = createContext<() => string>(() => 'default')
const Other = createContext<() => string>(() => 'none')

const Provider = (p: { v: string; children?: VNodeChild }): VNodeChild => {
  provide(Lang, () => p.v)
  return p.children
}

const Label = (p: { label: () => string }): VNodeChild => h('p', null, () => p.label())
const own = (): (() => string) => computed(() => useContext(Lang)())

const shapes: Record<string, { app: ComponentFn; text: string }> = {
  'created in the App body, the provider is in its JSX': {
    app: () => {
      const label = own()
      return h(Provider, { v: 'inner' }, h('p', null, () => label()))
    },
    text: 'default',
  },
  'created before provide() in the same component': {
    app: () => {
      const label = own()
      provide(Lang, () => 'mine')
      return h('p', null, () => label())
    },
    text: 'default',
  },
  'passed as a prop below a nearer provider': {
    app: () => {
      const Mid = (): VNodeChild => h(Provider, { v: 'inner' }, h(Label, { label: own() }))
      return h(Provider, { v: 'outer' }, h(Mid, null))
    },
    text: 'outer',
  },
  'created after provide() in the same component, read below another provider': {
    app: () => {
      provide(Lang, () => 'mine')
      const label = own()
      return h(Provider, { v: 'inner' }, h(Label, { label }))
    },
    text: 'mine',
  },
  'created between two provide() calls: both belong to the component': {
    app: () => {
      provide(Lang, () => 'mine')
      const label = computed(() => `${useContext(Lang)()}/${useContext(Other)()}`)
      provide(Other, () => 'second')

      return h('p', null, () => label())
    },
    text: 'mine/second',
  },
  'read in the setup that provides after creating it': {
    app: () => {
      provide(Lang, () => 'mine')
      const label = computed(() => `${useContext(Lang)()}/${useContext(Other)()}`)
      provide(Other, () => 'second')
      const now = label()

      return h('p', null, now)
    },
    text: 'mine/second',
  },
  'created in an accessor, read below a nearer provider': {
    app: () =>
      h(Provider, { v: 'outer' }, () => {
        const label = own()
        return h(Provider, { v: 'inner' }, h(Label, { label }))
      }),
    text: 'outer',
  },
  'a computed of a computed, each from its own place': {
    app: () => {
      const outer = own()
      const Mid = (): VNodeChild => {
        const both = computed(() => `${outer()}/${useContext(Lang)()}`)
        return h(Provider, { v: 'deepest' }, h(Label, { label: both }))
      }

      return h(Provider, { v: 'inner' }, h(Mid, null))
    },
    text: 'default/inner',
  },
  'a sibling after a provider that had a computed of its own': {
    app: () => {
      const Reader = (): VNodeChild => h('i', null, own())
      return h('div', null, h(Provider, { v: 'a' }, h(Reader, null)), h(Provider, { v: 'b' }, h(Reader, null)), h(Reader, null))
    },
    text: 'abdefault',
  },
}

async function drain(stream: ReadableStream<Uint8Array<ArrayBuffer>>): Promise<string> {
  const reader = stream.pipeThrough(new TextDecoderStream()).getReader()
  let out = ''
  for (;;) {
    const { done, value } = await reader.read()
    if (done) return out
    out += value
  }
}

describe('a computed that reads context: server, then hydration', () => {
  for (const [name, { app, text }] of Object.entries(shapes)) {
    it(name, async () => {
      const html = await renderToString(h(app, null))
      expect(await drain(renderToStream(h(app, null)))).toBe(html)

      const root = document.createElement('div')
      root.innerHTML = html
      expect(root.textContent, 'the server').toBe(text)
      const mismatches: unknown[] = []
      const off = onHydrationMismatch((m) => mismatches.push(m))
      const cleanup = hydrateRoot(root, h(app, null))
      expect(root.textContent, 'the browser').toBe(text)
      expect(mismatches).toEqual([])
      off()
      cleanup()
    })
  }

  it('created after an await, where neither side has an owner: it resolves where it is read', async () => {
    const App = (): VNodeChild => {
      const Mid = (async () => {
        await Promise.resolve()
        const label = own()
        return h(Provider, { v: 'inner' }, h(Label, { label }))
      }) as unknown as ComponentFn

      return h(Provider, { v: 'outer' }, h(Mid, null))
    }
    const html = await renderToString(h(App, null))
    expect(await drain(renderToStream(h(App, null)))).toBe(html)
    const root = document.createElement('div')
    root.innerHTML = html
    expect(root.textContent, 'the server').toBe('inner')
    const mismatches: unknown[] = []
    const off = onHydrationMismatch((m) => mismatches.push(m))
    const cleanup = hydrateRoot(root, h(App, null))
    await new Promise((r) => setTimeout(r, 5))
    expect(root.textContent, 'the browser').toBe('inner')
    expect(mismatches).toEqual([])
    off()
    cleanup()
  })

  it('created at module level, read below two providers: one value per page, the first reader decides', async () => {
    const label = own()
    const App = (): VNodeChild =>
      h('div', null, h(Provider, { v: 'a' }, h(Label, { label })), h(Provider, { v: 'b' }, h(Label, { label })))
    const html = await renderToString(h(App, null))
    const root = document.createElement('div')
    root.innerHTML = html
    expect(root.textContent, 'the server').toBe('aa')
    const cleanup = hydrateRoot(root, h(App, null))
    expect(root.textContent, 'the browser').toBe('aa')
    cleanup()
  })

  it('read inside a late Suspense boundary', async () => {
    const App = (): VNodeChild => {
      const label = own()
      const Late = (async () => {
        await new Promise((r) => setTimeout(r, 1))
        return h('p', null, () => label())
      }) as unknown as ComponentFn

      return h(Provider, { v: 'inner' }, h(Suspense, { fallback: h('i', null, 'wait') }, h(Late, null)))
    }

    const out = await drain(renderToStream(h(App, null)))
    expect(out).toContain('default')
    expect(out).not.toContain('inner')
  })
})
