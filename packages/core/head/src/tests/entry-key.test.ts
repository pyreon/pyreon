/**
 * #5046 — an explicit `key` on head entries that are otherwise keyed by their
 * position (`script-0`, `style-0`, `noscript-0`, a `meta` without
 * name/property, a `link` without rel/href).
 *
 * Without a key, two components' first inline scripts share `script-0` and
 * the later one in the tree replaces the earlier. With different keys both
 * are kept. The key is the dedupe identity only: it is never written out as an
 * attribute, on the server (string and stream) or on the client.
 */
import type { ComponentFn, VNode } from '@pyreon/core'
import { h, pushContext } from '@pyreon/core'
import { signal } from '@pyreon/reactivity'
import { mount } from '@pyreon/runtime-dom'
import { renderToString } from '@pyreon/runtime-server'
import type { UseHeadInput } from '../context'
import { createHeadContext, HeadContext, HeadProvider, useHead } from '../index'
import { createStreamHead, renderWithHead } from '../ssr'

/** One entry per tag kind that falls back to a position key. */
function entries(key: string | undefined, label: string): UseHeadInput {
  const k = key === undefined ? {} : { key }
  return {
    script: [{ ...k, children: `window.${label} = 1` }],
    style: [{ ...k, children: `.${label} { color: red }` }],
    noscript: [{ ...k, children: `noscript-${label}` }],
    meta: [{ ...k, 'http-equiv': 'x-ua', content: label }],
    link: [{ ...k, as: 'font', type: `font/${label}` }],
  }
}

/** Two components, each registering one entry of every kind. */
function twoComponents(keyed: boolean): VNode {
  function Consent(): VNode {
    useHead(entries(keyed ? 'consent' : undefined, 'consent'))
    return h('span', null, 'consent')
  }
  function Analytics(): VNode {
    useHead(entries(keyed ? 'analytics' : undefined, 'analytics'))
    return h('span', null, 'analytics')
  }

  return h('div', null, h(Consent, null), h(Analytics, null))
}

const PER_KIND = ['window.%s = 1', '.%s { color: red }', 'noscript-%s', 'content="%s"', 'type="font/%s"']

function expectBoth(head: string): void {
  for (const shape of PER_KIND) {
    expect(head).toContain(shape.replace('%s', 'consent'))
    expect(head).toContain(shape.replace('%s', 'analytics'))
  }
}

function expectLaterOnly(head: string): void {
  for (const shape of PER_KIND) {
    expect(head).not.toContain(shape.replace('%s', 'consent'))
    expect(head).toContain(shape.replace('%s', 'analytics'))
  }
}

/** No tag carries the author's key as an HTML attribute. */
function expectNoKeyAttribute(head: string): void {
  expect(head).not.toMatch(/\skey=/)
}

describe('useHead entry key — string SSR (renderWithHead)', () => {
  it('without a key, the later component replaces the earlier one per position', async () => {
    const { head } = await renderWithHead(twoComponents(false))
    expectLaterOnly(head)
  })

  it('with different keys, both components keep their tags and no key attribute is written', async () => {
    const { head } = await renderWithHead(twoComponents(true))
    expectBoth(head)
    expectNoKeyAttribute(head)
    expect(head).toContain('data-pyreon-head="key:script:consent"')
  })

  it('the same key in two components still dedupes: the later one wins', async () => {
    function A(): VNode {
      useHead({ script: [{ key: 'consent', children: 'first()' }] })
      return h('i', null)
    }
    function B(): VNode {
      useHead({ script: [{ key: 'consent', children: 'second()' }] })
      return h('i', null)
    }
    const { head } = await renderWithHead(h('div', null, h(A, null), h(B, null)))
    expect(head).not.toContain('first()')
    expect(head).toContain('second()')
  })

  it('a key is namespaced by tag kind and never equals a derived key', async () => {
    function Page(): VNode {
      useHead({
        // `script-0` is the position key of an unkeyed inline script.
        script: [{ key: 'script-0', children: 'keyed()' }, { children: 'unkeyed()' }],
        style: [{ key: 'shared', children: '.s{}' }],
        noscript: [{ key: 'shared', children: '<p>n</p>' }],
        // A keyed meta does not count toward the name's `#1` position.
        meta: [
          { key: 'x', name: 'description', content: 'keyed' },
          { name: 'description', content: 'natural' },
        ],
      })

      return h('i', null)
    }
    const { head } = await renderWithHead(h(Page, null))
    expect(head).toContain('keyed()')
    expect(head).toContain('unkeyed()')
    expect(head).toContain('.s{}')
    expect(head).toContain('<p>n</p>')
    expect(head).toContain('content="keyed"')
    expect(head).toContain('data-pyreon-head="meta:description"')
    expectNoKeyAttribute(head)
  })

  it('an empty key is no key', async () => {
    function A(): VNode {
      useHead({ script: [{ key: '', children: 'first()' }] })
      return h('i', null)
    }
    function B(): VNode {
      useHead({ script: [{ key: '', children: 'second()' }] })
      return h('i', null)
    }
    const { head } = await renderWithHead(h('div', null, h(A, null), h(B, null)))
    expect(head).toContain('data-pyreon-head="script-0"')
    expect(head).not.toContain('first()')
    expectNoKeyAttribute(head)
  })
})

