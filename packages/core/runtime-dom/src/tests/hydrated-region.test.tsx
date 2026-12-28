/**
 * The browser renders something else than the server did in one place of the page:
 * after hydration the page is what a fresh mount renders, the difference is reported,
 * and what stands beside it keeps its elements and texts.
 *
 * Each page is one JSX source, written with `h()` and compiled; `C` says which side
 * renders it. Seeded pages: `hydrate-other-content-fuzz.test.tsx`. In Chromium, with
 * typed text and focus: `hydrated-region.browser.test.tsx`.
 */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { h, onMount } from '@pyreon/core'
import { signal } from '@pyreon/reactivity'
import { _browserSignal } from '@pyreon/reactivity/internal'
import { renderToString } from '@pyreon/runtime-server'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { hydrateRoot, mount, onHydrationMismatch } from '../index'
import { backends, type Compile, evalApp } from './_compiled-app'

const open: (() => void)[] = []

afterEach(() => {
  for (const close of open.splice(0).toReversed()) close()
  vi.restoreAllMocks()
})

const clean = (el: Element): string => el.innerHTML.replace(/<!--.*?-->/g, '')

const settle = async () => {
  for (let i = 0; i < 12; i++) await Promise.resolve()
}

/** Hydrate the page of `source`. `scope`: a new one for each side, so that no signal is shared. */
async function hydrate(compile: Compile, source: string, scope: (client: boolean) => object = () => ({}), edit = (html: string) => html) {
  vi.spyOn(console, 'warn').mockImplementation(() => {})
  vi.spyOn(console, 'error').mockImplementation(() => {})
  const page = (client: boolean, given = scope(client)) =>
    h(evalApp(compile(source, client ? 'client' : 'server'), { ...given, C: client } as never) as never, null)
  const host = document.createElement('div')
  const fresh = document.createElement('div')
  document.body.append(host, fresh)
  host.innerHTML = edit(await renderToString(page(false)))
  const sent = new Map([...host.querySelectorAll('*')].map((el) => [el, el.firstChild]))
  const reports: string[] = []
  const off = onHydrationMismatch(({ actual, expected }) => reports.push(`${actual} -> ${expected}`))
  const given = scope(true)
  const end = hydrateRoot(host, page(true, given))
  const endFresh = mount(page(true), fresh)
  await settle()
  off()
  open.push(() => host.remove(), () => fresh.remove())

  return {
    host,
    given,
    reports,
    fresh: () => clean(fresh),
    page: () => clean(host),
    /** Which elements are still the server's, their first node included. */
    kept: () => [...sent].filter(([el, first]) => host.contains(el) && el.firstChild === first).map(([el]) => el.localName),
    end: () => {
      end()
      endFresh()

      return host.innerHTML
    },
  }
}

const writings: [string, Compile][] = [['h()', (source) => source], ...backends]

/** `place` between two neighbours, each with a control and a text. */
const between = (place: string, before = ''): string =>
  `${before}; const App = () => <main><nav><input type="text" />first</nav>${place}<aside><input type="text" />last</aside></main>`

const NEIGHBOURS = ['nav', 'input', 'aside', 'input']

const list = (row: string, each = '[1, 2, 3]'): string => `<ul><For each={${each}} by={(x) => x}>{(x) => ${row}}</For></ul>`

it('the pinned HTML that Chromium hydrates is what the server writes', async () => {
  const source = readFileSync(join(import.meta.dirname, 'fixtures/hydrated-region.fixture.tsx'), 'utf8').replace(/^export /gm, '')
  for (const [, compile] of writings) {
    const html: Record<string, string> = {}
    for (const page of ['Between', 'Tail', 'Rows', 'Arrives']) {
      html[page] = await renderToString(h(evalApp(compile(`${source}; const App = () => <${page} client={false} />`, 'server'), {}) as never, null))
    }
    await expect(`${JSON.stringify(html, null, 2)}\n`).toMatchFileSnapshot('./fixtures/hydrated-region.json')
  }
})

