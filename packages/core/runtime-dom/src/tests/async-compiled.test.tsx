/**
 * `<Async>` through the REAL compiler, on both sides: the state the server
 * rendered (string and stream), the client adopting that markup, and the
 * content updating in place afterwards.
 */
import { transformJSX } from '@pyreon/compiler'
import { _fuse, _pk, _pp, _rp, _slot, Async, For, Fragment, h, registerErrorHandler, type AsyncLike } from '@pyreon/core'
import { _bind, renderEffect, signal } from '@pyreon/reactivity'
import { renderToStream, renderToString } from '@pyreon/runtime-server'
import { transformSync } from 'esbuild'
import { afterEach, describe, expect, it } from 'vitest'
import * as runtime from '../index'
import { bindPolymorphicText } from '../mount'

interface Row {
  id: number
  title: string
}

interface State {
  pending?: boolean
  error?: unknown
  data?: Row[] | undefined
}

const SOURCE = `
function App() {
  return (
    <main>
      <Async
        of={rows}
        pending={<p class="pending">loading</p>}
        error={(e) => <p class="error">{String(e)}</p>}
        empty={<p class="empty">none</p>}
      >
        {(all) => (
          <section>
            <h1>{all().length} rows, first: {all()[0].title}</h1>
            <ul>
              <For each={all} by={(r) => r.id}>{(r) => <li>{r.title}<input /></li>}</For>
            </ul>
          </section>
        )}
      </Async>
      <footer>end</footer>
    </main>
  )
}
`

const DEPS: Record<string, unknown> = {
  ...runtime,
  _$trackVisitorChanges: runtime.trackVisitorChanges,
  ...{ _bind, renderEffect, signal, bindPolymorphicText },
  ...{ _fuse, _pk, _pp, _rp, _slot, Async, For, Fragment, h },
}

function compile(jsx: string, vars: Record<string, unknown>, ssr: boolean): () => unknown {
  const { code } = ssr ? transformJSX(jsx, 'app.tsx', { ssr: true }) : transformJSX(jsx, 'app.tsx')
  // A helper the emit imports and this map lacks would crash the build later, and silently.
  for (const m of code.matchAll(/^import\s*\{([^}]*)\}/gm)) {
    for (const name of m[1]!.split(',').map((n) => n.trim().split(/\s+as\s+/).pop()!)) expect(DEPS, name).toHaveProperty(name)
  }
  const body = transformSync(code.replace(/^import[^\n]*\n/gm, ''), { loader: 'jsx', jsxFactory: 'h', jsxFragment: 'Fragment' }).code

  return new Function(...Object.keys(DEPS), ...Object.keys(vars), `${body}\nreturn App`)(...Object.values(DEPS), ...Object.values(vars)) as () => unknown
}

function source(initial: State) {
  const state = signal(initial)
  const rows: AsyncLike<Row[]> = {
    pending: () => state().pending === true,
    error: () => state().error,
    data: () => state().data,
  }

  return { rows, set: (next: State) => state.set(next) }
}

const page = (rows: AsyncLike<Row[]>, ssr: boolean) => h(compile(SOURCE, { rows }, ssr) as never, null)
/** The markup alone: no comments, and `<input />` of the server as the DOM writes it. */
const plain = (html: string) => html.replace(/<!--[\s\S]*?-->/g, '').replaceAll(' />', '>')

async function readAll(stream: ReturnType<typeof renderToStream>): Promise<string> {
  let out = ''
  const reader = stream.pipeThrough(new TextDecoderStream()).getReader()
  for (let r = await reader.read(); !r.done; r = await reader.read()) out += r.value

  return out
}

const ONE: Row[] = [{ id: 1, title: 'one' }]
const TWO: Row[] = [...ONE, { id: 2, title: 'two' }]

const STATES: [name: string, state: State, html: string][] = [
  ['pending', { pending: true }, '<main><p class="pending">loading</p><footer>end</footer></main>'],
  ['error', { error: 'boom' }, '<main><p class="error">boom</p><footer>end</footer></main>'],
  ['empty', { data: [] }, '<main><p class="empty">none</p><footer>end</footer></main>'],
  ['data', { data: ONE }, '<main><section><h1>1 rows, first: one</h1><ul><li>one<input></li></ul></section><footer>end</footer></main>'],
]

const hosts: HTMLElement[] = []

afterEach(() => {
  for (const el of hosts.splice(0)) el.remove()
})

describe('<Async> on the server', () => {
  it.each(STATES)('renderToString: %s', async (_name, state, html) => {
    expect(plain(await renderToString(page(source(state).rows, true)))).toBe(html)
  })

  it.each(STATES)('renderToStream: %s', async (_name, state, html) => {
    expect(plain(await readAll(renderToStream(page(source(state).rows, true))))).toBe(html)
  })
})

