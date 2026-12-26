/**
 * When several async parts of a page fail in a string render, the render reports the
 * first error and handles the rest.
 *
 * The pages run in a Node process of their own, from the sources and in both forms of the
 * compiler's output, because that is where an app renders them.
 */
import { execFile } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { transformJSX } from '@pyreon/compiler'
import {
  type ComponentFn,
  createContext,
  ErrorBoundary,
  type ErrorContext,
  h,
  provide,
  registerErrorHandler,
  useContext,
  type VNode,
  type VNodeChild,
} from '@pyreon/core'
import { build } from 'esbuild'
import { _esc, _escSole, _ssr, _ssrChildren, _ssrDeferred, _ssrItem, _ssrNode, renderToStream, renderToString } from '../index'

const PAGES = `
import { ErrorBoundary, For, h as create, lazy, Suspense } from '@pyreon/core'
import { redirect } from '@pyreon/router'
const wait = (ms) => new Promise((done) => setTimeout(done, ms))
const none = undefined
export const pages = (a, b) => {
  const A = async () => { await wait(a); throw new Error('one') }
  const B = async () => { await wait(b); throw new Error('two') }
  const load = async (Part) => { await Part(); return 'text' }
  const Box = (props) => <section>{props.children}</section>
  const Throws = () => { throw new Error('at once') }
  const Login = () => { redirect('/login') }
  const ThrowBox = (props) => { throw new Error('at once') }
  const Slow = async () => { await wait(20); return <i>there</i> }
  const SlowBox = async (props) => { await wait(20); return <section>{props.children}</section> }
  const LazyBox = lazy(() => wait(20).then(() => ({ default: Box })))
  const InSlowBox = (props) => <SlowBox><p>{props.children}</p></SlowBox>
  const content = () => { const x = A(); return <p><Slow /><b>{x}</b></p> }
  const later = async () => { await 0; return content() }
  const LateThrow = async () => { await wait(20); throw new Error('later') }
  const Layouts = (props) => <Box><Box><Box>{props.children}</Box></Box></Box>
  const Icon = () => <i>icon</i>
  const Aside = (props) => <aside>{props.open && props.content}</aside>
  return {
    siblings: () => <main><A /><B /></main>,
    'elements next to each other': () => <main><p><A /></p><p><B /></p></main>,
    'components in a component': () => <main><Box><A /></Box><Box><B /></Box></main>,
    'rows of components': () => <ul>{[A, B].map((Part) => <li><Part /></li>)}</ul>,
    'rows of values': () => <ul>{[A, B].map((Part) => <li>{Part()}</li>)}</ul>,
    'rows of two lists': () => <main><ul>{[A].map((Part) => <li>{Part()}</li>)}</ul><ul>{[B].map((Part) => <li>{Part()}</li>)}</ul></main>,
    'rows of two keyed lists': () => <main><For each={[A]} by={(Part) => Part.name}>{(Part) => <p>{Part()}</p>}</For><For each={[B]} by={(Part) => Part.name}>{(Part) => <p>{Part()}</p>}</For></main>,
    'content that a component does not show': () => <main><Aside content={<p>{B()}</p>} /><A /></main>,
    'rows of an async function': () => <ul>{[A, B].map((Part) => load(Part))}</ul>,
    'a part next to an expression that throws': () => <main>{A()}<p>{none.name}</p></main>,
    'values behind a part': () => { const x = B(), y = B(); return <main><A /><h1>{x}</h1><p>{y}</p></main> },
    'values behind a component that throws at once': () => { const x = A(), y = B(); return <main><Throws /><h1>{x}</h1><p>{y}</p></main> },
    'values in components behind one that throws at once': () => { const x = A(), y = B(); return <main><Throws /><Box>{x}</Box><Box><p>{y}</p></Box></main> },
    'a value behind a keyed row that throws at once': () => { const x = A(); return <main><For each={[1]} by={(row) => row}>{() => <p><Throws /></p>}</For>{x}</main> },
    'a value behind a keyed row with an expression that throws at once': () => { const x = A(); return <main><For each={[1]} by={(row) => row}>{() => <p>{Throws()}</p>}</For>{x}</main> },
    'a value in a list behind a component that throws at once': () => { const x = A(); return [<Throws />, x] },
    'a value in a component behind a slow part': () => { const x = A(); return <main><Slow /><Box>{x}</Box></main> },
    'a value in a component that throws at once': () => { const x = A(); return <main><ThrowBox>{x}</ThrowBox></main> },
    'a value in a component that is slow': () => { const x = A(); return <main><SlowBox>{x}</SlowBox></main> },
    'a value in a component that is slow inside': () => { const x = A(); return <main><InSlowBox>{x}</InSlowBox></main> },
    'a value in a lazy() component that loads': () => { const x = A(); return <main><LazyBox>{x}</LazyBox></main> },
    'a value in a keyed row that is slow': () => <main><For each={[1]} by={(row) => row}>{() => { const x = A(); return <SlowBox>{x}</SlowBox> }}</For></main>,
    'a value in a slow component that a component returns': () => { const x = A(); return <SlowBox>{x}</SlowBox> },
    'a value in a slow component that an async component returns': async () => { const x = A(); await 0; return <SlowBox>{x}</SlowBox> },
    'a value in a component that throws at once, which a component returns': () => { const x = A(); return <ThrowBox>{x}</ThrowBox> },
    'a value in an element with an attribute that throws at once': () => { const x = A(); return <main>{create('p', { title: () => Throws() }, x)}</main> },
    'a value beside a slow part in layouts': () => { const x = A(); return <Layouts><Slow /><h1>{x}</h1></Layouts> },
    'a value of an object next to a component, behind a slow part': () => { const data = { user: A() }; return <Layouts><Slow /><h1><Icon />{data.user}</h1></Layouts> },
    'a list of an object next to a component, behind a slow part': () => { const data = { users: [A(), B()] }; return <Layouts><Slow /><h1><Icon />{data.users}</h1></Layouts> },
    'an element of an object next to a component, behind a slow part': () => { const data = { user: create('b', null, A()) }; return <Layouts><Slow /><h1><Icon />{data.user}</h1></Layouts> },
    'a list next to a component, to which a component adds a value': () => {
      const rows = [<i>first</i>]
      const data = { rows }
      const Adds = () => { rows.push(A()); return 'added' }
      return <Layouts><h1><Icon />{data.rows}</h1><Adds /><Slow />{rows}</Layouts>
    },
    'a variable next to a component in the content of a slow one': () => { let x = A(); const page = <SlowBox><h1><Icon />{x}</h1></SlowBox>; x = 'later'; return page },
    'a value in the root of the page': content,
    'a value in an accessor': () => <main><h1>title</h1>{() => content()}</main>,
    'a value in what a promise gives': () => <main><h1>title</h1>{later()}</main>,
    'a value in a component in front of an expression that throws': () => { const x = A(); return <main><Box>{x}</Box><p>{Throws()}</p></main> },
    'a value in an <ErrorBoundary>': () => <main><ErrorBoundary fallback={() => 'sorry'}>{() => content()}</ErrorBoundary></main>,
    'a value in the fallback of an <ErrorBoundary>': () => <main><ErrorBoundary fallback={() => content()}><Throws /></ErrorBoundary></main>,
    'a value in the late fallback of an <ErrorBoundary>': () => <main><ErrorBoundary fallback={() => content()}><LateThrow /></ErrorBoundary></main>,
    'a value in a <Suspense>': () => { const x = A(); return <main><Suspense fallback="wait"><p><Slow /><b>{x}</b></p></Suspense></main> },
    'a value behind a component that throws at once in a <Suspense>': () => { const x = A(); return <main><Suspense fallback="wait"><p><Throws /><b>{x}</b></p></Suspense></main> },
    'a value in the fallback of a <Suspense>': () => <main><Suspense fallback={content()}><Slow /></Suspense></main>,
    'rows of pairs': () => <dl>{[1, 2].map(() => [A(), B()])}</dl>,
    'a list of values behind a value': () => { const list = [1, 2, 3].map(B); return <main><h1>{A()}</h1><ul>{list}</ul></main> },
    'a part in front of a component that throws at once': () => <main><A /><Throws /></main>,
    'a redirect in the children of a component': () => { const x = A(); return <main><h1>title</h1><Box><p><Login /></p></Box>{x}</main> },
  }
}
export const Fine = () => <main>fine</main>
`

