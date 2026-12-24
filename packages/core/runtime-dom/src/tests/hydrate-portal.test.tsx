/**
 * `<Portal>` through the real server renderer and the real compiler (#5434).
 *
 * The server writes nothing where a Portal stands and does not run its content;
 * hydration mounts the content into the target and takes no server node for it.
 * Each shape runs compiled and as plain `h()`, as a string and as a stream, and
 * the nodes around the Portal must be the ones the server sent.
 */
import { transformJSX } from '@pyreon/compiler'
import * as core from '@pyreon/core'
import { _resetIdCounter } from '@pyreon/core/internal'
import * as reactivity from '@pyreon/reactivity'
import * as server from '@pyreon/runtime-server'
import { transformSync } from 'esbuild'
import { afterEach, describe, expect, it, vi } from 'vitest'
import * as dom from '../index'
import { contentEnd } from '../portal-targets'

const MODULES: Record<string, Record<string, unknown>> = {
  '@pyreon/core': core as Record<string, unknown>,
  '@pyreon/reactivity': reactivity as Record<string, unknown>,
  '@pyreon/runtime-server': server as Record<string, unknown>,
  '@pyreon/runtime-dom': dom as Record<string, unknown>,
}

type Mode = 'h' | 'ssr' | 'client' | 'client-holes'
type AppProps = { target: Element | null; open: () => boolean; rows: () => number[]; ran: () => void }

/** Evaluate `src` (which defines `App`): plain `h()`, or compiled for one side. */
function build(src: string, mode: Mode): core.ComponentFn<AppProps> {
  const code =
    mode === 'h' ? src : transformJSX(src, 'app.tsx', {
          // What `@pyreon/vite-plugin` passes; `client-holes` is its default for the browser.
          ...(mode === 'ssr' ? { ssr: true, ssrTemplate: true } : {}),
          ...(mode === 'client-holes' ? { templatizeComponentChildren: true } : {}),
        } as never).code
  const scope = new Map<string, unknown>()
  const { h, Fragment, For, Show, Suspense, ErrorBoundary, Portal } = core
  for (const [name, value] of Object.entries({ h, Fragment, For, Show, Suspense, ErrorBoundary, Portal })) scope.set(name, value)
  for (const m of code.matchAll(/^import\s*\{([^}]*)\}\s*from\s*['"]([^'"]+)['"]/gm)) {
    const mod = MODULES[m[2] as string]
    if (!mod) throw new Error(`unexpected import ${m[2]}`)
    for (const spec of (m[1] as string).split(',')) {
      const [imported, local] = spec.trim().split(/\s+as\s+/)
      if (imported) scope.set((local ?? imported).trim(), mod[imported.trim()])
    }
  }
  const body = transformSync(code.replace(/^import[^\n]*\n/gm, ''), {
    loader: 'jsx',
    jsx: 'transform',
    jsxFactory: 'h',
    jsxFragment: 'Fragment',
  }).code

  return new Function(...scope.keys(), `${body}\nreturn App`)(...scope.values()) as core.ComponentFn<AppProps>
}

async function streamed(node: core.VNode): Promise<string> {
  const reader = server.renderToStream(node).pipeThrough(new TextDecoderStream()).getReader()
  let out = ''
  for (;;) {
    const { done, value } = await reader.read()
    if (done) return out
    out += value
  }
}

const CONTENT = `function Content(props) { props.ran(); return <p class="content">in portal</p> }`
const PORTAL = `<Portal target={props.target}><Content ran={props.ran} /></Portal>`

