/**
 * Content waits for its owner: nothing inside a boundary (`<Show>`, `<Match>`,
 * `{a() ? … : …}`, a list row, an effect holding effects) runs while the
 * boundary above it still has to decide whether that content stays.
 *
 * `<Show when={signedIn}><p>{user().name}</p></Show>` with a computed condition
 * used to throw "null is not an object" on sign-out: the text reads `user`
 * directly and was queued at once, the condition only after its computed had
 * been evaluated. Every shape below failed that way before, except the plain
 * accessor with a direct read or an effect.
 *
 * The other half is that nothing else moves: an effect that measures the page
 * after a binding still sees what the binding wrote.
 *
 * Real source through each compiler backend, mounted and hydrated.
 */
import { createRequire } from 'node:module'
import { transformJSX_JS } from '@pyreon/compiler'
import * as core from '@pyreon/core'
import * as reactivity from '@pyreon/reactivity'
import { batch, signal } from '@pyreon/reactivity'
import * as server from '@pyreon/runtime-server'
import { transformSync } from 'esbuild'
import { afterEach, describe, expect, it, vi } from 'vitest'
import * as dom from '../index'
import { bindPolymorphicText } from '../mount'

type Backend = (source: string, ssr: boolean) => string
type User = { name: string; admin: boolean }

const backends: [string, Backend][] = [
  ['JavaScript', (source, ssr) => transformJSX_JS(source, 'owner.tsx', ssr ? { ssr: true } : {}).code],
]

try {
  const native = createRequire(import.meta.url)('../../../compiler/native/pyreon-compiler.node') as {
    transformJsx: (source: string, filename: string, ssr: boolean, known: null) => { code: string }
  }
  backends.push(['Rust', (source, ssr) => native.transformJsx(source, 'owner.tsx', ssr, null).code])
} catch {
  // The JavaScript backend runs without the optional addon; Rust runs when built.
}

const IDENT = /^[A-Za-z_$][\w$]*$/
const RUNTIME: Record<string, unknown> = { bindPolymorphicText }

for (const ns of [reactivity, core, server, dom] as Record<string, unknown>[]) {
  for (const [k, v] of Object.entries(ns)) if (IDENT.test(k) && !(k in RUNTIME)) RUNTIME[k] = v
}

function evalApp(out: string, scope: Record<string, unknown>): () => unknown {
  const body = transformSync(out.replace(/^import[^\n]*\n/gm, ''), {
    loader: 'jsx',
    jsx: 'transform',
    jsxFactory: 'h',
    jsxFragment: 'Fragment',
  }).code
  const all = { ...RUNTIME, ...scope }

  return new Function(...Object.keys(all), `${body}\nreturn App`)(...Object.values(all)) as () => unknown
}

const open: (() => void)[] = []

afterEach(() => {
  for (const close of open.splice(0)) close()
  document.body.innerHTML = ''
  vi.restoreAllMocks()
})

async function start(compile: Backend, src: string, scope: Record<string, unknown>, mode: 'mount' | 'hydrate') {
  const host = document.createElement('div')
  document.body.appendChild(host)
  const App = evalApp(compile(src, false), scope)
  if (mode === 'hydrate') {
    host.innerHTML = await server.renderToString(core.h(evalApp(compile(src, true), scope) as never, null) as never)
    open.push(dom.hydrateRoot(host, core.h(App as never, null)))
  } else open.push(dom.mount(core.h(App as never, null), host))

  return host
}

/** Everything thrown to the writer or reported while `write` runs. */
function errorsOf(write: () => void): string[] {
  const errors: string[] = []
  const spy = vi.spyOn(console, 'error').mockImplementation((...args) => {
    errors.push(args.map(String).join(' '))
  })
  try {
    write()
  } catch (err) {
    errors.push(`thrown: ${String(err)}`)
  }
  spy.mockRestore()

  return errors
}

const page = (host: HTMLElement) => host.innerHTML.replace(/<!--[^>]*-->/g, '')

/**
 * `user` and `other` are signals. `doomed` collects every run of content that
 * must not run (`who`): an error alone would not tell, because the error of
 * content the same flush removed is dropped.
 *
 * Two things may still run once more for a value that removes them, and are not
 * watched: a computed the content reads (computeds are evaluated before any
 * content runs), and the bindings of an element that a computed builds (made
 * while it is evaluated, so no boundary is above them). Their errors are dropped.
 */