const RUN = `
import { h } from '@pyreon/core'
import { renderToStream, renderToString } from '@pyreon/runtime-server'
import { createHandler } from './handler'
import { Fine, pages } from 'test:pages'
const [name, how] = process.argv.slice(2)
console.error = () => {}
const out = []
for (const [a, b] of [[1, 12], [12, 1]]) {
  const Page = pages(a, b)[name]
  if (how === 'string') out.push(await renderToString(h(Page, null)).then(() => 'rendered', (err) => err.message))
  if (how === 'stream' || how === 'root') {
    try { for await (const part of renderToStream(how === 'root' ? Page() : h(Page, null))) void part; out.push('ended') } catch (err) { out.push(err.message) }
  }
  if (how === 'redirect') {
    const routes = [{ path: '/', component: Page }]
    const { status, headers } = await createHandler({ App: Page, routes, mode: 'stream' })(new Request('http://localhost/'))
    out.push(status + ' ' + headers.get('location'))
  }
  if (how === 'handler') {
    const heard = []
    const routes = [{ path: '/', component: Page }, { path: '/fine', component: Fine }]
    const handler = createHandler({ App: () => h(Fine, null), routes, onError: (err) => heard.push(err.message) })
    const failing = createHandler({ App: Page, routes, onError: (err) => heard.push(err.message) })
    const status = (await failing(new Request('http://localhost/'))).status
    await new Promise((done) => setTimeout(done, 30))
    out.push([status, ...heard, (await handler(new Request('http://localhost/fine'))).status].join(' '))
  }
}
await new Promise((done) => setTimeout(done, 30))
console.log(JSON.stringify(out))
`

