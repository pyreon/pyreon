/**
 * The rows of a keyed `.map()` at hydration: the server writes their keys, as it does for a
 * `<For>`, and the browser takes each row over by its key. The elements of the server stay,
 * also in another order, with a new row or with one that is gone; only a row that the server
 * did not send is made. Typed text, focus and selection: `hydrate-keyed-map.browser.test.tsx`.
 */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import * as core from '@pyreon/core'
import { signal } from '@pyreon/reactivity'
import { renderToStream, renderToString } from '@pyreon/runtime-server'
import { query } from '@pyreon/test-utils'
import { afterEach, describe, expect, it } from 'vitest'
import { hydrateRoot, mount, onHydrationMismatch } from '../index'
import { backends, evalApp, type Scope, type Target } from './_compiled-app'
import html from './fixtures/keyed-map.json'

type VNodeChild = core.VNodeChild

const { For, h } = core

type Key = string | number | object

interface Row {
  id: Key
  text: string
}

type Rows = () => Row[]

const ROW = '<li key={row.id} class="row"><input /><b>{row.text}</b><button onClick={() => clicked(row.text)}>x</button></li>'
const MAP = `rows().map((row) => ${ROW})`

const PARTS = `
const List = (props) => <ul>{props.items}</ul>
const Box = (props) => <section>{props.children}</section>
const One = (props) => <li class="row"><input /><b>{props.row.text}</b><button onClick={() => clicked(props.row.text)}>x</button></li>
const Two = (props) => <><li class="row"><input /><b>{props.row.text}</b><button onClick={() => clicked(props.row.text)}>x</button></li><li class="more">{props.row.text}</li></>
`

const PLACES: [what: string, app: string][] = [
  ['the only child', `() => <ul>{${MAP}}</ul>`],
  ['between other children', `() => <ul><li>first</li>{${MAP}}<li>last</li></ul>`],
  ['two lists side by side', `() => <ul>{${MAP}}{rows().map((row) => <li key={row.id} class="more">{row.text}</li>)}</ul>`],
  ['the whole page', `() => () => ${MAP}`],
  ['given as a function', `() => <ul>{() => ${MAP}}</ul>`],
  ['with a condition', `() => <ul>{rows().length > 0 && ${MAP}}</ul>`],
  ['one arm of a condition', `() => <ul>{rows().length > 0 ? ${MAP} : <li>none</li>}</ul>`],
  ['in a prop', `() => <List items={${MAP}} />`],
  ['in the content of a component', `() => <Box>{${MAP}}</Box>`],
  ['a callback with a body', `() => <ul>{rows().map((row) => { const id = row.id; return ${ROW.replace('row.id', 'id')} })}</ul>`],
  ['component rows', '() => <ul>{rows().map((row) => <One key={row.id} row={row} />)}</ul>'],
  ['rows of two elements', '() => <ul>{rows().map((row) => <Two key={row.id} row={row} />)}</ul>'],
  ['some rows of two elements', '() => <ul>{rows().map((row) => row.id === 2 ? <Two key={row.id} row={row} /> : <One key={row.id} row={row} />)}</ul>'],
  ['rows that show nothing between them', `() => <ul>{rows().flatMap((row) => [null, ${ROW}, false])}</ul>`],
]

const inJsx = (rows: Rows, clicked: (text: string) => void): (() => unknown) => {
  const row = (r: Row) =>
    h('li', { key: r.id as string, class: 'row' }, h('input', null), h('b', null, r.text), h('button', { onClick: () => clicked(r.text) }, 'x'))

  return () => h('ul', null, () => rows().map(row))
}

/** mulberry32 */
const randomFrom =
  (seed: number) =>
  (n: number): number => {
    seed = (seed + 0x6d2b79f5) | 0
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t

    return ((t ^ (t >>> 14)) >>> 0) % n
  }

const open: (() => void)[] = []

afterEach(() => {
  for (const close of open.splice(0).toReversed()) close()
})

const toRow = (id: Key): Row => ({ id, text: `row ${String(id)}` })
const texts = (page: Element): (string | null)[] => [...page.querySelectorAll('.row b')].map((b) => b.textContent)

/** Every way to write a page: `make` gives the component `App` for one side. */
type Make = (side: Target, scope: { rows: Rows; clicked: (text: string) => void }) => () => unknown