describe('<Async> after hydration', () => {
  it.each(STATES)('keeps the server markup of %s, then follows the source', async (name, state, html) => {
    const host = document.createElement('div')
    host.innerHTML = await renderToString(page(source(state).rows, true))
    document.body.appendChild(host)
    hosts.push(host)
    const served = host.querySelector('main')!.firstElementChild

    const { rows, set } = source(state)
    const dispose = runtime.hydrateRoot(host, page(rows, false))
    expect(plain(host.innerHTML)).toBe(html)
    expect(host.querySelector('main')!.firstElementChild).toBe(served)

    set({ data: TWO })
    expect(host.querySelectorAll('li')).toHaveLength(2)
    expect(host.querySelector('h1')!.textContent).toBe('2 rows, first: one')
    // Content that was there stays the same content.
    expect(host.querySelector('section') === served).toBe(name === 'data')
    expect(host.querySelector('footer')!.textContent).toBe('end')

    set({ data: [] })
    expect(plain(host.innerHTML)).toBe(STATES[2]![2])
    dispose()
  })

  it('new data keeps the rows of the server and what was typed in them', async () => {
    const host = document.createElement('div')
    host.innerHTML = await renderToString(page(source({ data: ONE }).rows, true))
    document.body.appendChild(host)
    hosts.push(host)
    const row = host.querySelector('li')
    host.querySelector('input')!.value = 'typed before hydration'

    const { rows, set } = source({ data: ONE })
    const dispose = runtime.hydrateRoot(host, page(rows, false))
    set({ data: TWO })
    set({ data: TWO, error: 'reload failed' })
    expect(host.querySelector('li')).toBe(row)
    expect(host.querySelector('input')!.value).toBe('typed before hydration')
    expect(host.querySelector('.error')).toBeNull()
    dispose()
  })
})

/**
 * `of` can change to other sources while all of them have data. The content on
 * screen belongs to the sources it was built from: it must not read the data
 * of the new ones before it is taken down.
 */
describe('<Async> when its sources change', () => {
  const REPLACED = `
function App() {
  return (
    <main>
      <Async of={pick()} pending={<i>loading</i>} error={() => <i>failed</i>}>
        {(...data) => {
          const kinds = data.map((read) => read().kind)
          return <p>{kinds.map((kind, i) => SHOW[kind](data[i]())).join(' ')}</p>
        }}
      </Async>
    </main>
  )
}
`
  interface User { kind: 'user'; name: string }
  interface Stats { kind: 'stats'; total: number }

  // Each throws on the data of the other source.
  const SHOW = {
    user: (data: User) => data.name.toUpperCase(),
    stats: (data: Stats) => data.total.toFixed(1),
  }

  const cached = <T,>(value: T | undefined) => {
    const data = signal(value)

    return { source: { pending: () => data() === undefined, error: () => undefined, data } satisfies AsyncLike<T>, data }
  }

  function mountWith(first: (all: { user: AsyncLike<User>; stats: AsyncLike<Stats>; late: AsyncLike<Stats> }) => unknown) {
    const user = cached<User>({ kind: 'user', name: 'Ada' })
    const stats = cached<Stats>({ kind: 'stats', total: 3 })
    const late = cached<Stats>(undefined)
    const all = { user: user.source, stats: stats.source, late: late.source }
    const of = signal<unknown>(first(all))
    const errors: unknown[] = []
    const unregister = registerErrorHandler((ctx) => errors.push(ctx.error))
    const host = document.createElement('div')
    document.body.appendChild(host)
    hosts.push(host)
    const dispose = runtime.mount(h(compile(REPLACED, { pick: of, SHOW }, false) as never, null), host)

    return {
      ...{ all, user, stats, late, errors, of },
      html: () => plain(host.innerHTML),
      end: () => {
        dispose()
        unregister()
      },
    }
  }

  it('another source that has data', () => {
    const t = mountWith((all) => all.user)
    expect(t.html()).toBe('<main><p>ADA</p></main>')
    t.of.set(t.all.stats)
    expect(t.errors).toEqual([])
    expect(t.html()).toBe('<main><p>3.0</p></main>')
    t.of.set(t.all.user)
    expect(t.errors).toEqual([])
    expect(t.html()).toBe('<main><p>ADA</p></main>')
    t.end()
  })

  it('one source fewer, one more, and the same two the other way round', () => {
    const t = mountWith((all) => [all.user, all.stats])
    expect(t.html()).toBe('<main><p>ADA 3.0</p></main>')
    t.of.set([t.all.user])
    expect(t.html()).toBe('<main><p>ADA</p></main>')
    t.of.set([t.all.stats, t.all.user])
    expect(t.html()).toBe('<main><p>3.0 ADA</p></main>')
    t.of.set([t.all.user, t.all.stats])
    expect(t.html()).toBe('<main><p>ADA 3.0</p></main>')
    expect(t.errors).toEqual([])
    t.end()
  })

  it('a source without data yet, and back', () => {
    const t = mountWith((all) => all.user)
    t.of.set(t.all.late)
    expect(t.html()).toBe('<main><i>loading</i></main>')
    t.late.data.set({ kind: 'stats', total: 7 })
    expect(t.html()).toBe('<main><p>7.0</p></main>')
    t.of.set(t.all.user)
    expect(t.html()).toBe('<main><p>ADA</p></main>')
    expect(t.errors).toEqual([])
    t.end()
  })

  it('the content follows its own source afterwards, and keeps its last data when that goes', () => {
    const t = mountWith((all) => all.user)
    t.of.set(t.all.stats)
    t.stats.data.set({ kind: 'stats', total: 4 })
    expect(t.html()).toBe('<main><p>4.0</p></main>')
    t.stats.data.set(undefined)
    expect(t.html()).toBe('<main><i>loading</i></main>')
    expect(t.errors).toEqual([])
    t.end()
  })
})