const dir = mkdtempSync(join(tmpdir(), 'pyreon-async-parts-'))
const file = (form: string): string => join(dir, `${form}.mjs`)

async function bundle(form: 'template' | 'h'): Promise<void> {
  const { code } = transformJSX(PAGES, 'pages.tsx', { ssr: true, ssrTemplate: form === 'template' })
  await build({
    // Every package is found from the folder of @pyreon/server.
    stdin: { contents: RUN, resolveDir: join(import.meta.dirname, '../../../server/src'), loader: 'js' },
    outfile: file(form),
    bundle: true,
    format: 'esm',
    platform: 'node',
    conditions: ['bun'],
    jsx: 'automatic',
    jsxImportSource: '@pyreon/core',
    logLevel: 'silent',
    plugins: [
      {
        name: 'pages',
        setup(b) {
          b.onResolve({ filter: /^test:pages$/ }, (args) => ({ path: 'pages', namespace: 'pages', pluginData: args.resolveDir }))
          b.onLoad({ filter: /.*/, namespace: 'pages' }, (args) => ({ contents: code, loader: 'tsx', resolveDir: args.pluginData }))
          // esbuild has no named imports from a JSON module.
          b.onLoad({ filter: /package\.json$/ }, ({ path }) => {
            const { name, version } = JSON.parse(readFileSync(path, 'utf8')) as Record<string, string>

            return { contents: `export const name = ${JSON.stringify(name)}, version = ${JSON.stringify(version)}` }
          })
        },
      },
    ],
  })
}

/** What the process printed, and the code it ended with. */
function inNode(form: string, page: string, how: string): Promise<{ code: number; out: unknown }> {
  return new Promise((done) => {
    execFile(process.execPath, [file(form), page, how], (err, stdout) => {
      done({ code: err === null ? 0 : Number(err.code), out: stdout === '' ? '' : JSON.parse(stdout) })
    })
  })
}

// A test starts a process, which takes long on a busy machine.
vi.setConfig({ testTimeout: 30_000 })