async function visit(make: Make, sent: Row[], now: Row[], change = (server: string): string => server, by: Target = 'templates') {
  const clicks: string[] = []
  const clicked = (text: string): void => void clicks.push(text)
  const page = document.createElement('div')
  document.body.append(page)
  page.innerHTML = change(await renderToString(h(make(by, { rows: () => sent, clicked }) as core.ComponentFn, null)))
  const before = new Map([...page.querySelectorAll('.row')].map((el) => [el.querySelector('b')?.textContent, el]))
  for (const [text, el] of before) query(el, 'input').value = `in ${text}`
  const rows = signal(now)
  const reports: string[] = []
  const off = onHydrationMismatch(({ type }) => reports.push(type))
  const stop = hydrateRoot(page, h(make('client', { rows, clicked }) as core.ComponentFn, null))
  off()
  open.push(() => page.remove(), stop)

  return {
    page,
    rows,
    clicks,
    reports,
    stop,
    /** The rows that are the server's elements, with what was typed into them. */
    kept: () =>
      [...page.querySelectorAll('.row')].flatMap((el) => {
        const text = el.querySelector('b')?.textContent

        return before.get(text) === el && el.querySelector('input')?.value === `in ${text}` ? [text] : []
      }),
    click: () => {
      for (const button of page.querySelectorAll('button')) button.click()

      return clicks.splice(0)
    },
  }
}

const CHANGES: [what: string, now: number[]][] = [
  ['the same rows', [1, 2, 3, 4]],
  ['another order', [3, 1, 4, 2]],
  ['the order turned round', [4, 3, 2, 1]],
  ['one row more at the end', [1, 2, 3, 4, 5]],
  ['one row more between them', [1, 2, 5, 3, 4]],
  ['one row more in front', [5, 1, 2, 3, 4]],
  ['one row less at the end', [1, 2, 3]],
  ['one row less between them', [1, 3, 4]],
  ['one row less in front', [2, 3, 4]],
  ['one row is another one', [1, 2, 5, 4]],
  ['all of it at once', [5, 4, 1, 6]],
  ['one row is left', [3]],
]

const compiled =
  (compile: (typeof backends)[number][1], app: string): Make =>
  (side, scope) =>
    evalApp(compile(`${PARTS}\nconst App = ${app}`, side), scope as unknown as Scope)

const pages: [string, Make][] = [
  ...backends.flatMap(([name, compile]) => PLACES.map(([what, app]): [string, Make] => [`${name}: ${what}`, compiled(compile, app)])),
  ['h()', (_side, { rows, clicked }) => inJsx(rows, clicked)],
]

describe.each(pages)('%s', (_name, make) => {
  it.each(CHANGES)('%s', async (_what, now) => {
    const all = now.map((id) => `row ${id}`)
    const r = await visit(make, [1, 2, 3, 4].map(toRow), now.map(toRow))
    expect(texts(r.page)).toEqual(all)
    expect(r.kept()).toEqual(all.filter((text) => /[1-4]$/.test(text)))
    expect(r.click()).toEqual(all)
    expect(r.reports.length > 0).toBe(String(now) !== '1,2,3,4')

    // From here on it is a list like one that was mounted.
    r.rows.set([7, 4, 3, 1].map(toRow))
    expect(texts(r.page)).toEqual(['row 7', 'row 4', 'row 3', 'row 1'])
    expect(r.kept()).toEqual(['row 4', 'row 3', 'row 1'].filter((text) => all.includes(text)))
    expect(r.click()).toEqual(['row 7', 'row 4', 'row 3', 'row 1'])
    r.rows.set([])
    expect(texts(r.page)).toEqual([])
    r.stop()
    expect(r.page.querySelector('*')).toBeNull()
    expect(r.rows.debug().subscriberCount).toBe(0)
  })

  it('other rows, and none at all', async () => {
    const other = await visit(make, [1, 2].map(toRow), [8, 9].map(toRow))
    expect(texts(other.page)).toEqual(['row 8', 'row 9'])
    expect(other.click()).toEqual(['row 8', 'row 9'])
    for (const [sent, now] of [
      [[1, 2], []],
      [[], [1, 2]],
    ] as [number[], number[]][]) {
      const r = await visit(make, sent.map(toRow), now.map(toRow))
      expect(texts(r.page)).toEqual(now.map((id) => `row ${id}`))
      r.rows.set([3].map(toRow))
      expect(texts(r.page)).toEqual(['row 3'])
    }
  })

  it('is written the same by every renderer', async () => {
    const page = (side: Target) => h(make(side, { rows: () => [1, 2, 3].map(toRow), clicked: () => {} }) as core.ComponentFn, null)
    const text = await renderToString(page('templates'))
    expect(text).toContain('<!--pyreon-for-->')
    // Without templates, a function in the content of a component has a range of its own there.
    const plain = await renderToString(page('server'))
    expect(_name.endsWith('in the content of a component') ? plain.replace(/<!--\/?\$-->/g, '') : plain).toBe(text)
    for (const [side, whole] of [['templates', text], ['server', plain]] as const) {
      expect(await new Response(renderToStream(page(side))).text()).toBe(whole)
    }
    const r = await visit(make, [1, 2, 3].map(toRow), [3, 1].map(toRow), undefined, 'server')
    expect(r.kept()).toEqual(['row 3', 'row 1'])
  })
})