/** Each shape: `App`, how many portals it mounts, and whether `open` shows and hides them. */
const SHAPES: Record<string, { src: string; portals: number; toggles?: true }> = {
  alone: { src: `function App(props) { return ${PORTAL} }`, portals: 1 },
  'only child': { src: `function App(props) { return <main>${PORTAL}</main> }`, portals: 1 },
  'between elements': { src: `function App(props) { return <main><i>a</i>${PORTAL}<b>c</b></main> }`, portals: 1 },
  'between texts': { src: `function App(props) { return <main>before${PORTAL}after</main> }`, portals: 1 },
  'between reactive texts': {
    src: `function App(props) { return <main>{() => String(props.open())}${PORTAL}{() => String(props.open())}<b>c</b></main> }`,
    portals: 1,
  },
  'in a fragment': { src: `function App(props) { return <><i>a</i>${PORTAL}<b>c</b></> }`, portals: 1 },
  condition: {
    src: `function App(props) { return <main><i>a</i>{props.open() ? ${PORTAL} : null}<b>c</b></main> }`,
    portals: 1,
  },
  accessor: {
    src: `function App(props) { return <main><i>a</i>{() => (props.open() ? ${PORTAL} : null)}<b>c</b></main> }`,
    portals: 1, toggles: true,
  },
  'accessor with a sibling': {
    src: `function App(props) { return <main>{() => (props.open() ? <><i>a</i>${PORTAL}<u>d</u></> : null)}<b>c</b></main> }`,
    portals: 1, toggles: true,
  },
  'accessor root': { src: `function App(props) { return () => (props.open() ? ${PORTAL} : null) }`, portals: 1, toggles: true },
  '<Show>': {
    src: `function App(props) { return <main><i>a</i><Show when={() => props.open()}>${PORTAL}</Show><b>c</b></main> }`,
    portals: 1, toggles: true,
  },
  '<Suspense>': {
    src: `function App(props) { return <main><Suspense fallback={<u>wait</u>}><i>a</i>${PORTAL}</Suspense><b>c</b></main> }`,
    portals: 1,
  },
  'sole <Suspense> child': {
    src: `function App(props) { return <main><Suspense fallback={<u>wait</u>}>${PORTAL}</Suspense><b>c</b></main> }`,
    portals: 1,
  },
  '<ErrorBoundary>': {
    src: `function App(props) { return <main><ErrorBoundary fallback={() => <u>failed</u>}><i>a</i>${PORTAL}</ErrorBoundary><b>c</b></main> }`,
    portals: 1,
  },
  'in <For> rows': {
    src: `function App(props) { return <ul><For each={props.rows} by={(r) => r}>{(r) => <li><i>{String(r)}</i>${PORTAL}</li>}</For><li>tail</li></ul> }`,
    portals: 2,
  },
  'fragment <For> rows': {
    src: `function App(props) { return <ul><For each={props.rows} by={(r) => r}>{(r) => <><li>{String(r)}</li>${PORTAL}</>}</For><li>tail</li></ul> }`,
    portals: 2,
  },
  '<For> rows that are only a Portal': {
    src: `function App(props) { return <ul><For each={props.rows} by={(r) => r}>{() => ${PORTAL}}</For><li>tail</li></ul> }`,
    portals: 2,
  },
  'nested in a Portal': {
    src: `function App(props) { return <main><i>a</i><Portal target={props.target}><section>${PORTAL}</section></Portal><b>c</b></main> }`,
    portals: 1,
  },
}

afterEach(() => {
  document.body.replaceChildren()
  vi.restoreAllMocks()
})

/** The page a browser holds once a stream's `<Suspense>` swap scripts ran. */
function applySwaps(host: Element): void {
  for (const script of [...host.querySelectorAll('script')]) {
    const ids = /^__NS\("([^"]+)","([^"]+)"\)/.exec(script.textContent)
    if (ids) {
      const content = host.querySelector<HTMLTemplateElement>(`#${ids[2]}`)
      host.querySelector(`#${ids[1]}`)?.replaceWith(content?.content.cloneNode(true) ?? '')
      content?.remove()
    }
    script.remove()
  }
}

describe.each([
  ['plain h(), string', 'h', server.renderToString],
  ['plain h(), stream', 'h', streamed],
  ['compiled, string', 'client', server.renderToString],
  ['compiled, stream', 'client', streamed],
  ['compiled with component holes, string', 'client-holes', server.renderToString],
] as const)('<Portal> on the server and in hydration: %s', (_label, client, render) => {
  it.each(Object.entries(SHAPES))('%s', async (_name, { src, portals, toggles }) => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const source = `${CONTENT}\n${src}`
    const serverRan = vi.fn()
    const html = await render(
      core.h(build(source, client === 'h' ? 'h' : 'ssr'), {
        target: null,
        open: () => true,
        rows: () => [1, 2],
        ran: serverRan,
      }),
    )
    expect(html).not.toContain('in portal')
    expect(serverRan).not.toHaveBeenCalled()

    const host = document.createElement('div')
    const target = document.createElement('div')
    document.body.append(host, target)
    host.innerHTML = html
    applySwaps(host)
    const sent = [...host.querySelectorAll('*')]
    const visible = host.textContent

    const mismatches: string[] = []
    const off = dom.onHydrationMismatch((ctx) => mismatches.push(`${ctx.type}@${ctx.path}`))
    const open = reactivity.signal(true)
    const ran = vi.fn()
    const dispose = dom.hydrateRoot(
      host,
      core.h(build(source, client), { target, open: () => open(), rows: () => [1, 2], ran }),
    )
    off()

    expect(mismatches).toEqual([])
    expect(warn.mock.calls).toEqual([])
    expect([...host.querySelectorAll('*')]).toEqual(sent)
    expect(host.textContent).toBe(visible)
    expect(ran).toHaveBeenCalledTimes(portals)
    expect(target.querySelectorAll('.content')).toHaveLength(portals)

    if (toggles) {
      open.set(false)
      expect(target.childNodes).toHaveLength(0)
      open.set(true)
      expect(target.querySelectorAll('.content')).toHaveLength(portals)
      expect(host.textContent).toBe(visible)
    }

    dispose()
    expect(target.childNodes).toHaveLength(0)
  })
})

/** What the target `#modals`, an element of the page that hydrates, holds itself. */
const MODALS = `<Portal target={() => document.getElementById('modals')}><Content ran={props.ran} /></Portal>`