const PARTS = `
const who = () => { if (user() === null) doomed.push('content'); return user().name }
const has = computed(() => user() !== null)
const has2 = computed(() => has())
const name = computed(() => user().name)
const Eff = () => { effect(() => { if (user() === null) doomed.push('effect'); user().name }); return <b>e</b> }
const Comp = (p) => <b>{p.user.name}</b>
const Attr = (p) => <b title={p.user.name}>x</b>
const NameC = () => { const n = computed(() => user().name); return <b>{n()}</b> }
const Clear = () => { effect(() => { if (other() === 1) user.set(null) }); return null }
const Head = () => <h1>{user() ? name() : 'guest'}</h1>
const Rows = () => { const ids = computed(() => user() ? ['a'] : []); return <For each={() => ids()} by={(r) => r}>{(r) => <li>{user().name + r}</li>}</For> }
const view = computed(() => user() ? <p>{() => user().name}</p> : null)
const panel = computed(() => <p>{() => user().name}</p>)
const Held = () => { const held = signal(<p>{() => who()}</p>); return <b>{held()}</b> }
const Card = () => <p>{who()}</p>
const Note = () => <p>{other() + who()}</p>
const card = computed(() => user() ? <Card/> : null)
const wrapped = computed(() => user() ? <Note/> : null)
const steady = computed(() => other() < 9 ? <Card/> : null)
const note = computed(() => user() ? <p>{() => other() + user().name}</p> : null)
const Nested = () => { effect(() => { if (has()) effect(() => { user().name }) }); return null }
`

const show = (when: string, content: string) => `<Show when={${when}} fallback={<i>none</i>}>${content}</Show>`
const plain = '() => user() !== null'
const NONE = '<i>none</i>'

/**
 * An accessor that is a function of its own: it checks, and returns what to show. The
 * content is built while the accessor runs, before anybody knows what will hold it.
 */
const guard = (when: string, nothing: string, content: string) => `{() => { if (!${when}) return ${nothing}; return ${content} }}`
const BRANCH = `<p>{user().name === 'Bob' ? <b>Bob</b> : <i>other</i>}</p>`

const GUARDED: [string, string, string][] = [
  ['a branch', BRANCH, 'null'],
  ['a branch, the empty text', BRANCH, "'nobody'"],
  ['a branch, the empty list', BRANCH, '[]'],
  ['a text', '<p>{user().name}</p>', 'null'],
  ['a text, the empty text', '<p>{() => user().name}</p>', "'nobody'"],
  ['an attribute', '<p title={user().name}>x</p>', 'null'],
  ['a component', '<div><Comp user={user()}/></div>', 'null'],
  ['a component in a branch', "<div>{user().name === 'Bob' ? <Eff/> : <Comp user={user()}/>}</div>", 'null'],
  ['a component after &&', "<div>{user().name === 'Ann' && <Comp user={user()}/>}</div>", 'null'],
  ['two levels of branches', "<div>{user().name === 'Bob' ? null : <p>{user().name === 'Ann' ? <b>a</b> : <i>b</i>}</p>}</div>", 'null'],
  ['rows with a key', "[<p key={1}>{user().name === 'Bob' ? <b>b</b> : <i>o</i>}</p>, <p key={2}>x</p>]", 'null'],
  ['two elements', "<><p>{user().name === 'Bob' ? <b>b</b> : <i>o</i>}</p><p>{user().name}</p></>", 'null'],
]