const only = compiled(backends[0]![1], `() => <ul>{${MAP}}</ul>`)

describe.each(backends)('%s: in a table', (_name, compile) => {
  /** Where a parser puts rows that are written straight into a `<table>`, and the comments behind them. */
  const parsed = (server: string): string => server.replace(/(<tr class.*)<\/table>/s, '<tbody>$1</tbody></table>')
  const TR = '<tr key={row.id} class="row"><td><input /><b>{row.text}</b><button onClick={() => clicked(row.text)}>x</button></td></tr>'
  const TRS = `{rows().map((row) => ${TR})}`

  it.each<[string, string, (server: string) => string, boolean]>([
    ['with a <tbody>', `<table><tbody>${TRS}</tbody></table>`, (server) => server, true],
    ['without one', `<table>${TRS}</table>`, parsed, true],
    // A template whose content the parser has moved is not taken over: its rows are right, and new.
    ['without one, behind a caption', `<table><caption>c</caption>${TRS}</table>`, parsed, false],
    ['<For> without one', `<table><For each={rows()} by={(row) => row.id}>{(row) => ${TR}}</For></table>`, parsed, true],
  ])('%s', async (_what, table, change, stays) => {
    const make: Make = (side, scope) => evalApp(compile(`const App = () => ${table}`, side), { ...scope, For } as unknown as Scope)
    for (const now of [[1, 2, 3], [3, 5, 1]]) {
      const r = await visit(make, [1, 2, 3].map(toRow), now.map(toRow), change)
      const all = now.map((id) => `row ${id}`)
      expect(texts(r.page)).toEqual(all)
      expect(r.page.textContent).not.toContain('object')
      expect(r.kept()).toEqual(all.filter((text) => stays && text !== 'row 5'))
      expect(r.click()).toEqual(all)
      r.rows.set([7, 3].map(toRow))
      expect(texts(r.page)).toEqual(['row 7', 'row 3'])
      expect(r.kept()).toEqual(stays ? ['row 3'] : [])
      r.rows.set([])
      expect(r.page.querySelector('tr')).toBeNull()
    }
  })
})

describe.each(backends)('%s: the server saw keys, the browser does not', (_name, compile) => {
  const inside = '<input /><b>{row.text}</b><button onClick={() => clicked(row.text)}>x</button>'

  it.each([
    ['a key in a spread', `<ul>{rows().map((row) => <li {...{ key: row.id, class: 'row' }}>${inside}</li>)}</ul>`],
    ['between other children', `<ul><li>a</li>{rows().map((row) => <li {...{ key: row.id, class: 'row' }}>${inside}</li>)}<li>z</li></ul>`],
  ])('%s: the rows are walked by position', async (_what, list) => {
    const make = compiled(compile, `() => ${list}`)
    let server = ''
    const r = await visit(make, [1, 2, 3].map(toRow), [1, 2, 3].map(toRow), (text) => (server = text))
    expect(server).toContain('<!--pyreon-for-->')
    expect(r.page.innerHTML).not.toContain('pyreon-for')
    expect(r.kept()).toEqual(['row 1', 'row 2', 'row 3'])
    expect(r.reports).toEqual([])
    expect(r.click()).toEqual(['row 1', 'row 2', 'row 3'])
    r.rows.set([3, 4].map(toRow))
    expect(texts(r.page)).toEqual(['row 3', 'row 4'])
    expect(r.click()).toEqual(['row 3', 'row 4'])
    const none = await visit(make, [1, 2].map(toRow), [])
    expect(texts(none.page)).toEqual([])
  })
})