describe.each(writings)('%s', (name, compile) => {
  it.each<[string, string, string[]]>([
    ['one element becomes several', '{C ? <><b>b</b><i>i</i></> : <b>b</b>}', ['b']],
    ['several become one', '{C ? <b>b</b> : <><b>b</b><i>i</i></>}', ['b']],
    ['the first of several is gone', '{C ? <><i>i</i><u>u</u></> : <><b>b</b><i>i</i><u>u</u></>}', ['i', 'u']],
    ['nothing is left', '{C ? null : <b>b</b>}', []],
    ['an element of another name', '{C ? <i>i</i> : <b>b</b>}', []],
    ['a list where one element was', `{C ? ${list('<li>{x}</li>')} : <b>b</b>}`, []],
    ['one element where a list was', `{C ? <b>b</b> : ${list('<li>{x}</li>')}}`, []],
    ['rows without an element around them', '{C ? <For each={[1, 2]} by={(x) => x}>{(x) => <u>{x}</u>}</For> : <b>b</b>}', []],
    ['an element where rows were', '{C ? <b>b</b> : <For each={[1, 2]} by={(x) => x}>{(x) => <u>{x}</u>}</For>}', []],
    ['an accessor shows another element', '{() => (C ? <i>i</i> : <b>b</b>)}', []],
    ['an accessor shows more', '{() => (C ? <><b>b</b><i>i</i></> : <b>b</b>)}', ['b']],
    ['an accessor shows nothing', '{() => (C ? null : <b>b</b>)}', []],
    ['an accessor shows a text', "{() => (C ? 'text' : <b>b</b>)}", []],
    ['an accessor shows an element for a text', "{() => (C ? <b>b</b> : 'text')}", []],
    ['a component shows another element', '<Part />', []],
    ['a component shows nothing', '<None />', []],
    ['an async component shows another element', '<Late />', []],
    ['an async component shows nothing', '<LateNone />', []],
  ])('%s', async (_what, place, keeps) => {
    const parts = `const Part = () => (C ? <i>i</i> : <b>b</b>); const None = () => (C ? null : <b>b</b>);
      const Late = async () => { await 0; return C ? <i>i</i> : <b>b</b> }; const LateNone = async () => { await 0; return C ? null : <b>b</b> }`
    const r = await hydrate(compile, between(place, parts))
    expect(r.page()).toBe(r.fresh())
    expect(r.reports.length).toBeGreaterThan(0)
    expect(r.kept()).toEqual(expect.arrayContaining([...NEIGHBOURS, ...keeps]))
    expect(r.end()).toBe('')
  })

  it('the last components of an element render less than the server', async () => {
    const parts = `const One = () => (C ? null : <b>b</b>); const Two = () => (C ? <u>u</u> : <><u>u</u><i>i</i></>)`
    for (const tail of ['<One />', '<One /><Two />', '<Two />', '<Two /><One />']) {
      const r = await hydrate(compile, between(`<section><p>p</p>${tail}</section>`, parts))
      expect(r.page()).toBe(r.fresh())
      expect(r.reports.length).toBeGreaterThan(0)
      expect(r.kept()).toEqual(expect.arrayContaining([...NEIGHBOURS, 'section', 'p', ...(tail.includes('Two') ? ['u'] : [])]))
      expect(r.end()).toBe('')
    }
  })

  // The last column: with `h()` the white space of the server stays. It shows nothing.
  it.each<[string, string, string, true?]>([
    ['in front of', '<p>old<b>x</b></p>', '<p><b>x</b></p>'],
    ['behind', '<p><b>x</b>old</p>', '<p><b>x</b></p>'],
    ['between', '<p><b>x</b>old<i>y</i></p>', '<p><b>x</b><i>y</i></p>'],
    ['in front of and between', '<p>a<b>x</b>old<i>y</i></p>', '<p><b>x</b><i>y</i></p>'],
    ['with white space in front of', "<p>{' '}<b>x</b>{v()}</p>", '<p><b>x</b></p>', true],
    ['with white space behind', "<p>{v()}<b>x</b>{' '}</p>", '<p><b>x</b></p>', true],
  ])('only the server has a text, %s the elements', async (_where, server, browser, leavesSpace) => {
    for (const place of [
      `{C ? ${browser} : ${server}}`,
      `<section><For each={[1, 2, 3]} by={(x) => x}>{(x) => (x === 2 && !C ? ${server} : ${browser})}</For></section>`,
    ]) {
      const r = await hydrate(compile, between(place, "const v = () => 'old'"))
      expect(leavesSpace && name === 'h()' ? r.page().replace('> <', '><') : r.page()).toBe(r.fresh())
      expect(r.reports.length).toBeGreaterThan(0)
      expect(r.kept()).toEqual(expect.arrayContaining(NEIGHBOURS))
      expect(r.end()).toBe('')
    }
  })

  it('white space of the server beside the elements is no difference', async () => {
    for (const server of ["<p>{' '}<b>x</b></p>", "<p><b>x</b>{' '}</p>", "<p>{' '}<b>x</b>{' '}</p>"]) {
      const r = await hydrate(compile, between(`{C ? <p><b>x</b></p> : ${server}}`))
      expect(r.page().replaceAll(' ', '')).toBe(r.fresh().replaceAll(' ', ''))
      expect(r.reports).toEqual([])
      expect(r.kept()).toEqual(expect.arrayContaining([...NEIGHBOURS, 'b']))
      expect(r.host.querySelectorAll('p')).toHaveLength(1)
    }
  })

  // The part that fails looked for its `<b>` in vain. That says nothing about the place around it.
  it('behind a component that fails, an element finds its own', async () => {
    const parts = `const Fails = () => <div>{C ? <b>x</b> : <s>s</s>}<i ref={() => { if (C) throw new Error('in a ref') }}>i</i></div>`
    const r = await hydrate(compile, `${parts}; const App = () => <main><Fails /><q>q</q>{C ? null : <u>old</u>}<b id="own">own</b></main>`)
    expect(r.kept()).toEqual(expect.arrayContaining(['main', 'q', 'b']))
    expect(r.host.querySelector('#own')).toBe(r.host.querySelector('main')?.lastElementChild)
    expect(r.host.querySelector('u')).toBeNull()
  })

  // A list is compiled once and hydrated row by row: each row is compared, not only the first.
  it.each<[string, string, string[]]>([
    ['another element in it', 'x === N && C ? <li><b>b</b></li> : <li><i>i</i></li>', ['tag']],
    ['another text in it', "<li><i>i</i>{x === N && C ? 'browser' : 'server'}</li>", ['text']],
    ['another fixed text', 'x === N && C ? <li><i>browser</i></li> : <li><i>server</i></li>', ['text']],
    ['another class', 'x === N && C ? <li class="b"><i>i</i></li> : <li class="a"><i>i</i></li>', []],
    ['an element more', 'x === N && C ? <li><i>i</i><b>b</b></li> : <li><i>i</i></li>', ['tag']],
    ['an element less', 'x === N && C ? <li><i>i</i></li> : <li><i>i</i><b>b</b></li>', ['tag']],
    ['two elements for one', 'x === N && C ? <><li>1</li><li>2</li></> : <li>1</li>', ['tag']],
    ['one element for two', 'x === N && C ? <li>1</li> : <><li>1</li><li>2</li></>', ['tag']],
    ['nothing', 'x === N && C ? null : <li>1</li>', ['tag']],
  ])('one row of a list shows %s', async (_what, row, reported) => {
    for (const n of [1, 2, 3]) {
      const types: string[] = []
      const off = onHydrationMismatch(({ type }) => types.push(type))
      const r = await hydrate(compile, between(list(row.replaceAll('N', String(n)))))
      off()
      expect(r.page()).toBe(r.fresh())
      expect([...new Set(types)]).toEqual(reported)
      // The two other rows, whatever they hold.
      expect(r.kept().filter((name) => name === 'li').length).toBeGreaterThanOrEqual(2)
      expect(r.kept()).toEqual(expect.arrayContaining(NEIGHBOURS))
      expect(r.end()).toBe('')
    }
  })

  it('a list with other rows is swapped, and says so', async () => {
    for (const [each, report] of [
      ['C ? [1, 2] : [1, 2, 3]', '3 rows -> 2 rows'],
      ['C ? [1, 4, 3] : [1, 2, 3]', 'row 2 -> row 4'],
    ] as const) {
      const r = await hydrate(compile, between(list('<li>{x}</li>', each)))
      expect(r.page()).toBe(r.fresh())
      expect(r.reports).toEqual([report])
      expect(r.kept()).toEqual(expect.arrayContaining(NEIGHBOURS))
    }
  })

  it('rows that render nothing on both sides change nothing for the others', async () => {
    const r = await hydrate(compile, between(list('x === 2 ? null : <li>{x}</li>')))
    expect(r.page()).toBe(r.fresh())
    expect(r.reports).toEqual([])
    expect(r.kept()).toEqual(['main', 'nav', 'input', 'ul', 'li', 'li', 'aside', 'input'])
  })

  it('a value that only the browser knows picks the content: nothing is reported, and the neighbours stay', async () => {
    const scope = (client: boolean) => ({ on: client ? _browserSignal(signal(true), false) : signal(false) })
    for (const place of ['{() => (on() ? <i>i</i> : <b>b</b>)}', '{() => (on() ? <Late of="i" /> : <Late of="b" />)}']) {
      const r = await hydrate(compile, between(place, `const Late = async (props) => (props.of === 'i' ? <i>i</i> : <b>b</b>)`), scope)
      expect(r.page()).toBe(r.fresh())
      expect(r.reports).toEqual([])
      expect(r.kept()).toEqual(expect.arrayContaining(NEIGHBOURS))
    }
  })

  it('the page itself is another one', async () => {
    for (const page of ['C ? <section>s</section> : <For each={[1, 2]} by={(x) => x}>{(x) => <u>{x}</u>}</For>', 'C ? <section>s</section> : <><b>b</b><i>i</i></>']) {
      const r = await hydrate(compile, `const App = () => (${page})`)
      expect(r.page()).toBe('<section>s</section>')
      expect(r.reports.length).toBeGreaterThan(0)
      expect(r.end()).toBe('')
    }
  })

  describe('a component that has nothing to show yet keeps what the server sent', () => {
    const Bad = `const Bad = () => { if (C) throw new Error('no'); return <b>of the server</b> }`

    it('when it threw', async () => {
      const r = await hydrate(compile, between('<Bad />', Bad))
      expect(r.host.querySelector('b')?.textContent).toBe('of the server')
      expect(r.kept()).toEqual(['main', ...NEIGHBOURS.slice(0, 2), 'b', ...NEIGHBOURS.slice(2)])
      expect(r.reports).toEqual([])
      expect(r.end()).toBe('')
    })

    it('until the accessor around it renders again', async () => {
      const parts = `${Bad}; const NoMarks = async () => { await 0; return <b>of the server</b> }`
      for (const part of ['<Bad />', '<><Bad /><u>u</u></>', '<NoMarks />']) {
        const r = await hydrate(
          compile,
          between(`{() => (on() ? ${part} : <i>i</i>)}`, parts),
          () => ({ on: signal(true) }),
          // As an older server wrote an async component.
          (html) => html.replace(/<!--\$pa.*?-->/g, ''),
        )
        expect(r.kept()).toEqual(expect.arrayContaining([...NEIGHBOURS, 'b']))
        ;(r.given as { on: ReturnType<typeof signal<boolean>> }).on.set(false)
        expect(r.page()).toBe('<main><nav><input type="text">first</nav><i>i</i><aside><input type="text">last</aside></main>')
        expect(r.kept()).toEqual(expect.arrayContaining(NEIGHBOURS))
        expect(r.end()).toBe('')
      }
    })

    it('also when another page is opened while this one is hydrated', async () => {
      const inside = document.createElement('div')
      const Opens = () => {
        onMount(() => hydrateRoot(inside, h('u', null, 'inside')))

        return null
      }
      const r = await hydrate(compile, between('{() => (on() ? <><Bad /><u>u</u><Opens /></> : <i>i</i>)}', Bad), () => ({ on: signal(true), Opens }))
      expect(r.kept()).toContain('b')
      ;(r.given as { on: ReturnType<typeof signal<boolean>> }).on.set(false)
      expect(r.host.querySelector('b')).toBeNull()
      expect(r.page()).toContain('</nav><i>i</i><aside>')
    })
  })
})

it('a Portal that opens in the element whose content is hydrated keeps what it shows', async () => {
  vi.spyOn(console, 'warn').mockImplementation(() => {})
  for (const [, compile] of writings) {
    const host = document.createElement('div')
    document.body.append(host)
    host.innerHTML = '<section><b>b</b><i>i</i></section>'
    const section = host.querySelector('section') as Element
    const App = evalApp(compile('const App = () => <section><Into /></section>; const Into = () => <Portal target={section}><u>u</u></Portal>', 'client'), { section })
    const end = hydrateRoot(host, h(App as never, null))
    expect(host.querySelector('section')).toBe(section)
    expect(clean(section)).toBe('<u>u</u>')
    end()
    expect(host.innerHTML).toBe('')
    host.remove()
  }
})