// [label, markup, the page once `user` is null]
const SHAPES: [string, string, string][] = [
  ['accessor, direct read', show(plain, '<p>{user().name}</p>'), NONE],
  ['computed, direct read', show('has', '<p>{user().name}</p>'), NONE],
  ['computed of a computed', show('has2', '<p>{user().name}</p>'), NONE],
  ['accessor, a computed from outside', show(plain, '<p>{name()}</p>'), NONE],
  ['computed, a computed from outside', show('has', '<p>{name()}</p>'), NONE],
  ['accessor, a computed made in the content', show(plain, '<NameC/>'), NONE],
  ['computed, a computed made in the content', show('has', '<NameC/>'), NONE],
  ['accessor, an effect in the content', show(plain, '<Eff/>'), NONE],
  ['computed, an effect in the content', show('has', '<Eff/>'), NONE],
  ['computed, an inner Show reads the source', show('has', '<Show when={() => user().admin}><p>a</p></Show>'), NONE],
  ['ternary on a computed', '{has() ? <p>{user().name}</p> : <i>none</i>}', NONE],
  ['ternary on a computed, a prop', '{has() ? <Comp user={user()}/> : <i>none</i>}', NONE],
  ['ternary on a signal, a computed from outside', '{user() ? <p>{name()}</p> : <i>none</i>}', NONE],
  ['&& on a computed', '{has() && <p>{user().name}</p>}', ''],
  ['Match on a computed', '<Switch fallback={<i>none</i>}><Match when={has}><p>{user().name}</p></Match></Switch>', NONE],
  ['an attribute', show('has', '<p title={user().name}>x</p>'), NONE],
  ['a class', show('has', '<p class={user().name}>x</p>'), NONE],
  ['a style', show('has', '<p style={{ color: user().name }}>x</p>'), NONE],
  ['a component prop to an attribute', show('has', '<Attr user={user()}/>'), NONE],
  ['a text that guards a computed', '<Head/>', '<h1>guest</h1>'],
  ['a computed read elsewhere first', `<Head/>${show('has', '<p>{name()}</p>')}`, `<h1>guest</h1>${NONE}`],
  ['rows of a computed list', '<Rows/>', ''],
  ['an effect inside an effect', '<Nested/>', ''],
  ['a computed that returns JSX, in an accessor', '{() => view()}', ''],
  ['a computed that returns JSX', '{view()}', ''],
  ['a computed that returns a component', '{card()}', ''],
  ['a computed that returns a component, in an accessor', '{() => card()}', ''],
  ['a component held by a computed', show('has', '<b>{steady()}</b>'), NONE],
  ['JSX held by a computed', show('has', '<b>{panel()}</b>'), NONE],
  ['JSX held by a signal', show('has', '<Held/>'), NONE],
  ['a KeepAlive', show('has', '<KeepAlive><p>{user().name}</p></KeepAlive>'), NONE],
  ['a KeepAlive, an effect in it', show('has', '<KeepAlive><Eff/></KeepAlive>'), NONE],
  ['an ErrorBoundary', show('has', '<ErrorBoundary fallback={() => <i>failed</i>}><p>{user().name}</p></ErrorBoundary>'), NONE],
  ['inside an ErrorBoundary', `<ErrorBoundary fallback={() => <i>failed</i>}>${show('has', '<p>{user().name}</p>')}</ErrorBoundary>`, NONE],
  ...GUARDED.flatMap(([label, content, nothing]) =>
    ['user()', 'has()'].map((when): [string, string, string] => [
      `an accessor that checks ${when}, ${label}`,
      guard(when, nothing, content),
      nothing === "'nobody'" ? 'nobody' : '',
    ]),
  ),
  ['three levels', show('has', show('has2', show('() => name() !== ""', '<p>{user().name}</p>'))), NONE],
]

// The content reads `other` as well, so it is queued when the effect signs out.
const MID_FLUSH: [string, string, string][] = [
  ['accessor', show(plain, '<p>{other() + user().name}</p>'), NONE],
  ['computed', show('has', '<p>{other() + user().name}</p>'), NONE],
  ['ternary on a computed', '{has() ? <p>{other() + user().name}</p> : <i>none</i>}', NONE],
  ['a computed that returns JSX', '{note()}', ''],
  ['a computed that returns JSX, in an accessor', '{() => note()}', ''],
  ['a computed that returns a component', '{wrapped()}', ''],
  ['a computed that returns a component, in an accessor', '{() => wrapped()}', ''],
]

const watched = (markup: string) => markup.replaceAll('user().name', 'who()')