describe.each(backends)('%s: a <For> among the values of an accessor', (_name, compile) => {
  const LIST = `<For each={rows()} by={(row) => row.id}>{(row) => ${ROW}}</For>`

  it.each([
    ['behind an element that only the browser has', `<section>{() => [isHere && <h2>Hi</h2>, ${LIST}]}</section>`, ['tag']],
    ['in the content of a component', `<Page>${LIST}<p>end</p></Page>`, []],
    ['behind `true`', `<section>{() => [isOpen || <p>closed</p>, ${LIST}]}</section>`, []],
    ['behind a <For> that has no rows', `<section>{() => [<For each={[]} by={(row) => row.id}>{(row) => <p>{row.text}</p>}</For>, ${LIST}]}</section>`, []],
  ])('%s: its rows stay', async (_what, page, reports) => {
    const source = `
      const Page = (props) => <section>{() => [props.title && <h2>{props.title}</h2>, props.children]}</section>
      const App = () => ${page}`
    const make: Make = (side, scope) => evalApp(compile(source, side), { ...scope, For, isHere: side === 'client', isOpen: true } as unknown as Scope)
    const r = await visit(make, [1, 2, 3].map(toRow), [1, 2, 3].map(toRow))
    expect(texts(r.page)).toEqual(['row 1', 'row 2', 'row 3'])
    expect(r.kept()).toEqual(['row 1', 'row 2', 'row 3'])
    expect(r.reports).toEqual(reports)
    expect(r.click()).toEqual(['row 1', 'row 2', 'row 3'])
  })
})

describe.each(backends)('%s: a page that is the same on both sides', (_name, compile) => {
  const LIST = `<For each={rows()} by={(row) => row.id}>{(row) => ${ROW}}</For>`
  const Comp = (): VNodeChild => h('p', null, 'c')

  /** The page is that of a mount at once and after a change, and nothing is reported. */
  async function agrees(values: string, wrap = (value: string): string => `<ul>${value}</ul>`): Promise<void> {
    const app = `const App = () => ${wrap(`{() => [${values}]}`)}`
    const make: Make = (side, scope) => evalApp(compile(app, side), { ...scope, For, Comp } as unknown as Scope)
    const r = await visit(make, [1, 2, 3].map(toRow), [1, 2, 3].map(toRow))
    const fresh = document.createElement('div')
    open.push(mount(h(make('client', { rows: r.rows, clicked: () => {} }) as core.ComponentFn, null), fresh))
    const shown = (page: Element): string => page.innerHTML.replace(/<!--.*?-->/g, '')
    expect(shown(r.page), app).toBe(shown(fresh))
    expect(r.reports, app).toEqual([])
    r.rows.set([3, 4].map(toRow))
    expect(shown(r.page), app).toBe(shown(fresh))
  }

  it('a <For> before a row with a key: its marks are not those of the values', async () => {
    await agrees(`${LIST}, <li key="end">end</li>`)
    await agrees(`${LIST}, <li key="end">end</li>`, (value) => `<ul><li>a</li>${value}<li>z</li></ul>`)
  })

  it('two rows with a key, of which the browser knows one', async () => {
    await agrees(`<li key="a">a</li>, <li {...{ key: 'b' }}>b</li>`)
  })

  it('any two values, with and without a key', async () => {
    const values = (at: number): string[] => [
      `<li key="k${at}">k</li>`,
      `<li {...{ key: 's${at}' }}>s</li>`,
      '<li>n</li>',
      `<Comp key="c${at}" />`,
      '<Comp />',
      LIST,
      `<For key="f${at}" each={rows()} by={(row) => row.id}>{(row) => <i>{row.text}</i>}</For>`,
      `<><li key="x">x</li></>`,
      `[<li key="y">y</li>]`,
      'null',
    ]
    for (const first of values(1)) for (const second of values(2)) await agrees(`${first}, ${second}`)
  })
})