describe('derived keys are namespaced by tag kind (review of #5131)', () => {
  // `title` was the key of the <title> tag AND of a meta named `title`, so the
  // meta replaced the title; a meta named `base` replaced <base>, and a script
  // whose src is `base` did too.
  const page = (): VNode => {
    function Page(): VNode {
      useHead({
        title: 'T',
        base: { href: '/' },
        meta: [
          { name: 'title', content: 'meta-title' },
          { name: 'base', content: 'meta-base' },
        ],
        script: [{ src: 'base', type: 'text/plain' }],
      })

      return h('i', null)
    }

    return h(Page, null)
  }

  it('string SSR keeps the title, the base, both metas and the script', async () => {
    const { head } = await renderWithHead(page())
    expect(head).toContain('<title>T</title>')
    expect(head).toContain('<base ')
    expect(head).toContain('content="meta-title"')
    expect(head).toContain('content="meta-base"')
    expect(head).toContain('src="base"')
  })

  it('stream SSR keeps them too', async () => {
    const sh = createStreamHead()
    function Injector(): VNode {
      pushContext(new Map([[HeadContext.id, sh.context]]))
      return page()
    }
    await renderToString(h(Injector as ComponentFn, null))
    const shell = sh.shell()
    expect(shell).toContain('<title>T</title>')
    expect(shell).toContain('content="meta-title"')
    expect(shell).toContain('<base ')
  })

  it('the client keeps them too', () => {
    const container = document.createElement('div')
    const unmount = mount(h(HeadProvider, { context: createHeadContext() }, page()), container)
    expect(document.title).toBe('T')
    expect(document.head.querySelector('meta[name="title"]')).not.toBeNull()
    expect(document.head.querySelector('meta[name="base"]')).not.toBeNull()
    expect(document.head.querySelector('base')).not.toBeNull()
    expect(document.head.querySelector('script[src="base"]')).not.toBeNull()
    unmount()
    document.head.innerHTML = ''
  })
})

describe('a head an older version served (bare meta marker)', () => {
  it('is replaced on the first client sync, with no duplicate left', () => {
    document.head.innerHTML = '<meta name="description" content="old" data-pyreon-head="description">'
    function Page(): VNode {
      useHead({ meta: [{ name: 'description', content: 'new' }] })
      return h('i', null)
    }
    const container = document.createElement('div')
    const unmount = mount(h(HeadProvider, { context: createHeadContext() }, h(Page, null)), container)
    const metas = document.head.querySelectorAll('meta[name="description"]')
    expect(metas.length).toBe(1)
    expect(metas[0]?.getAttribute('content')).toBe('new')
    expect(metas[0]?.getAttribute('data-pyreon-head')).toBe('meta:description')
    unmount()
    document.head.innerHTML = ''
  })
})

describe('unmounting one of two same-key entries', () => {
  afterEach(() => {
    document.head.innerHTML = ''
  })

  it('brings back the remaining entry on the client', () => {
    const show = signal(true)
    function First(): VNode {
      useHead({ script: [{ key: 'consent', children: 'first()' }] })
      return h('i', null)
    }
    function Second(): VNode {
      useHead({ script: [{ key: 'consent', children: 'second()' }] })
      return h('i', null)
    }
    const container = document.createElement('div')
    const unmount = mount(
      h(HeadProvider, { context: createHeadContext() }, h('div', null, h(First, null), () => (show() ? h(Second, null) : null))),
      container,
    )
    expect(document.head.querySelectorAll('script').length).toBe(1)
    expect(document.head.querySelector('script')?.textContent).toBe('second()')
    show.set(false)
    expect(document.head.querySelectorAll('script').length).toBe(1)
    expect(document.head.querySelector('script')?.textContent).toBe('first()')
    unmount()
  })
})