for (const [backend, compile] of backends) {
  describe(`content waits for its owner (${backend})`, () => {
    for (const mode of ['mount', 'hydrate'] as const) {
      for (const [label, markup, none] of SHAPES) {
        it(`${mode} · ${label}: signing out neither throws nor runs the content`, async () => {
          const user = signal<User | null>({ name: 'Ann', admin: true })
          const doomed: string[] = []
          const src = `${PARTS}const App = () => <div>${watched(markup)}</div>`
          const host = await start(compile, src, { user, other: signal(0), doomed }, mode)
          const full = page(host)
          expect(errorsOf(() => user.set(null))).toEqual([])
          expect(page(host)).toBe(`<div>${none}</div>`)
          // and back, so content that a flip built is covered as well
          expect(errorsOf(() => user.set({ name: 'Ann', admin: true }))).toEqual([])
          expect(page(host)).toBe(full)
          expect(errorsOf(() => user.set(null))).toEqual([])
          expect(page(host)).toBe(`<div>${none}</div>`)
          expect(doomed).toEqual([])
        })
      }

      for (const [label, content, nothing] of GUARDED) {
        // Two elements beside each other are no element of their own: the accessor is then a child, not a slot.
        for (const [where, open_, close] of [['in an element', '<div>', '</div>'], ['in a fragment', '<><hr/>', '</>']] as const) {
          it(`${mode} · ${label}, ${where}, that is not there at first`, async () => {
            const user = signal<User | null>(null)
            const doomed: string[] = []
            const src = `${PARTS}const App = () => ${open_}${watched(guard('has()', nothing, content))}${close}`
            const host = await start(compile, src, { user, other: signal(0), doomed }, mode)
            const empty = page(host)
            for (let i = 0; i < 2; i++) {
              expect(errorsOf(() => user.set({ name: 'Ann', admin: true }))).toEqual([])
              expect(page(host)).not.toBe(empty)
              expect(errorsOf(() => user.set(null))).toEqual([])
              expect(page(host)).toBe(empty)
            }
            expect(doomed).toEqual([])
          })
        }
      }

      for (const [label, markup, none] of MID_FLUSH) {
        it(`${mode} · ${label}: an effect signs out in the middle of a flush`, async () => {
          const [user, other] = [signal<User | null>({ name: 'Ann', admin: true }), signal(0)]
          const doomed: string[] = []
          const src = `${PARTS}const App = () => <div><Clear/>${watched(markup)}</div>`
          const host = await start(compile, src, { user, other, doomed }, mode)
          expect(errorsOf(() => batch(() => other.set(1)))).toEqual([])
          expect(page(host)).toBe(`<div>${none}</div>`)
          expect(doomed).toEqual([])
        })
      }

      for (const slot of ['{steady()}', '{() => steady()}']) {
        it(`${mode} · ${slot}: a component that replaced another one belongs to the same boundary`, async () => {
          const [user, other] = [signal<User | null>({ name: 'Ann', admin: true }), signal(0)]
          const doomed: string[] = []
          const src = `${PARTS}const App = () => <div>${show('has', `<b>${slot}</b>`)}</div>`
          const host = await start(compile, src, { user, other, doomed }, mode)
          other.set(1)
          expect(errorsOf(() => user.set(null))).toEqual([])
          expect(page(host)).toBe(`<div>${NONE}</div>`)
          expect(doomed).toEqual([])
        })
      }

      // A Portal renders in the browser only.
      for (const when of mode === 'mount' ? ['has', plain] : []) {
        it(`${mode} · a Portal, below ${when}: its content is gone, and did not run`, async () => {
          const user = signal<User | null>({ name: 'Ann', admin: true })
          const [doomed, target] = [[] as string[], document.createElement('aside')]
          document.body.append(target)
          const src = `${PARTS}const App = () => <div>${show(when, '<Portal target={target}><p>{who()}</p><Eff/></Portal>')}</div>`
          const host = await start(compile, src, { user, other: signal(0), doomed, target }, mode)
          expect(target.textContent).toBe('Anne')
          expect(errorsOf(() => user.set(null))).toEqual([])
          expect(page(host)).toBe(`<div>${NONE}</div>`)
          expect(target.textContent).toBe('')
          expect(doomed).toEqual([])
        })
      }

      it(`${mode} · a change that keeps the content updates it once`, async () => {
        const user = signal<User | null>({ name: 'Ann', admin: true })
        const seen: string[] = []
        const src = `${PARTS}const App = () => <div>${show('has', '<p>{see(user().name)}</p>')}</div>`
        const see = (v: string) => {
          seen.push(v)

          return v
        }
        const host = await start(compile, src, { user, other: signal(0), doomed: [], see }, mode)
        const element = host.querySelector('p')
        seen.length = 0
        user.set({ name: 'Bob', admin: false })
        expect(seen).toEqual(['Bob'])
        expect(host.querySelector('p')).toBe(element)
        expect(page(host)).toBe('<div><p>Bob</p></div>')
      })

      it(`${mode} · an effect that measures the page sees what the content before it wrote`, async () => {
        const n = signal(1)
        const measured: string[] = []
        const src = `const big = computed(() => n() > 0)
const Meter = () => { onMount(() => { effect(() => { n(); measured.push(document.querySelector('p')?.textContent) }) }); return null }
const App = () => <div><Show when={big}><p>{'value ' + n()}</p></Show><Meter/></div>`
        await start(compile, src, { n, measured }, mode)
        measured.length = 0
        n.set(2)
        n.set(3)
        expect(measured).toEqual(['value 2', 'value 3'])
      })
    }
  })
}