it('a <select>: each <option> that was sent stays', async () => {
  for (const [, compile] of backends) {
    const make = compiled(compile, '() => <select>{rows().map((row) => <option key={row.id} class="row" value={row.id}>{row.text}</option>)}</select>')
    const page = document.createElement('div')
    page.innerHTML = await renderToString(h(make('templates', { rows: () => [1, 2, 3].map(toRow), clicked: () => {} }) as core.ComponentFn, null))
    const sent = [...page.querySelectorAll('option')]
    const rows = signal([3, 5, 1].map(toRow))
    open.push(hydrateRoot(page, h(make('client', { rows, clicked: () => {} }) as core.ComponentFn, null)))
    expect([...page.querySelectorAll('option')].map((el) => sent.indexOf(el))).toEqual([2, -1, 0])
    rows.set([1].map(toRow))
    expect([...page.querySelectorAll('option')]).toEqual([sent[0]])
  }
})

describe('any two lists: the rows of both are the same elements, the others are new', () => {
  // A test for each page: together they take longer than one test may on a slow machine.
  it.each(pages.map(([name, make], at) => [name, make, at] as const))('%s', async (_name, make, at) => {
    const random = randomFrom(5533 + at)
    const list = (): number[] => {
      const left = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]

      return Array.from({ length: random(9) }, () => left.splice(random(left.length), 1)[0] as number)
    }
    for (let i = 0; i < 25; i++) {
      const [sent, other, later] = [list(), list(), list()] as [number[], number[], number[]]
      const now = i % 5 === 0 ? sent : other
      const r = await visit(make, sent.map(toRow), now.map(toRow))
      const what = JSON.stringify([sent, now, later])
      expect(texts(r.page), what).toEqual(now.map((id) => `row ${id}`))
      if (now === sent) expect(r.reports, what).toEqual([])
      expect(r.kept(), what).toEqual(now.filter((id) => sent.includes(id)).map((id) => `row ${id}`))
      r.rows.set(later.map(toRow))
      expect(texts(r.page), what).toEqual(later.map((id) => `row ${id}`))
      r.stop()
      expect(r.page.querySelector('*'), what).toBeNull()
    }
  })
})

describe('keys', () => {
  const HOSTILE = '--><script>x</script><!--'

  it.each<[string, Key[]]>([
    ['that would end the comment', ['-->', HOSTILE, '--!>', '->', '-', '!', '<!--']],
    ['with a space', ['a b', 'a', 'b', ' ', '  ']],
    ['that are empty', ['']],
    ['of which one is empty', ['a', '', 'b']],
    ['with signs of an address', ['%', '%20', '50%', '&amp;', '"', "'", '?a=b#c']],
    ['like the marks of the server', ['k:1', 'pyreon-for', '/pyreon-for', '/pyreon-for:1', '$', '/$']],
    ['that are numbers', [0, -1, 1.5, 1e21, Number.NaN]],
    ['in other scripts', ['é', '東京', '👩‍👩‍👧', '\u2028', '\0', '\n']],
    ['of any length', ['x'.repeat(50_000), '-'.repeat(20_000)]],
  ])('%s: every row is found', async (_what, keys) => {
    const sent = keys.map((id, i) => ({ id, text: `row ${i}` }))
    const r = await visit(only, sent, sent.toReversed())
    expect(r.page.querySelectorAll('.row')).toHaveLength(keys.length)
    expect(r.page.querySelector('script')).toBeNull()
    expect(r.page.children).toHaveLength(1)
    expect(r.kept()).toEqual(sent.map((row) => row.text).toReversed())
  })

  it('a number beside the same number as a text: as it was sent, or new', async () => {
    const sent = [
      { id: 1, text: 'a' },
      { id: '1', text: 'b' },
    ]
    const same = await visit(only, sent, sent)
    expect(same.kept()).toEqual(['a', 'b'])
    const turned = await visit(only, sent, sent.toReversed())
    expect(texts(turned.page)).toEqual(['b', 'a'])
    expect(turned.click()).toEqual(['b', 'a'])
  })

  it('half of a surrogate pair cannot be written: that row is new', async () => {
    const sent = ['a', '\uD800', 'b'].map((id, i) => ({ id, text: `row ${i}` }))
    const r = await visit(only, sent, sent)
    expect(texts(r.page)).toEqual(['row 0', 'row 1', 'row 2'])
    expect(r.kept()).toEqual(['row 0', 'row 2'])
  })

  it.each<[string, unknown]>([
    ['an object', { a: 1 }],
    ['a symbol', Symbol('a')],
    ['a boolean', true],
    ['null', null],
    ['undefined', undefined],
  ])('%s is no text: the list has no keys in the page and is made in the browser', async (_what, key) => {
    const sent = [
      { id: 1, text: 'a' },
      { id: key as Key, text: 'b' },
    ]
    let server = ''
    const r = await visit(only, sent, sent, (text) => (server = text))
    expect(server).not.toContain('pyreon-for')
    expect(texts(r.page)).toEqual(['a', 'b'])
    expect(r.click()).toEqual(['a', 'b'])
    r.rows.set([{ id: 1, text: 'a' }])
    expect(texts(r.page)).toEqual(['a'])
  })
})