const TARGETS: Record<string, string> = {
  nothing: `<div id="modals"></div>`,
  text: `<div id="modals">own</div>`,
  'reactive text': `<div id="modals">{() => props.label()}</div>`,
  'reactive text that is empty': `<div id="modals">{() => props.none()}</div>`,
  'signal text': `<div id="modals">{props.label()}</div>`,
  'text and reactive text': `<div id="modals">a {props.label()} b</div>`,
  'trailing reactive text': `<div id="modals"><i>a</i>{props.label()}</div>`,
  'an unknown value that is text': `<div id="modals">{props.text}</div>`,
  'an unknown value that is empty': `<div id="modals">{props.nothing}</div>`,
  'an unknown value that is an element': `<div id="modals">{props.node()}</div>`,
  elements: `<div id="modals"><i>a</i><b>c</b></div>`,
  'a component': `<div id="modals"><Own /></div>`,
  'elements and a component': `<div id="modals"><i>a</i><Own /></div>`,
  'a <Show>': `<div id="modals"><Show when={() => props.label()}><i>shown</i></Show></div>`,
  'an empty <Show>': `<div id="modals"><Show when={() => props.none()}><i>shown</i></Show></div>`,
  'a condition': `<div id="modals">{() => (props.label() ? <i>shown</i> : null)}</div>`,
  'a <For>': `<div id="modals"><For each={props.rows} by={(r) => r}>{(r) => <i>{String(r)}</i>}</For></div>`,
  'a list': `<div id="modals">{props.rows().map((r) => <i>{String(r)}</i>)}</div>`,
  'a ref': `<div id="modals" ref={props.see}>{props.node()}</div>`,
  'an attribute that changes': `<div id="modals" class={() => props.label()}><i>a</i></div>`,
}

const PLACES: Record<string, (portal: string, target: string) => string> = {
  'after the Portal': (portal, target) => `<><main>${portal}</main>${target}</>`,
  'later in the same element': (portal, target) => `<main><section>${portal}</section>${target}<b>end</b></main>`,
  'in its own component': (portal) => `<><main>${portal}</main><Target {...props} /></>`,
  'before the Portal': (portal, target) => `<>${target}<main>${portal}</main></>`,
}

const text = (el: Element) => [...el.childNodes].filter((n) => n.nodeType !== 8).map((n) => n.textContent).join('')

describe.each([
  ['plain h()', 'h'],
  ['compiled', 'client'],
  ['compiled with component holes', 'client-holes'],
] as const)('<Portal> into the page that hydrates: %s', (_label, client) => {
  const cases = Object.keys(PLACES).flatMap((place) => Object.keys(TARGETS).map((holds) => [place, holds] as const))

  it.each(cases)('target %s, holding %s', async (place, holds) => {
    const target = TARGETS[holds] as string
    const source = `${CONTENT}
      function Own() { return <u>own</u> }
      function Target(props) { return ${target} }
      function App(props) { return ${(PLACES[place] as (p: string, t: string) => string)(`{() => (props.open() ? ${MODALS} : null)}`, target)} }`
    const label = reactivity.signal('label')
    const seen: number[] = []
    const props = (open: () => boolean) =>
      ({
        open,
        rows: () => [1, 2],
        ran: () => {},
        label: () => label(),
        none: () => '',
        text: 'own',
        nothing: undefined,
        node: () => core.h('em', null, 'em'),
        see: (el: Element | null) => void (el && seen.push(1)),
      }) as unknown as AppProps
    const html = await server.renderToString(core.h(build(source, client === 'h' ? 'h' : 'ssr'), props(() => true)))
    const host = document.createElement('div')
    document.body.append(host)
    host.innerHTML = html
    const sent = [...host.querySelectorAll('*')]
    const own = text(host.querySelector('#modals') as Element)
    const mismatches: string[] = []
    const off = dom.onHydrationMismatch((ctx) => mismatches.push(`${ctx.type}@${ctx.path}`))
    const open = reactivity.signal(true)
    const dispose = dom.hydrateRoot(host, core.h(build(source, client), props(() => open())))
    off()

    const modals = host.querySelector('#modals') as Element
    const ownText = () => text(modals).replace('in portal', '')
    expect(mismatches).toEqual([])
    expect(modals.querySelectorAll('.content')).toHaveLength(1)
    expect([...host.querySelectorAll('*:not(.content)')]).toEqual(sent)
    expect(ownText()).toBe(own)
    // The target's own content goes on updating beside the Portal's.
    label.set('changed')
    expect(modals.querySelectorAll('.content')).toHaveLength(1)
    if (client !== 'h' || !target.includes('{props.label()}')) expect(ownText()).toBe(own.replace('label', 'changed'))
    open.set(false)
    expect(modals.querySelectorAll('.content')).toHaveLength(0)
    open.set(true)
    expect(modals.querySelectorAll('.content')).toHaveLength(1)
    dispose()
    expect(document.querySelector('.content')).toBeNull()
  })
})

/**
 * Server and client disagree about the target's own content, so the walk
 * repairs it with the Portal's content already there. The reference is the same
 * hydration without the Portal: what the target holds itself must not differ.
 */