/**
 * What a source declares itself it hands out with `??=`: the client's copy is
 * evaluated first, the one that renders on the server after it.
 *
 * `{price().toFixed(2)}` is a direct binding when the signal is declared in the
 * same file (`_bindDirect`): it subscribes without an effect around it.
 */
const METHOD: [string, string][] = [
  ['accessor', show('() => price() !== null', '<p>{price().toFixed(2)}</p>')],
  ['computed', show('priced', '<p>{price().toFixed(2)}</p>')],
  ['ternary on the signal', '{price() !== null ? <p>{price().toFixed(2)}</p> : <i>none</i>}'],
  ['ternary on a computed', '{priced() ? <p>{price().toFixed(2)}</p> : <i>none</i>}'],
  ['a computed read in the content', show('priced', '<p>{twice().toFixed(2)}</p>')],
]

/**
 * Content that is mounted after the page: it belongs to the boundary it was started under.
 * JSX that the module or a handler makes waits for its mount when it reads nothing but signals
 * of its own file, like `user` here. With anything else it is built where it stands (see below).
 */
const LATER_PARTS = `import { signal } from '@pyreon/reactivity'
const user = signal(person('Ann'))
const has = computed(() => user().isIn)
const late = signal('text')
const els = signal([])
const Card = () => <p>{user() + ''}</p>
const made = <p>{user() + ''}</p>
const Later = async () => { await 0; return <p>{user() + ''}</p> }
const Chunk = lazy(() => new Promise((done) => setTimeout(() => done({ default: Card }))))
const Outer = () => <section><Later/></section>
`

const LATER: [string, string, string][] = [
  ['an async component', '<Later/>', ''],
  ['an async component in a component', '<Outer/>', ''],
  ['a lazy component', '<Suspense fallback={<i>w</i>}><Chunk/></Suspense>', ''],
  ['a text that becomes JSX', '<b>{late()}</b>', "late.set(<p>{user() + ''}</p>)"],
  ['a text that becomes other JSX', '<b>{late()}</b>', "late.set(<p>1</p>); late.set(<p>{user() + ''}</p>)"],
  ['a row that is an element', '<ul><For each={els} by={(x) => x.id}>{(x) => x.el}</For></ul>', "els.set([{ id: 1, el: <p>{user() + ''}</p> }])"],
  ['JSX that the module holds', '<b>{made}</b>', ''],
  ['a text that becomes a component', '<b>{late()}</b>', 'late.set(<Card/>)'],
]