describe.each(backends)('%s: lists without keys in the page', (_name, compile) => {
  const server = (app: string, scope: Scope = {}) =>
    renderToString(h(evalApp(compile(`const App = ${app}`, 'templates'), { rows: () => [1, 2].map(toRow), ...scope }) as core.ComponentFn, null))

  it('rows without a key, and a list that is a plain value', async () => {
    expect(await server('() => <ul>{rows().map((row) => <li>{row.text}</li>)}</ul>')).toBe('<ul><li>row 1</li><li>row 2</li></ul>')
    expect(await server('() => { const names = ["a", "b"].map((name) => <li key={name}>{name}</li>); return <ul>{names}</ul> }')).toBe('<ul><li>a</li><li>b</li></ul>')
  })

  it('from an older server: the list is made in the browser', async () => {
    const make = compiled(compile, `() => <ul><li>first</li>{${MAP}}<li>last</li></ul>`)
    const r = await visit(make, [1, 2].map(toRow), [1, 2].map(toRow), (text) => text.replace(/<!--\/?pyreon-for[^>]*-->/g, ''))
    expect(texts(r.page)).toEqual(['row 1', 'row 2'])
    expect([...r.page.querySelectorAll('li')].map((li) => li.textContent)).toEqual(['first', 'row 1x', 'row 2x', 'last'])
    expect(r.click()).toEqual(['row 1', 'row 2'])
    r.rows.set([2, 3].map(toRow))
    expect(texts(r.page)).toEqual(['row 2', 'row 3'])
  })
})

it('a <For> of the same rows is the same HTML', async () => {
  const row = (r: Row) => h('li', { key: r.id as string }, r.text)
  const rows = [1, 'a b', 3].map(toRow)
  const map = await renderToString(h('ul', null, () => rows.map(row)))
  expect(await renderToString(h('ul', null, h(For<Row>, { each: rows, by: (r) => r.id as string, children: row })))).toBe(map)
  expect(map).toBe('<ul><!--pyreon-for--><li>row 1</li><li>row a b</li><li>row 3</li><!--/pyreon-for:1 a%20b 3--></ul>')
})

it('the HTML of the pages for the Chromium test', async () => {
  const source = readFileSync(join(import.meta.dirname, 'fixtures/keyed-map.fixture.tsx'), 'utf8')
  const code = source.replace(/^export /gm, '').replace(/^import .*$/gm, '')
  const pagesOf: Record<string, string> = {}
  for (const name of Object.keys(html)) {
    const sent: string[] = []
    for (const [, compile] of backends) {
      const App = evalApp(compile(`${code}\nconst App = () => <${name} ids={ids} />`, 'templates'), { ids: () => [1, 2, 3, 4] })
      sent.push(await renderToString(h(App as core.ComponentFn, null)))
    }
    expect(new Set(sent).size).toBe(1)
    pagesOf[name] = sent[0] as string
  }
  await expect(`${JSON.stringify(pagesOf, null, 2)}\n`).toMatchFileSnapshot('./fixtures/keyed-map.json')
})