describe.each([
  ['plain h()', 'h'],
  ['compiled', 'client'],
  ['compiled with component holes', 'client-holes'],
] as const)('<Portal> into a target the walk repairs: %s', (_label, client) => {
  const VALUES: Record<string, () => unknown> = {
    nothing: () => null,
    text: () => 'x',
    'other text': () => 'yy',
    element: () => core.h('em', null, 'e'),
    elements: () => [core.h('i', null, 'i'), core.h('b', null, 'b')],
    'text and element': () => ['t', core.h('em', null, 'e')],
  }
  const HOLDERS: Record<string, string> = {
    'an unknown value': `<div id="modals">{props.v}</div>`,
    'an accessor': `<div id="modals">{() => props.get()}</div>`,
    'a call': `<div id="modals">{props.get()}</div>`,
    'a value after an element': `<div id="modals"><s>s</s>{props.v}</div>`,
    'an accessor before an element': `<div id="modals">{() => props.get()}<s>s</s></div>`,
    'a component': `<div id="modals"><Own get={props.get} /></div>`,
    'components after an element': `<div id="modals"><s>s</s><Own get={props.get} /><Own get={props.get} /></div>`,
    'a value beside a ref': `<div ref={props.see}><div id="modals">{props.v}</div></div>`,
    'a value a ref fills': `<div id="modals" ref={props.fill}>{props.v}</div>`,
    'list rows': `<div><For each={props.rows} by={(r) => r}>{(r) => <p id={r === 2 ? 'modals' : undefined}>{props.v}</p>}</For></div>`,
    'list rows with reactive text': `<div><For each={props.rows} by={(r) => r}>{(r) => <p id={r === 2 ? 'modals' : undefined}>{() => props.get()}</p>}</For></div>`,
    'a local value': `<div id="modals">{v}</div>`,
    'a local value after an element': `<div id="modals"><s>s</s>{v}</div>`,
    'a local value beside a ref': `<div ref={props.see}><div id="modals">{v}</div></div>`,
    'a local value in a spread element': `<div id="modals" {...props.rest}>{v}</div>`,
    'a local value a ref fills': `<div id="modals" ref={props.fill}>{v}</div>`,
    'a signal': `<div id="modals">{props.sig}</div>`,
    'a local value in list rows': `<div><For each={props.rows} by={(r) => r}>{(r) => <p><b>{r}</b><u id={r === 2 ? 'modals' : undefined}>{v}</u></p>}</For></div>`,
    'a condition': `<div id="modals">{props.get() === null ? <em>none</em> : <b>some</b>}</div>`,
    'a condition of components': `<div id="modals">{props.get() === null ? <Own get={props.get} /> : <Plain get={() => 'some'} />}</div>`,
    'a condition or nothing': `<div id="modals">{props.get() !== null && <b>some</b>}</div>`,
    'an accessor with a condition': `<div id="modals">{() => (props.get() === null ? null : <Own get={props.get} />)}</div>`,
    'a condition after an element': `<div id="modals"><s>s</s>{props.get() === null ? <em>none</em> : <b>some</b>}</div>`,
    'a <Show>': `<div id="modals"><Show when={() => props.get() !== null}><b>some</b></Show></div>`,
    'a plain component': `<div id="modals"><Plain get={props.get} /></div>`,
    'plain components after an element': `<div id="modals"><s>s</s><Plain get={props.get} /><Plain get={props.get} /></div>`,
    'an element that spreads': `<div id="modals" {...props.rest}>{props.v}</div>`,
  }
  const names = Object.keys(VALUES)
  const PORTAL_HTML = '<p class="content">in portal</p>'
  const pairs = names.flatMap((a) => names.map((b) => [a, b] as const))

  // One template with the Portal and the target, and a target in a template of its own that adopts after the Portal mounted.
  const LAYOUTS: Record<string, (portal: string, holder: string) => string> = {
    'one element': (portal, holder) => `<section><main>${portal}</main>${holder}</section>`,
    'a fragment': (portal, holder) => `<><main>${portal}</main><section>${holder}</section></>`,
    'a fragment, bare': (portal, holder) => `<><main>${portal}</main>${holder}</>`,
  }

  it.each(Object.keys(HOLDERS).flatMap((holder) => Object.keys(LAYOUTS).map((layout) => [holder, layout] as const)))('%s, in %s', async (holder, layout) => {
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    const source = `${CONTENT}
      function Own(props) { return <>{() => props.get()}</> }
      function Plain(props) { return props.get() }
      function App(props) { let v = props.get(); return ${(LAYOUTS[layout] as (p: string, h: string) => string)(`{() => (props.open ? ${MODALS} : null)}`, HOLDERS[holder] as string)} }`
    const ServerApp = build(source, client === 'h' ? 'h' : 'ssr')
    const ClientApp = build(source, client)
    const props = (value: () => unknown, open: boolean) =>
      ({
        open,
        v: value(),
        sig: reactivity.signal(value()),
        get: value,
        rows: () => [1, 2, 3],
        rest: { title: 't' },
        ran: () => {},
        see: () => {},
        fill: (el: Element | null) => {
          if (el !== null && (el.textContent === '' || el.textContent === 'in portal')) el.prepend('filled')
        },
      }) as unknown as AppProps
    for (const [onServer, inBrowser] of pairs) {
      const html = await server.renderToString(core.h(ServerApp, props(VALUES[onServer] as () => unknown, true)))
      const hydrated = (open: boolean) => {
        const host = document.createElement('div')
        document.body.append(host)
        host.innerHTML = html
        const sent = host.querySelector('#modals')
        const at = reactivity.signal(inBrowser)
        const dispose = dom.hydrateRoot(host, core.h(ClientApp, props(() => (VALUES[at()] as () => unknown)(), open)))
        const modals = host.querySelector('#modals') as Element
        const kept = modals === sent
        const live = modals.querySelectorAll('.content').length
        const last = [...modals.childNodes].filter((n) => n.nodeType !== 8 && n.textContent !== '').at(-1)
        const after = live === 0 || last === modals.querySelector('.content')
        const page = () => host.innerHTML.replace(/<!--[\s\S]*?-->/g, '')
        // With the Portal still open: each later value of the target's own content goes before the Portal's.
        const own = [page()]
        for (const next of [...names, inBrowser]) {
          at.set(next)
          own.push(page())
        }
        if (live !== 0) {
          for (const [i, state] of own.entries()) {
            expect(state, `state ${i}`).toContain(`${PORTAL_HTML}</`)
            own[i] = state.replace(PORTAL_HTML, '')
          }
        }
        dispose()
        host.remove()

        return { own, kept, live, after }
      }
      const reference = hydrated(false)
      const actual = hydrated(true)
      expect({ onServer, inBrowser, ...actual }).toEqual({
        onServer,
        inBrowser,
        own: reference.own,
        kept: reference.kept,
        // A target element the walk replaces takes the Portal's content with it.
        live: reference.kept ? 1 : 0,
        after: true,
      })
    }
  })
})