for (const [backend, compile] of backends) {
  describe(`content that has no effect of its own around it (${backend})`, () => {
    for (const mode of ['mount', 'hydrate'] as const) {
      for (const [label, markup] of METHOD) {
        for (const how of ['set', 'batch'] as const) {
          it(`${mode}, ${how} · {price().toFixed(2)} below ${label}`, async () => {
            const made: { price?: ReturnType<typeof signal<number | null>> } = {}
            const src = `const price = signal(1.5)
const priced = computed(() => price() !== null)
const twice = computed(() => price())
made.price ??= price
const App = () => <div>${markup}</div>`
            expect(compile(src, false)).toContain('_bindDirect(')
            const host = await start(compile, src, { made }, mode)
            const write = (v: number | null) =>
              errorsOf(() => (how === 'set' ? made.price!.set(v) : batch(() => made.price!.set(v))))
            expect(page(host)).toBe('<div><p>1.50</p></div>')
            for (const [v, want] of [[2, '<p>2.00</p>'], [null, NONE], [3, '<p>3.00</p>'], [null, NONE]] as const) {
              expect(write(v)).toEqual([])
              expect(page(host)).toBe(`<div>${want}</div>`)
            }
          })
        }
      }

      for (const [label, markup, act] of LATER) {
        for (const when of ['has', '() => user().isIn']) {
          it(`${mode} · ${label}, below ${when}`, async () => {
            const doomed: string[] = []
            const person = (name: string) => ({ isIn: true, toString: () => name })
            const nobody = { isIn: false, toString: () => (doomed.push('content'), '') }
            const later: { run?: () => void; sign?: (user: object) => void } = {}
            const src = `${LATER_PARTS}
later.sign ??= (next) => { user.set(next) }
later.run ??= () => { ${act} }
const App = () => <div>${show(when, markup)}</div>`
            const host = await start(compile, src, { person, later }, mode)
            await new Promise((done) => setTimeout(done, 5))
            expect(errorsOf(later.run!)).toEqual([])
            expect(page(host)).toContain('<p>Ann</p>')
            expect(errorsOf(() => later.sign!(person('Bob')))).toEqual([])
            // A condition that reads `user` itself builds its content again.
            await new Promise((done) => setTimeout(done, 5))
            expect(page(host)).toContain('<p>Bob</p>')
            expect(errorsOf(() => later.sign!(nobody))).toEqual([])
            expect(page(host)).toBe(`<div>${NONE}</div>`)
            expect(doomed).toEqual([])
          })
        }
      }

      // As in 0.59: its binding is made in the handler, so it belongs to no boundary.
      it.each([
        ['an unknown call', '{() => who()}'],
        ['a value that can change', '{held().name}'],
      ])(`${mode} · JSX that a handler makes, with %s: runs once more, and the page is right`, async (_what, content) => {
        const user = signal<User | null>({ name: 'Ann', admin: true })
        const [doomed, later] = [[] as string[], {} as { run?: () => void }]
        const src = `${PARTS}
const late = signal('text')
const held = computed(() => ({ get name() { return who() } }))
later.run ??= () => { late.set(<p>${content}</p>) }
const App = () => <div>${show('has', '<b>{late()}</b>')}</div>`
        const host = await start(compile, src, { user, other: signal(0), doomed, later }, mode)
        later.run!()
        expect(page(host)).toContain('<p>Ann</p>')
        expect(errorsOf(() => user.set(null))).toEqual([])
        expect(page(host)).toBe(`<div>${NONE}</div>`)
        expect(doomed).toEqual(['content'])
      })

      for (const how of ['set', 'batch'] as const) {
        it(`${mode}, ${how} · the condition runs between two writes of what it reads`, async () => {
          const made: { price?: ReturnType<typeof signal<number | null>> } = {}
          const step = signal(0)
          const src = `const price = signal(1.5)
const priced = computed(() => price() !== null)
made.price ??= price
const First = () => { effect(() => { if (step() > 0) price.set(2) }); return null }
const Second = () => { effect(() => { if (step() > 0) price.set(null) }); return null }
const App = () => <div><First/>${show('() => step() >= 0 && priced()', '<p>{see(price()).toFixed(2)}</p>')}<Second/></div>`
          const seen: (number | null)[] = []
          const see = (v: number | null) => {
            seen.push(v)

            return v
          }
          const host = await start(compile, src, { made, step, see }, mode)
          expect(page(host)).toBe('<div><p>1.50</p></div>')
          seen.length = 0
          expect(errorsOf(() => (how === 'set' ? step.set(1) : batch(() => step.set(1))))).toEqual([])
          expect(page(host)).toBe(`<div>${NONE}</div>`)
          // The error of a run for `null` would be dropped, so the run itself is watched.
          expect(seen).toEqual([])
        })
      }

      it(`${mode} · 200 rows that each place the next one: every row is updated`, async () => {
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
        const offset = Array.from({ length: 201 }, (_, i) => signal(20 * i))
        const src = `const rows = Array.from({ length: 200 }, (_, i) => i)
const Placed = (p) => {
  effect(() => { offset[p.i + 1].set(offset[p.i]() + 20) })
  return <b>{() => offset[p.i]()}</b>
}
const Row = (p) => {
  const placed = computed(() => offset[p.i]() >= 0)
  return <li><Show when={() => placed()}><Placed i={p.i}/></Show></li>
}
const App = () => <ul><For each={() => rows} by={(i) => i}>{(i) => <Row i={i}/>}</For></ul>`
        const host = await start(compile, src, { offset }, mode)
        for (const [start, write] of [[5, () => offset[0]!.set(5)], [7, () => batch(() => offset[0]!.set(7))]] as const) {
          expect(errorsOf(write)).toEqual([])
          expect([...host.querySelectorAll('b')].map((b) => Number(b.textContent))).toEqual(
            Array.from({ length: 200 }, (_, i) => start + 20 * i),
          )
        }
        expect(warn).not.toHaveBeenCalled()
      })

      it(`${mode} · 1,500 rows that each place the next one and change a branch: every row is updated`, async () => {
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
        const offset = Array.from({ length: 1501 }, (_, i) => signal(20 * i))
        const src = `const rows = Array.from({ length: 1500 }, (_, i) => i)
const Placed = (p) => {
  effect(() => { offset[p.i + 1].set(offset[p.i]() + 20) })
  return <b>{() => offset[p.i]() % 2 ? <i>{() => offset[p.i]()}</i> : <u>{() => offset[p.i]()}</u>}</b>
}
const Row = (p) => {
  const placed = computed(() => offset[p.i]() >= 0)
  return <li><Show when={() => placed()}><Placed i={p.i}/></Show></li>
}
const App = () => <ul><For each={() => rows} by={(i) => i}>{(i) => <Row i={i}/>}</For></ul>`
        const host = await start(compile, src, { offset }, mode)
        expect(errorsOf(() => offset[0]!.set(5))).toEqual([])
        expect([...host.querySelectorAll('i')].map((i) => Number(i.textContent))).toEqual(
          Array.from({ length: 1500 }, (_, i) => 5 + 20 * i),
        )
        expect(host.querySelector('u')).toBe(null)
        expect(warn).not.toHaveBeenCalled()
      })

      it(`${mode} · 100 rows that write what their list is computed from: every row is updated`, async () => {
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
        const zoom = signal(1)
        const rows = signal(Array.from({ length: 100 }, (_, id) => ({ id, h: 1 })))
        const src = `const visible = computed(() => rows().filter((r) => r.h > 0))
const Row = (p) => {
  effect(() => { const z = zoom(); if (z > 1) rows.update((l) => l.map((r) => (r.id === p.id ? { ...r, h: z } : r))) })
  return <li>{'z' + zoom()}</li>
}
const App = () => <ul><For each={() => visible()} by={(r) => r.id}>{(r) => <Row id={r.id}/>}</For></ul>`
        const host = await start(compile, src, { zoom, rows }, mode)
        expect(errorsOf(() => zoom.set(2))).toEqual([])
        expect(page(host)).toBe(`<ul>${'<li>z2</li>'.repeat(100)}</ul>`)
        expect(rows().every((r) => r.h === 2)).toBe(true)
        expect(warn).not.toHaveBeenCalled()
      })
    }
  })
}