describe('useHead entry key — stream SSR (createStreamHead)', () => {
  async function streamed(keyed: boolean): Promise<{ shell: string; update: string }> {
    const sh = createStreamHead()
    function Injector(): VNode {
      pushContext(new Map([[HeadContext.id, sh.context]]))
      return twoComponents(keyed)
    }
    await renderToString(h(Injector as ComponentFn, null))

    return { shell: sh.shell(), update: sh.update() }
  }

  it('without a key, the shell carries only the later component per position', async () => {
    const { shell } = await streamed(false)
    expectLaterOnly(shell)
  })

  it('with different keys, the shell carries both and no key attribute', async () => {
    const { shell, update } = await streamed(true)
    expectBoth(shell)
    expectNoKeyAttribute(shell)
    expect(update).toBe('')
  })

  it('a late keyed script is ADDED by the update; the shell script is neither replaced nor re-run', async () => {
    const sh = createStreamHead()
    const render = async (component: ComponentFn): Promise<void> => {
      function Injector(): VNode {
        pushContext(new Map([[HeadContext.id, sh.context]]))
        return h(component, null)
      }
      await renderToString(h(Injector as ComponentFn, null))
    }
    await render(() => {
      useHead({ script: [{ key: 'consent', children: 'consent()' }] })
      return h('i', null)
    })
    expect(sh.shell()).toContain('consent()')
    // A Suspense boundary that resolves after the shell.
    await render(() => {
      useHead({ script: [{ key: 'analytics', children: 'analytics()' }] })
      return h('i', null)
    })
    const update = sh.update()
    expect(update).toContain('analytics()')
    // The delta does not touch the shell's script (no removal, no re-run).
    expect(update).not.toContain('consent')
    const scripts = sh.context.resolve().filter((t) => t.tag === 'script')
    expect(scripts.map((t) => t.children)).toEqual(['consent()', 'analytics()'])
  })
})

describe('useHead entry key — client (HeadProvider)', () => {
  afterEach(() => {
    document.head.innerHTML = ''
  })

  function mountTwo(keyed: boolean): () => void {
    const container = document.createElement('div')
    document.body.appendChild(container)
    const ctx = createHeadContext()
    const unmount = mount(h(HeadProvider, { context: ctx }, twoComponents(keyed)), container)

    return () => {
      unmount()
      container.remove()
    }
  }

  it('without a key, the later component replaces the earlier one per position', () => {
    const dispose = mountTwo(false)
    expectLaterOnly(document.head.innerHTML)
    dispose()
  })

  it('with different keys, both are in document.head and no element has a key attribute', () => {
    const dispose = mountTwo(true)
    expectBoth(document.head.innerHTML)
    expect(document.head.querySelector('[key]')).toBeNull()
    expect(document.head.querySelectorAll('script').length).toBe(2)
    dispose()
  })
})

describe('client sync: a tag with no props or no children', () => {
  afterEach(() => {
    document.head.innerHTML = ''
  })

  it('a noscript entry reaches document.head, and the tags after it still sync', () => {
    function Page(): VNode {
      useHead({
        noscript: [{ children: 'enable js' }],
        link: [{ rel: 'preload', href: '/after.js', as: 'script' }],
      })

      return h('i', null)
    }
    const container = document.createElement('div')
    const unmount = mount(h(HeadProvider, { context: createHeadContext() }, h(Page, null)), container)
    expect(document.head.querySelector('noscript')?.textContent).toBe('enable js')
    expect(document.head.querySelector('link[href="/after.js"]')).not.toBeNull()
    unmount()
  })

  it('re-syncing a meta, a link and an external script writes no "undefined" text', () => {
    const n = signal(0)
    function Page(): VNode {
      useHead(() => ({
        title: `t${n()}`,
        meta: [{ name: 'description', content: 'd' }],
        link: [{ rel: 'icon', href: '/i.png' }],
        // A non-JavaScript type: the DOM does not fetch it.
        script: [{ src: '/a.js', type: 'text/plain' }],
        noscript: [{ children: 'ns' }],
      }))

      return h('i', null)
    }
    const container = document.createElement('div')
    const unmount = mount(h(HeadProvider, { context: createHeadContext() }, h(Page, null)), container)
    n.set(1)
    for (const sel of ['meta[name="description"]', 'link[rel="icon"]', 'script[src="/a.js"]']) {
      expect(document.head.querySelector(sel)?.textContent, sel).toBe('')
    }
    expect(document.head.querySelector('noscript')?.textContent).toBe('ns')
    unmount()
  })
})