describe.each([
  ['compiled', 'client'],
  ['compiled with component holes', 'client-holes'],
] as const)('<Portal> with only text in a compiled target: %s', (_label, mode) => {
  /** Hydrate a page whose Portal puts `P` into `#modals` before the walk reaches that element. */
  const hydrated = async (onServer: string, inBrowser: string, props: (side: 'server' | 'browser') => object, setup = '') => {
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    const app = (holder: string) =>
      `import { signal } from '@pyreon/reactivity'\nfunction App(props) { let v = props.v; ${setup} return <><main>{() => (props.open ? <Portal target={() => document.getElementById('modals')}>{props.child ?? 'P'}</Portal> : null)}</main><section>${holder}</section></> }`
    const all = (side: 'server' | 'browser') => ({ open: true, ...props(side) }) as unknown as AppProps
    const host = document.createElement('div')
    document.body.append(host)
    host.innerHTML = await server.renderToString(core.h(build(app(onServer), 'ssr'), all('server')))
    const sent = host.querySelector('#modals')
    const sentNodes = [...(sent as Element).childNodes]
    const dispose = dom.hydrateRoot(host, core.h(build(app(inBrowser), mode), all('browser')))
    const modals = host.querySelector('#modals') as Element
    expect(modals).toBe(sent)

    return { modals, sentNodes, dispose }
  }

  it.each(['', 'x'])('a reactive text, %j on the server', async (value) => {
    const holder = `<div id="modals">{() => props.text()}</div>`
    const text = reactivity.signal(value)
    const { modals, dispose } = await hydrated(holder, holder, () => ({ text }))
    expect(modals.textContent).toBe(`${value}P`)
    text.set('changed')
    expect(modals.textContent).toBe('changedP')
    text.set('')
    expect(modals.textContent).toBe('P')
    dispose()
    expect(document.body.textContent).not.toContain('P')
  })

  it('an element the client leaves empty loses the server content only', async () => {
    const { modals, dispose } = await hydrated(`<div id="modals">{v}</div>`, `<div id="modals"></div>`, () => ({ v: core.h('b', null, 'stale') }))
    expect(modals.textContent).toBe('P')
    dispose()
  })

  it.each(['P', 'an element'])('a formatted signal, beside a Portal holding %s', async (content) => {
    // `price().toFixed(2)` writes its text through `_bindDirect`, which adopts no parked server content.
    const holder = `<div id="modals">{price().toFixed(2)}</div>`
    const mismatches: unknown[] = []
    const off = dom.onHydrationMismatch((ctx) => mismatches.push(ctx))
    let price = reactivity.signal(0)
    const see = (own: typeof price) => (price = own)
    const child = content === 'P' ? 'P' : core.h('p', null, 'P')
    const { modals, dispose } = await hydrated(holder, holder, () => ({ see, child }), 'const price = signal(1); props.see(price);')
    off()
    expect(mismatches).toEqual([])
    expect(modals.textContent).toBe('1.00P')
    price.set(2)
    expect(modals.textContent).toBe('2.00P')
    dispose()
  })

  it('a value in a custom element that adds content when an attribute is set', async () => {
    const tag = `x-adds-${mode}`
    customElements.define(
      tag,
      class extends HTMLElement {
        static observedAttributes = ['data-state']

        attributeChangedCallback(_name: string, before: string | null) {
          if (before === 'closed') this.prepend('added ')
        }
      },
    )
    const holder = `<${tag} id="modals" {...props.rest}>{v}</${tag}>`
    const { modals, dispose } = await hydrated(holder, holder, (side) => ({
      v: core.h('b', null, 'v'),
      rest: { 'data-state': side === 'server' ? 'closed' : 'open' },
    }))
    expect(modals.textContent).toBe('added vP')
    dispose()
  })

  it('a value in an element that spreads keeps its server nodes', async () => {
    const holder = `<div id="modals" {...props.rest}>{v}</div>`
    let filled: Element | null = null
    const { modals, sentNodes, dispose } = await hydrated(holder, holder, (side) => ({
      v: core.h('b', { ref: (el: Element | null) => side === 'browser' && el && (filled = el) }, 'v'),
      rest: { title: 't' },
    }))
    expect(modals.textContent).toBe('vP')
    expect(filled).toBe(modals.querySelector('b'))
    expect(sentNodes).toContain(filled)
    dispose()
  })
})