describe.each(['template', 'h'] as const)('several async parts that fail, compiled to %s', (form) => {
  beforeAll(() => bundle(form), 60_000)

  it.each([
    'siblings',
    'elements next to each other',
    'components in a component',
    'rows of components',
    'rows of values',
    'rows of two lists',
    'rows of two keyed lists',
    'content that a component does not show',
    'rows of an async function',
    'values behind a part',
    'a value in a component behind a slow part',
    'a value in a component that is slow',
    'a value in a component that is slow inside',
    'a value in a lazy() component that loads',
    'a value in a keyed row that is slow',
    'a value in a slow component that a component returns',
    'a value in a slow component that an async component returns',
    'rows of pairs',
    'a list of values behind a value',
    'a value beside a slow part in layouts',
    'a list next to a component, to which a component adds a value',
    'a value in an accessor',
    'a value in what a promise gives',
  ])('%s: a string render reports the first one', async (page) => {
    expect(await inNode(form, page, 'string')).toEqual({ code: 0, out: ['one', 'one'] })
  })

  // Compiled to templates, an element with a component in it reads these when it is rendered.
  if (form === 'h') {
    it.each([
      'a value of an object next to a component, behind a slow part',
      'a list of an object next to a component, behind a slow part',
      'an element of an object next to a component, behind a slow part',
      'a variable next to a component in the content of a slow one',
    ])('%s: both renders end', async (page) => {
      expect(await inNode(form, page, 'string')).toEqual({ code: 0, out: ['one', 'one'] })
      expect(await inNode(form, page, 'stream')).toEqual({ code: 0, out: ['ended', 'ended'] })
    })
  }

  it('a part next to an expression that throws: a string render reports what threw', async () => {
    const { code, out } = await inNode(form, 'a part next to an expression that throws', 'string')
    expect(code).toBe(0)
    expect(out).toHaveLength(2)
  })

  it.each([
    'values behind a component that throws at once',
    'values in components behind one that throws at once',
    'a value behind a keyed row that throws at once',
    'a value behind a keyed row with an expression that throws at once',
    'a value in a list behind a component that throws at once',
    'a value in a component that throws at once',
    'a value in a component that throws at once, which a component returns',
    'a value in an element with an attribute that throws at once',
  ])('%s: a string render reports what threw', async (page) => {
    expect(await inNode(form, page, 'string')).toEqual({ code: 0, out: ['at once', 'at once'] })
  })

  it('a part in front of a component that throws at once: a string render reports the error that is there first', async () => {
    // Compiled to h(), the second part starts when the first one is there.
    const first = form === 'template' ? 'at once' : 'one'
    expect(await inNode(form, 'a part in front of a component that throws at once', 'string')).toEqual({ code: 0, out: [first, first] })
  })

  it('a redirect at once is the answer of a streamed page', async () => {
    const page = 'a redirect in the children of a component'
    expect(await inNode(form, page, 'redirect')).toEqual({ code: 0, out: ['307 /login', '307 /login'] })
  })

  it.each([
    'siblings',
    'components in a component',
    'rows of values',
    'rows of an async function',
    'values behind a part',
    'values behind a component that throws at once',
    'a value behind a keyed row that throws at once',
    'a value behind a keyed row with an expression that throws at once',
    'a value in a list behind a component that throws at once',
    'a value in a component that throws at once',
    'a value in a component that throws at once, which a component returns',
    'a value in a component behind a slow part',
    'a value in a component that is slow',
    'a value in a component that is slow inside',
    'a value in a lazy() component that loads',
    'a value in a keyed row that is slow',
    'a value in a slow component that a component returns',
    'a value in a slow component that an async component returns',
    'rows of pairs',
    'a list of values behind a value',
    'a value beside a slow part in layouts',
    'a list next to a component, to which a component adds a value',
    'a value in an element with an attribute that throws at once',
    'a value in an accessor',
    'a value in what a promise gives',
    'a value in a component in front of an expression that throws',
    'a value in an <ErrorBoundary>',
    'a value in the fallback of an <ErrorBoundary>',
    'a value in the late fallback of an <ErrorBoundary>',
    'a value in a <Suspense>',
    'a value behind a component that throws at once in a <Suspense>',
    'a value in the fallback of a <Suspense>',
  ])('%s: a stream ends', async (page) => {
    expect(await inNode(form, page, 'stream')).toEqual({ code: 0, out: ['ended', 'ended'] })
  })

  it('a stream of a page that is not in a component reports the first one', async () => {
    expect(await inNode(form, 'a value in the root of the page', 'root')).toEqual({ code: 0, out: ['one', 'one'] })
  })

  it('createHandler answers 500, tells onError each error once, and answers the next request', async () => {
    const { code, out } = await inNode(form, 'siblings', 'handler')
    expect(code).toBe(0)
    // Compiled to h(), the second part starts when the first one is there.
    expect(out).toEqual(form === 'template' ? ['500 one two 200', '500 one two 200'] : ['500 one 200', '500 one 200'])
  })
})