/**
 * The first content of a text slot fails to mount: the slot is still there, so the
 * writer gets the error, and the next value is mounted.
 */
const FAILING: [label: string, content: string, shown: string][] = [
  ['an element', '<p>{user().name}</p>', '<p>Ann</p>'],
  ['an element with a key', '<p key="a">{user().name}</p>', '<p>Ann</p>'],
  ['an element with a spread', '<p {...rest}>{user().name}</p>', '<p id="r">Ann</p>'],
  ['a spread and an attribute', '<p {...rest} title={user().name}>x</p>', '<p id="r" title="Ann">x</p>'],
  ['a fragment', '<>{user().name}<b>x</b></>', 'Ann<b>x</b>'],
  ['a component', '<Name/>', '<p>Ann</p>'],
  ['a component in an element', '<p><Name/></p>', '<p><p>Ann</p></p>'],
]

/** The JSX as written, without the compiler. */
const written: Backend = (source) =>
  source.replace(/\{((?:user|view)\(\)[^}]*)\}/g, '{() => $1}').replace(/title=\{\(\) => /g, 'title={')

for (const [backend, compile] of [...backends, ['h()', written] as [string, Backend]]) {
  describe(`content of a text slot that fails to mount (${backend})`, () => {
    for (const mode of ['mount', 'hydrate'] as const) {
      it.each(FAILING)(`${mode} · %s`, async (_, content, shown) => {
        const [ready, user] = [signal(false), signal<{ name: string } | null>(null)]
        const src = `const rest = { id: 'r' }
const Name = () => <p>{user().name}</p>
const view = computed(() => ready() ? ${content} : 'Loading')
const App = () => <main>{view()}</main>`
        const host = await start(compile, src, { ready, user }, mode)
        expect(page(host)).toBe('<main>Loading</main>')
        expect(errorsOf(() => ready.set(true)).join()).toMatch(/null/)
        expect(errorsOf(() => ready.set(false))).toEqual([])
        expect(page(host)).toBe('<main>Loading</main>')
        user.set({ name: 'Ann' })
        expect(errorsOf(() => ready.set(true))).toEqual([])
        expect(page(host)).toBe(`<main>${shown}</main>`)
      })
    }
  })
}

/**
 * Random pages: guards nested in guards, each making some reads safe that would
 * throw without it. After every write the page must be the one a fresh mount
 * shows, and nothing may be thrown or reported.
 *
 * While coverage is measured, one takes 2 s on a laptop and took 24 s on a machine of GitHub's.
 */
describe('random pages', { timeout: 120_000 }, () => {
  // A guard, and the reads it makes safe.
  const GUARDS: [string, string[]][] = [
    ['cur()', ['cur().n', 'find().n', 'items().find((x) => x.id === id()).n']],
    ['find()', ['cur().n', 'find().n']],
    ['has()', ['id().toFixed()']],
    ['id() !== null', ['id().toFixed()']],
    ['many()', ['items()[1].n']],
    ['items().length > 1', ['items()[1].n']],
    ['name() !== "-"', ['find().n', 'cur().n']],
  ]
  const ALWAYS = ['name()', 'id()', 'items().length', 'cur()?.n']
  // Declared in the source, so a method call on one is a direct binding.
  const DATA = `
const id = signal(from.id)
const items = signal(from.items)
from.made ??= { id, items }
const find = () => items().find((x) => x.id === id()) ?? null
const cur = computed(find)
const has = computed(() => id() !== null)
const many = computed(() => items().length > 1)
const name = computed(() => find()?.n ?? '-')
`

  function random(seed: number) {
    let a = seed * 7919 + 1
    const next = () => {
      a = (a + 0x6d2b79f5) | 0
      let t = Math.imul(a ^ (a >>> 15), 1 | a)
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t

      return ((t ^ (t >>> 14)) >>> 0) / 4294967296
    }

    return { chance: (p: number) => next() < p, pick: <T,>(from: T[]) => from[Math.floor(next() * from.length)] as T }
  }

  function content({ chance, pick }: ReturnType<typeof random>, depth: number, safe: string[]): string {
    const leaf = () => {
      const read = safe.length > 0 && chance(0.7) ? pick(safe) : pick(ALWAYS)

      return chance(0.8) ? `<i>{${read}}</i>` : `<i title={String(${read})}>t</i>`
    }
    const parts = [leaf()]
    for (let i = 0; i < 2 && depth > 0; i++) {
      const [guard, reads] = pick(GUARDS)
      const yes = `<div>${content({ chance, pick }, depth - 1, [...safe, ...reads])}</div>`
      // The fallbacks read nothing: one that is shown a second time does not
      // update any more (#5433). The other branch of a ternary is built anew.
      parts.push(
        pick([
          `<Show when={() => ${guard}} fallback={<s>-</s>}>${yes}</Show>`,
          `<Switch fallback={<s>-</s>}><Match when={() => ${guard}}>${yes}</Match></Switch>`,
          `{${guard} ? ${yes} : <s>${leaf()}</s>}`,
          `<For each={items} by={(x) => x.id}>{(x) => <b>{x.n}${leaf()}</b>}</For>`,
        ]),
      )
    }
    parts.push(leaf())

    return parts.join('')
  }

  const row = (id: number, n: string) => ({ id, n })
  // One name per id: a keyed row keeps the item it was made with.
  const LISTS = [[row(1, 'a'), row(2, 'b'), row(3, 'c')], [row(3, 'c'), row(2, 'b')], [row(2, 'b')], []]

  for (const [backend, compile] of backends) {
    for (const mode of ['mount', 'hydrate'] as const) {
      it(`${backend}, ${mode}: the page is the one a fresh mount shows, after every write`, async () => {
        for (let seed = 0; seed < 60; seed++) {
          const r = random(seed)
          const src = `${DATA}const App = () => <div>${content(r, 3, [])}</div>`
          type Data = { id: number | null; items: (typeof LISTS)[number] }
          type Made = { id: ReturnType<typeof signal<Data['id']>>; items: ReturnType<typeof signal<Data['items']>> }
          const from: Data & { made?: Made } = { id: 1, items: LISTS[0]! }
          const host = await start(compile, src, { from }, mode)
          const { id, items } = from.made!
          for (let step = 0; step < 6; step++) {
            const [list, to, both] = [r.pick(LISTS), r.pick([null, 1, 2, 3]), r.chance(0.4)]
            const errors = errorsOf(() =>
              batch(() => {
                if (both || step % 2 === 0) items.set(list)
                if (both || step % 2 === 1) id.set(to)
              }),
            )
            const at = `seed ${seed}, step ${step}: ${src}`
            expect(errors, at).toEqual([])
            const fresh = await start(compile, src, { from: { id: id(), items: items() } }, 'mount')
            expect(page(host), at).toBe(page(fresh))
            open.pop()!()
            fresh.remove()
          }
          open.pop()!()
          host.remove()
        }
      })
    }
  }
})