describe('<Portal> while its page hydrates', () => {
  const inModals = () => document.getElementById('modals')
  const content = () => core.h('p', { class: 'content' }, 'in portal')

  it('works when the whole body hydrates', async () => {
    const page = () => [core.h('main', null, core.h(core.Portal, null, content())), core.h('i', null)]
    document.body.innerHTML = await server.renderToString(core.h(core.Fragment, null, ...page()))
    const sent = document.querySelector('i')
    const dispose = dom.hydrateRoot(document.body, core.h(core.Fragment, null, ...page()))
    expect(document.body.querySelector(':scope > .content')).not.toBeNull()
    expect(document.querySelector('i')).toBe(sent)
    dispose()
    expect(document.querySelector('.content')).toBeNull()
  })

  it.each(['<i></i><u>extra</u>', '<i></i>', '<u>extra</u>', ''])('works when the body it is in needs repair: %s', (server) => {
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    document.body.innerHTML = `<main></main>${server}`
    const dispose = dom.hydrateRoot(
      document.body,
      core.h(core.Fragment, null, core.h('main', null, core.h(core.Portal, null, content())), core.h('i', null), core.h('b', null)),
    )
    const names = [...document.body.children].map((n) => n.localName)
    expect(names.filter((n) => n !== 'p')).toEqual(['main', 'i', 'b'])
    expect(names).toContain('p')
    dispose()
    expect(document.querySelector('.content')).toBeNull()
  })

  it('reports no mismatch when its target is the element it stands in', () => {
    document.body.innerHTML = '<main id="modals"></main>'
    const mismatches: unknown[] = []
    const off = dom.onHydrationMismatch((ctx) => mismatches.push(ctx))
    const dispose = dom.hydrateRoot(
      document.body,
      core.h('main', { id: 'modals' }, () => core.h(core.Portal, { target: inModals }, content())),
    )
    off()
    expect(mismatches).toEqual([])
    expect(inModals()?.textContent).toBe('in portal')
    dispose()
  })

  it('is mounted when its parent mounts, and may close itself then', () => {
    document.body.innerHTML = '<main><!--$--><!--/$--></main><div id="modals"></div>'
    const open = reactivity.signal(true)
    const unmounted = vi.fn()
    let atMount: string | null | undefined
    const Consent = () => {
      core.onMount(() => {
        atMount = inModals()?.textContent
        open.set(false)
      })
      core.onUnmount(unmounted)
      return content()
    }
    const dispose = dom.hydrateRoot(
      document.body,
      core.h(
        core.Fragment,
        null,
        core.h('main', null, () => (open() ? core.h(core.Portal, { target: inModals }, core.h(Consent, null)) : null)),
        core.h('div', { id: 'modals' }),
      ),
    )
    expect(atMount).toBe('in portal')
    expect(open()).toBe(false)
    expect(unmounted).toHaveBeenCalledTimes(1)
    expect(inModals()?.textContent).toBe('')
    dispose()
  })

  it('leaves server content beside it alone while its own content loads', async () => {
    document.body.innerHTML = '<main><!--$--><i>body</i><!--/$--></main><div id="modals"></div>'
    const body = document.querySelector('i')
    const Never = core.lazy(() => new Promise<{ default: core.ComponentFn }>(() => {}))
    const dispose = dom.hydrateRoot(
      document.body,
      core.h(
        core.Fragment,
        null,
        core.h(
          'main',
          null,
          core.h(core.Suspense, { fallback: 'wait' }, core.h('i', null, 'body'), core.h(core.Portal, { target: inModals }, core.h(Never, null))),
        ),
        core.h('div', { id: 'modals' }),
      ),
    )
    await new Promise((r) => setTimeout(r, 5))
    expect(document.querySelector('main i')).toBe(body)
    expect(document.querySelector('main')?.textContent).toBe('body')
    dispose()
  })

  it('reports a target function that throws to the boundary', () => {
    document.body.innerHTML = '<main><!--$--><!--/$--></main><b>c</b>'
    const dispose = dom.hydrateRoot(
      document.body,
      core.h(
        core.Fragment,
        null,
        core.h(
          'main',
          null,
          core.h(
            core.ErrorBoundary,
            { fallback: () => core.h('u', null, 'caught') },
            core.h(core.Portal, { target: () => (inModals() as Element).querySelector('p') }, content()),
          ),
        ),
        core.h('b', null, 'c'),
      ),
    )
    expect(document.body.textContent).toBe('caughtc')
    dispose()
  })

  /** A page part that arrives later and holds the target, whose own text the walk claims there. */
  const partHtml = '<b>part</b><div id="modals">text</div>'
  const part = () => core.h(core.Fragment, null, core.h('b', null, 'part'), core.h('div', { id: 'modals' }, () => 'text'))

  it.each([
    ['open from the start', true],
    ['opened while the chunk is pending', false],
  ])('keeps its content when the part with its target hydrates later: %s', async (_name, atStart) => {
    let land: (m: { default: core.ComponentFn }) => void = () => {}
    const Late = core.lazy(() => new Promise<{ default: core.ComponentFn }>((r) => (land = r)))
    document.body.innerHTML = `<main><!--$--><!--/$--></main><section><!--$-->${partHtml}<!--/$--></section>`
    const sent = inModals()
    const open = reactivity.signal(atStart)
    const dispose = dom.hydrateRoot(
      document.body,
      core.h(
        core.Fragment,
        null,
        core.h('main', null, () => (open() ? core.h(core.Portal, { target: inModals }, content()) : null)),
        core.h('section', null, core.h(Late, null)),
      ),
    )
    open.set(true)
    const mounted = document.querySelector('.content')
    expect(mounted).not.toBeNull()
    land({ default: part })
    await new Promise((r) => setTimeout(r, 5))
    expect(inModals()).toBe(sent)
    // The very node: it was never moved, so focus and an open <dialog> survive.
    expect(document.querySelector('#modals > .content')).toBe(mounted)
    expect(inModals()?.textContent).toBe('textin portal')
    dispose()
    expect(document.querySelector('.content')).toBeNull()
  })

  it('stays at the end of an element whose own part hydrates later', async () => {
    let land: (m: { default: core.ComponentFn }) => void = () => {}
    const Late = core.lazy(() => new Promise<{ default: core.ComponentFn }>((r) => (land = r)))
    document.body.innerHTML = '<main id="modals"><i>a</i><!--$--><b>server</b><!--/$--></main>'
    const open = reactivity.signal(false)
    const mount = document.createElement('div')
    const other = dom.mount(
      core.h('div', null, () => (open() ? core.h(core.Portal, { target: inModals }, content()) : null)),
      mount,
    )
    open.set(true)
    const dispose = dom.hydrateRoot(
      document.body,
      core.h('main', { id: 'modals' }, core.h('i', null, 'a'), core.h(Late, null)),
    )
    open.set(false)
    open.set(true)
    // The client has more than the server sent: its extra node goes before the Portal's content.
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    land({ default: () => core.h(core.Fragment, null, core.h('b', null, 'server'), core.h('s', null, 'more')) })
    await new Promise((r) => setTimeout(r, 5))
    expect(inModals()?.textContent).toBe('aservermorein portal')
    dispose()
    other()
  })

  it('leaves the place of a Portal that was live when the page started to hydrate', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    let land: (m: { default: core.ComponentFn }) => void = () => {}
    const Late = core.lazy(() => new Promise<{ default: core.ComponentFn }>((r) => (land = r)))
    document.body.innerHTML = '<i>a</i><!--$--><!--/$-->'
    const open = reactivity.signal(true)
    const outside = document.createElement('div')
    const other = dom.mount(core.h('div', null, () => (open() ? core.h(core.Portal, null, content()) : null)), outside)
    const dispose = dom.hydrateRoot(document.body, [core.h('i', null, 'a'), core.h(Late, null), core.h('b', null, 'b')])
    expect(document.body.textContent).toBe('abin portal')
    // The late part must not insert before a Portal that has gone since.
    open.set(false)
    land({ default: () => core.h('u', null, 'late') })
    await new Promise((r) => setTimeout(r, 5))
    expect(document.body.textContent).toBe('alateb')
    dispose()
    other()
  })

  it('stays behind a late part that mounts fresh content', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    let land: (m: { default: core.ComponentFn }) => void = () => {}
    const Late = core.lazy(() => new Promise<{ default: core.ComponentFn }>((r) => (land = r)))
    document.body.innerHTML = '<i></i><!--$--><u>late</u><!--/$-->'
    const open = reactivity.signal(false)
    const dispose = dom.hydrateRoot(document.body, [
      core.h('i', null, () => (open() ? core.h(core.Portal, null, content()) : null)),
      core.h(Late, null),
    ])
    // Opened after the walk took the end of the body as the late part's place.
    open.set(true)
    land({ default: () => [core.h('u', null, 'late'), core.h('b', null, ' more ')] as unknown as core.VNode })
    await new Promise((r) => setTimeout(r, 5))
    expect(document.body.textContent).toBe('late more in portal')
    dispose()
  })

  it.each([
    ['before the page', '<!--portal--><i>x</i><!--/portal--><main>hi</main>', () => core.h('main', null, 'hi'), '<main>hi</main>'],
    ['in an element', '<main><b>hi</b><!--portal--><i>x</i><!--/portal--></main>', () => core.h('main', null, core.h('b', null, 'hi')), '<main><b>hi</b></main>'],
  ])('a saved Portal that nothing owns is stale content like any other: %s', (_name, saved, page, clean) => {
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    // Another Portal is live, so the check is on.
    const other = dom.mount(core.h(core.Portal, { target: () => document.createElement('div') }, 'x'), document.createElement('div'))
    const host = document.createElement('div')
    host.innerHTML = saved
    const dispose = dom.hydrateRoot(host, page())
    expect(host.innerHTML.replace(/<!--[\s\S]*?-->/g, '')).toBe(clean)
    dispose()
    other()
  })

  it('a Portal that is disposed twice does not hide another one', () => {
    const target = document.createElement('div')
    const open = (text: string) => dom.mount(core.h(core.Portal, { target }, text), document.createElement('div'))
    const first = open('one')
    const second = open('two')
    first()
    first()
    expect(contentEnd(target)).toBe(target.firstChild)
    expect(target.textContent).toBe('two')
    second()
    second()
    expect(contentEnd(target)).toBeNull()
    expect(target.childNodes).toHaveLength(0)
  })

  it('works in an async component', async () => {
    const Late = (async () => core.h(core.Fragment, null, core.h('b', null, core.h(core.Portal, { target: inModals }, content())), part())) as unknown as core.ComponentFn
    document.body.innerHTML = await server.renderToString(core.h('main', null, core.h(Late, null)))
    const sent = inModals()
    const dispose = dom.hydrateRoot(document.body, core.h('main', null, core.h(Late, null)))
    await new Promise((r) => setTimeout(r, 5))
    expect(document.querySelector('.content')?.parentNode).toBe(sent)
    dispose()
  })

  it('goes with a target the walk replaces', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    document.body.innerHTML = '<main><b></b><section id="modals"></section></main>'
    const dispose = dom.hydrateRoot(
      document.body,
      core.h('main', null, core.h('b', null, core.h(core.Portal, { target: inModals }, content())), core.h('div', { id: 'modals' })),
    )
    expect(document.querySelector('div#modals')).not.toBeNull()
    expect(document.querySelector('.content')).toBeNull()
    // Never silent: the replaced target is reported.
    expect(warn.mock.calls.map((c) => String(c[0])).join('\n')).toMatch(/hydration mismatch/i)
    dispose()
  })

  it('keeps several Portals in one target apart', () => {
    document.body.innerHTML = '<main><!--$--><!--/$--><!--$--><!--/$--></main><div id="modals"><!--$--><i>own</i><!--/$--> tail</div>'
    const first = reactivity.signal(true)
    const dispose = dom.hydrateRoot(
      document.body,
      core.h(
        core.Fragment,
        null,
        core.h(
          'main',
          null,
          () => (first() ? core.h(core.Portal, { target: inModals }, 'one') : null),
          () => core.h(core.Portal, { target: inModals }, 'two'),
        ),
        core.h('div', { id: 'modals' }, () => core.h('i', null, 'own'), ' tail'),
      ),
    )
    expect(inModals()?.textContent).toBe('own tailonetwo')
    first.set(false)
    expect(inModals()?.textContent).toBe('own tailtwo')
    dispose()
  })
})