afterAll(() => rmSync(dir, { recursive: true, force: true }))

const wait = (ms: number): Promise<void> => new Promise((done) => setTimeout(done, ms))

function failing(ms: number, error: unknown): VNode {
  return h((async () => {
    await wait(ms)
    throw error
  }) as unknown as ComponentFn, null)
}

const template = (...parts: VNode[]): VNodeChild =>
  _ssrDeferred(() =>
    _ssr(['<main>', ...parts.slice(1).map(() => ''), '</main>'], ...parts.map((part) => _ssrNode(part))),
  ) as unknown as VNodeChild

const page = (content: () => unknown): VNode => h(content as ComponentFn, null)

describe('a page in layouts', () => {
  const Box: ComponentFn = (props) => h('section', null, props.children as VNodeChild)
  const Slow = (async () => {
    await wait(1)
    return 'slow'
  }) as unknown as ComponentFn

  /**
   * How often a render of `parts` in `depth` layouts looks at an element beside them, handles
   * a promise beside them, and looks for the children of a layout.
   */
  async function looks(form: 'jsx' | 'h', depth: number, mode: 'string' | 'stream', ...parts: VNode[]): Promise<[number, number, number]> {
    let element = 0
    let promise = 0
    let layouts = 0
    const leaf = h('b', null, 'text')
    const children = leaf.children
    Object.defineProperty(leaf, 'children', { get: () => (element++, children) })
    const value = wait(3).then(() => 'value')
    const handle = value.catch.bind(value)
    value.catch = ((onError: () => void) => (promise++, handle(onError))) as typeof value.catch
    // JSX puts the children into the props.
    const box = (content: VNode): VNode => {
      if (form === 'h') return h(Box, null, content)
      const vnode = h(Box, null)
      const getOwnPropertyDescriptor = (props: object, key: PropertyKey): PropertyDescriptor | undefined => {
        layouts++
        return Reflect.getOwnPropertyDescriptor(props, key)
      }

      return Object.assign(vnode, { props: new Proxy({ children: content }, { getOwnPropertyDescriptor }) })
    }
    const nested = (n: number): VNode => (n === 0 ? h('div', null, ...parts, leaf, ...(parts.length > 0 ? [value as unknown as VNodeChild] : [])) : box(nested(n - 1)))
    const root = page(() => nested(depth))
    if (mode === 'string') await renderToString(root)
    else for await (const _chunk of renderToStream(root));

    return [element, promise, layouts]
  }

  it.each([
    ['string', 'jsx'],
    ['string', 'h'],
    ['stream', 'jsx'],
    ['stream', 'h'],
  ] as const)('is looked through once, however many layouts there are: %s, %s', async (mode, form) => {
    for (const slow of [undefined, h(Slow, null), h(Box, null, h(Slow, null))]) {
      const parts = slow === undefined ? [] : [slow]
      const [one, ten, twenty, thirty] = await Promise.all([1, 10, 20, 30].map((depth) => looks(form, depth, mode, ...parts)))
      expect(thirty!.slice(0, 2)).toEqual(one!.slice(0, 2))
      expect(one![1]).toBe(parts.length)
      // The same for every layout.
      expect(thirty![2] - twenty![2]).toBe(twenty![2] - ten![2])
    }
  })
})

describe('the errors behind the first one', () => {
  const one = new Error('one')
  const two = new Error('two')
  const heard: unknown[] = []
  let stop: () => void = () => {}
  beforeEach(() => {
    heard.length = 0
    stop = registerErrorHandler((ctx: ErrorContext) => void heard.push(ctx.error))
    vi.spyOn(console, 'error').mockImplementation(() => {})
  })
  afterEach(() => {
    stop()
    vi.restoreAllMocks()
  })

  it.each([
    ['before it', 10, 1],
    ['after it', 1, 10],
  ])('are reported once, when they come %s', async (_when, first, second) => {
    await expect(renderToString(page(() => template(failing(first, one), failing(second, two))))).rejects.toBe(one)
    await wait(20)
    expect(heard).toEqual([two])
    expect(console.error).toHaveBeenCalledTimes(1)
  })

  it('are reported once from nested templates and rows', async () => {
    const rows = (): unknown =>
      _ssr(
        ['<ul>', '</ul>'],
        _ssrChildren([one, two].map((err) => _ssrItem(['<li>', '</li>'], _esc(_ssr(['<b>', '</b>'], _escSole(failing(1, err))))))),
      )
    await expect(renderToString(page(rows))).rejects.toBe(one)
    await wait(10)
    expect(heard).toEqual([two])
  })

  it('are reported from a stream, when its template holds the promise itself', async () => {
    const thrower = (): never => {
      throw one
    }
    const read = async (): Promise<void> => {
      const started = wait(5).then(() => Promise.reject(two))
      const content = _ssrDeferred(() => _ssr(['<main>', '', '</main>'], _ssrNode(thrower), started))
      const reader = renderToStream(page(() => h('div', null, content as unknown as VNodeChild))).pipeThrough(new TextDecoderStream()).getReader()
      while (!(await reader.read()).done);
    }
    await expect(read()).resolves.toBeUndefined()
    await wait(20)
    expect(heard).toEqual([one, two])
  })

  it('are not reported when they are the same error', async () => {
    await expect(renderToString(page(() => template(failing(1, one), failing(5, one))))).rejects.toBe(one)
    await wait(10)
    expect(heard).toEqual([])
  })

  it('are reported next to the one that an <ErrorBoundary> caught', async () => {
    const bounded = page(() =>
      h(ErrorBoundary, { fallback: () => 'sorry' } as never, (() => template(failing(1, one), failing(5, two))) as never),
    )
    expect(await renderToString(bounded)).toContain('sorry')
    await wait(10)
    expect(heard).toEqual([one, two])
  })

  it('are reported when they come at once', async () => {
    const throws = (error: unknown): VNode =>
      h(() => {
        throw error
      }, null)
    await expect(renderToString(page(() => template(throws(one), throws(two), throws(one))))).rejects.toBe(one)
    await wait(1)
    expect(heard).toEqual([two])
  })

  it('come from parts that render in the context of their own place', async () => {
    const Theme = createContext('light')
    const Dark: ComponentFn = () => {
      provide(Theme, 'dark')
      return h(() => {
        throw one
      }, null)
    }
    const seen: string[] = []
    const Reads: ComponentFn = () => {
      seen.push(useContext(Theme))
      return null
    }
    await expect(renderToString(page(() => template(h(Dark, null), h(Reads, null))))).rejects.toBe(one)
    expect(seen).toEqual(['light'])
  })

  it('are not reported when all parts are there', async () => {
    const fine = h((async () => 'text') as unknown as ComponentFn, null)
    await renderToString(page(() => template(fine, fine)))
    expect(heard).toEqual([])
  })

  it('leave out an error that the app handles itself', async () => {
    const Inner = async (): Promise<VNodeChild> =>
      renderToString(page(() => template(failing(1, one)))).catch(() => 'handled')
    const html = await renderToString(page(() => template(h(Inner as unknown as ComponentFn, null))))
    expect(html).toContain('handled')
    await wait(5)
    expect(heard).toEqual([])
  })
})