describe('<Portal> beside unique ids', () => {
  /** Records each id with the name of the component that took it. */
  const recorder = (into: string[]) => (props: { name: string }) => {
    const id = core.createUniqueId()
    into.push(`${props.name}=${id}`)
    return core.h('input', { id })
  }

  it.each([
    ['a child', (portal: () => core.VNode) => portal()],
    ['an accessor', (portal: () => core.VNode) => portal],
  ])('%s: its content does not shift the ids after it', async (_name, place) => {
    const page = (Field: ReturnType<typeof recorder>, target: Element | null) =>
      core.h(
        'main',
        null,
        core.h(Field, { name: 'a' }),
        place(() =>
          core.h(core.Portal, { target: () => target }, core.h(Field, { name: 'p' }), core.h(Field, { name: 'q' })),
        ),
        core.h(Field, { name: 'b' }),
      )
    _resetIdCounter()
    const onServer: string[] = []
    const html = await server.renderToString(page(recorder(onServer), null))
    expect(onServer).toEqual(['a=pyreon-1', 'b=pyreon-2'])

    const host = document.createElement('div')
    host.innerHTML = html
    _resetIdCounter()
    const inBrowser: string[] = []
    const dispose = dom.hydrateRoot(host, page(recorder(inBrowser), document.createElement('div')))
    expect(inBrowser).toEqual(['a=pyreon-1', 'p=pyreon-p1-1', 'q=pyreon-p1-2', 'b=pyreon-2'])
    dispose()
  })
})

describe('<Portal> target', () => {
  it('defaults to document.body, and may be a function', () => {
    const root = document.createElement('div')
    const own = document.createElement('div')
    const dispose = dom.mount(
      core.h('main', null, core.h(core.Portal, null, 'in body'), core.h(core.Portal, { target: () => own }, 'in own')),
      root,
    )
    expect(document.body.textContent).toBe('in body')
    expect(own.textContent).toBe('in own')
    expect(root.textContent).toBe('')
    dispose()
    expect(document.body.childNodes).toHaveLength(0)
    expect(own.childNodes).toHaveLength(0)
  })

  it.each(['development', 'production'])('a function that finds no element mounts nothing (%s)', (env) => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const errors: unknown[] = []
    const off = core.registerErrorHandler((ctx) => errors.push(ctx.error))
    vi.stubEnv('NODE_ENV', env)
    const root = document.createElement('div')
    const dispose = dom.mount(core.h('main', null, core.h(core.Portal, { target: () => null }, 'x'), 'after'), root)
    vi.unstubAllEnvs()
    off()
    expect(errors).toEqual([])
    expect(root.textContent).toBe('after')
    expect(warn.mock.calls.length).toBe(env === 'development' ? 1 : 0)
    dispose()
  })
})
