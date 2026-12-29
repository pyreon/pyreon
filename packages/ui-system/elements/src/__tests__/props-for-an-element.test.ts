/**
 * #5452: `Util`, `Overlay` and `render()` give their props to an element that is there already. `List` does not: it
 * says so, and how it works.
 *
 * An element comes in three forms: a VNode of `h()`, a compiled template in the browser and compiled HTML on
 * the server. Each case is one source that is compiled for each of them, and all have to show the same page.
 */
import { transformJSX } from '@pyreon/compiler'
import * as core from '@pyreon/core'
import { h } from '@pyreon/core'
import type { ComponentFn, Props, VNodeChild } from '@pyreon/core'
import * as reactivity from '@pyreon/reactivity'
import { signal } from '@pyreon/reactivity'
import * as dom from '@pyreon/runtime-dom'
import { hydrateRoot, mount, onHydrationMismatch } from '@pyreon/runtime-dom'
import * as server from '@pyreon/runtime-server'
import { renderToStream, renderToString } from '@pyreon/runtime-server'
import { render } from '@pyreon/ui-core'
import { transformSync } from 'esbuild'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { Element, List, Overlay, Text, Util } from '../index'

type Scope = Record<string, unknown>
type Written = 'h()' | 'client' | 'server'

/** The imports of compiled code as constants: `import { a as b }` is `const b = a`, any other name is in scope already. */
const bindImports = (code: string): string =>
  code.replace(/^import\s(.*)$/gm, (_line, names: string) => [...names.matchAll(/(\w+) as ([\w$]+)/g)].map(([, from, to]) => `const ${to} = ${from};`).join(' '))

/** `const App = …` as it runs: written with `h()`, or compiled for the browser or for the server. */
const compile = (source: string, scope: Scope, written: Written): ComponentFn => {
  const code =
    written === 'h()'
      ? source
      : bindImports(transformJSX(source, 'case.tsx', written === 'server' ? { ssr: true, ssrTemplate: true } : {}).code)
  const { code: body } = transformSync(code, { loader: 'tsx', jsx: 'transform', jsxFactory: 'h', jsxFragment: 'Fragment' })
  const runtime = { ...reactivity, ...(written === 'server' ? server : dom), ...core, Element, List, Overlay, render, Text, Util, ...scope }

  return new Function(...Object.keys(runtime), `${body}\nreturn App`)(...Object.values(runtime)) as ComponentFn
}

const stops: (() => void)[] = []

afterEach(() => {
  for (const stop of stops.splice(0)) stop()
  document.body.innerHTML = ''
})

const show = (vnode: VNodeChild): HTMLElement => {
  const root = document.body.appendChild(document.createElement('div'))
  stops.push(mount(vnode, root))

  return root
}

const styleOf = (el: HTMLElement): Record<string, string> =>
  Object.fromEntries(Array.from(el.style, (name) => [name, el.style.getPropertyValue(name)]))

/** Tag, attributes and text of every element that `selector` finds, without what the order may differ in. */
const look = (root: ParentNode, selector: string) =>
  [...root.querySelectorAll<HTMLElement>(selector)].map((el) => ({
    tag: el.tagName,
    class: [...el.classList].sort(),
    style: styleOf(el),
    rest: Object.fromEntries([...el.attributes].filter(({ name }) => name !== 'class' && name !== 'style').map(({ name, value }) => [name, value])),
    text: el.textContent,
  }))

const page = (html: string): HTMLElement => {
  const root = document.createElement('div')
  root.innerHTML = html

  return root
}

const streamed = async (vnode: VNodeChild): Promise<string> => {
  const reader = renderToStream(vnode as never).pipeThrough(new TextDecoderStream()).getReader()
  let html = ''
  for (;;) {
    const { done, value } = await reader.read()
    if (done) return html
    html += value
  }
}

const Plain = (props: Props) => h('b', { class: props.class ?? props.className, style: props.style, 'data-x': props['data-x'] } as Props, 'x')

const CASES: { name: string; source: string; selector: string; want: object[] }[] = [
  {
    name: 'Util, the example of the issue',
    source: `const App = () => <Util className="hot"><b class="own">x</b></Util>`,
    selector: 'b',
    want: [{ class: ['hot', 'own'], text: 'x' }],
  },
  {
    name: 'Util, a style beside a string style: the own declaration wins',
    source: `const App = () => <Util style={{ color: 'red', marginTop: 4 }}><b style="color: blue; opacity: 0.5">x</b></Util>`,
    selector: 'b',
    want: [{ style: { color: 'blue', 'margin-top': '4px', opacity: '0.5' } }],
  },
  {
    name: 'Util, a style beside an object style',
    source: `const App = () => <Util style={{ color: 'red', marginTop: 4 }}><b style={{ color: 'blue', opacity: 0.5 }}>x</b></Util>`,
    selector: 'b',
    want: [{ style: { color: 'blue', 'margin-top': '4px', opacity: '0.5' } }],
  },
  {
    name: 'Util, an element without a class of its own',
    source: `const App = () => <Util className={['hot', { warm: true, cold: false }]}><b>x</b></Util>`,
    selector: 'b',
    want: [{ class: ['hot', 'warm'] }],
  },
  {
    name: 'Util, two children',
    source: `const App = () => <Util className="hot"><b>x</b><b class="own">y</b></Util>`,
    selector: 'b',
    want: [{ class: ['hot'], text: 'x' }, { class: ['hot', 'own'], text: 'y' }],
  },
  {
    name: 'Util, a fragment',
    source: `const App = () => <Util className="hot"><><b>x</b>text<b>y</b></></Util>`,
    selector: 'b',
    want: [{ class: ['hot'], text: 'x' }, { class: ['hot'], text: 'y' }],
  },
  {
    name: 'Util, a condition',
    source: `const yes = () => true; const App = () => <Util className="hot">{yes() ? <b>x</b> : <i>y</i>}</Util>`,
    selector: 'b, i',
    want: [{ tag: 'B', class: ['hot'] }],
  },
  {
    name: 'Util, a list made in place',
    source: `const names = () => ['x', 'y']; const App = () => <Util className="hot">{names().map((name) => <b>{name}</b>)}</Util>`,
    selector: 'b',
    want: [{ class: ['hot'], text: 'x' }, { class: ['hot'], text: 'y' }],
  },
  {
    name: 'Util, a component',
    source: `const App = () => <Util className="hot"><Plain data-x="1" /></Util>`,
    selector: 'b',
    want: [{ class: ['hot'], rest: { 'data-x': '1' } }],
  },
  {
    name: 'Util in Util',
    source: `const App = () => <Util className="far"><Util className="near"><b class="own">x</b></Util></Util>`,
    selector: 'b',
    want: [{ class: ['far', 'near', 'own'] }],
  },
  {
    name: 'Util, an element that holds a component',
    source: `const App = () => <Util className="hot"><b class="own"><Plain /></b></Util>`,
    selector: 'b.own',
    want: [{ class: ['hot', 'own'], text: 'x' }],
  },
  {
    name: 'render(), attributes: the own one stays',
    source: `const more = { title: 'all', 'data-x': '1' }; const App = () => <ul>{render(<li title="mine">a</li>, more)}{render(<li>b</li>, more)}</ul>`,
    selector: 'li',
    want: [{ rest: { title: 'mine', 'data-x': '1' } }, { rest: { title: 'all', 'data-x': '1' } }],
  },
  {
    name: 'render(), a class and a style',
    source: `const App = () => <ul>{render(<li class="own">a</li>, { class: 'hot', style: { color: 'red' } })}</ul>`,
    selector: 'li',
    want: [{ class: ['hot', 'own'], style: { color: 'red' } }],
  },
  {
    name: 'Overlay, the trigger of the issue',
    source: `const App = () => <Overlay type="modal" trigger={<button class="own">open</button>}><p>content</p></Overlay>`,
    selector: 'button',
    want: [{ class: ['own'], rest: { 'aria-expanded': 'false', 'aria-haspopup': 'dialog' }, text: 'open' }],
  },
  {
    name: 'Overlay, a trigger with an own ARIA attribute',
    source: `const App = () => <Overlay type="modal" trigger={<button aria-haspopup="menu">open</button>}><p>content</p></Overlay>`,
    selector: 'button',
    want: [{ rest: { 'aria-expanded': 'false', 'aria-haspopup': 'menu' } }],
  },
]

describe('the props of a parent reach an element', () => {
  describe.each(CASES)('$name', ({ source, selector, want }) => {
    const scope = { Plain }

    it('with h() and compiled', () => {
      const viaH = look(show(h(compile(source, scope, 'h()'), null)), selector)
      expect(viaH).toMatchObject(want)
      expect(viaH).toHaveLength(want.length)
      expect(look(show(h(compile(source, scope, 'client'), null)), selector)).toEqual(viaH)
    })

    it('on the server, in one piece and as a stream', async () => {
      const wanted = look(show(h(compile(source, scope, 'h()'), null)), selector)
      for (const written of ['h()', 'server'] as const) {
        const App = compile(source, scope, written)
        expect(look(page(await renderToString(h(App, null))), selector)).toEqual(wanted)
        expect(look(page(await streamed(h(App, null))), selector)).toEqual(wanted)
      }
    })

    it('the browser takes over the element of the server as it is', async () => {
      const root = document.body.appendChild(document.createElement('div'))
      root.innerHTML = await renderToString(h(compile(source, scope, 'server'), null))
      const before = [...root.querySelectorAll(selector)]
      const looked = look(root, selector)
      const reports: unknown[] = []
      const error = vi.spyOn(console, 'error').mockImplementation(() => {})
      const off = onHydrationMismatch((report) => reports.push(report))
      stops.push(hydrateRoot(root, h(compile(source, scope, 'client'), null)))
      off()
      expect(error.mock.calls).toEqual([])
      error.mockRestore()
      expect(reports).toEqual([])
      const after = [...root.querySelectorAll(selector)]
      expect(after).toHaveLength(before.length)
      after.forEach((el, index) => expect(el).toBe(before[index]))
      expect(look(root, selector)).toEqual(looked)
    })
  })
})

describe.each(['h()', 'client'] as const)('what changes later, %s', (written) => {
  /** A value that changes: the compiler makes it one, with `h()` it is written by hand. */
  const read = (value: string) => (written === 'client' ? value : `() => ${value}`)
  const live = (value: string) => (written === 'client' ? value : `_rp(() => ${value})`)

  // A compiled binding writes the whole class, and text as the whole style, and does not know the added part (#5239).
  // With the repair in runtime-dom these three pass, and `fails` turns them red.
  const untilRepaired = { fails: written === 'client' }
  const setup = (source: string, scope: Scope) => {
    const root = show(h(compile(source, scope, written), null))
    const el = root.querySelector('b')!

    return async () => {
      await Promise.resolve()
      expect(root.querySelector('b')).toBe(el)

      return { class: [...el.classList].sort(), style: styleOf(el) }
    }
  }

  it('an added class changes and goes, and the own one stays', async () => {
    const added = signal<string | undefined>('hot')
    const look = setup(`const App = () => <Util className={${live('added()')}}><b class="own">x</b></Util>`, { added })
    expect((await look()).class).toEqual(['hot', 'own'])
    added.set('cold wet')
    expect((await look()).class).toEqual(['cold', 'own', 'wet'])
    added.set(undefined)
    expect((await look()).class).toEqual(['own'])
    added.set('hot')
    expect((await look()).class).toEqual(['hot', 'own'])
  })

  it('an added style and an own style object change side by side', async () => {
    const own = signal<object>({ width: '1px' })
    const added = signal<object | undefined>({ color: 'red' })
    const look = setup(`const App = () => <Util style={${live('added()')}}><b style={${read('own()')}}>x</b></Util>`, { own, added })
    expect((await look()).style).toEqual({ color: 'red', width: '1px' })
    own.set({ width: '2px' })
    expect((await look()).style).toEqual({ color: 'red', width: '2px' })
    added.set({ color: 'blue', height: '3px' })
    expect((await look()).style).toEqual({ color: 'blue', height: '3px', width: '2px' })
    added.set({ height: '4px' })
    expect((await look()).style).toEqual({ height: '4px', width: '2px' })
    own.set({ height: '5px' })
    expect((await look()).style).toEqual({ height: '5px' })
    added.set(undefined)
    expect((await look()).style).toEqual({ height: '5px' })
  })

  it('an own class that changes keeps the added one (#5239)', untilRepaired, async () => {
    const own = signal('one')
    const look = setup(`const App = () => <Util className="hot"><b class={${read('own()')}}>x</b></Util>`, { own })
    own.set('two')
    expect((await look()).class).toEqual(['hot', 'two'])
  })

  it('an own style text that changes keeps the added style (#5239)', untilRepaired, async () => {
    const own = signal('width: 1px')
    const look = setup(`const App = () => <Util style={{ color: 'red' }}><b style={${read('own()')}}>x</b></Util>`, { own })
    own.set('width: 2px')
    expect((await look()).style).toEqual({ color: 'red', width: '2px' })
  })

  it('an own declaration that goes gives way to the added one (#5239)', untilRepaired, async () => {
    const own = signal<object>({ color: 'blue' })
    const look = setup(`const App = () => <Util style={{ color: 'red' }}><b style={${read('own()')}}>x</b></Util>`, { own })
    own.set({ width: '1px' })
    expect((await look()).style).toEqual({ color: 'red', width: '1px' })
  })

  it('an element keeps what is in it, and a component is made again with the new class', async () => {
    let mounts = 0
    const cls = signal('one')
    /** Reads its props once, as code does that was built without the compiler. */
    const Once = (props: Props) => {
      mounts++

      return h('i', { class: props.className } as Props)
    }
    const App = compile(`const App = () => <Util className={${live('cls()')}}><p><input /><Once /></p><Once /></Util>`, { cls, Once }, written)
    const root = show(h(App, null))
    const [field, inner] = [root.querySelector('input')!, root.querySelector('p i')]
    expect(mounts).toBe(2)
    cls.set('two')
    await Promise.resolve()
    expect(root.querySelector('p')!.className).toBe('two')
    expect(root.lastElementChild!.outerHTML).toBe('<i class="two"></i>')
    // A component beside it is made again, so the list is.
    expect(mounts).toBe(4)
    expect(root.querySelector('input')).not.toBe(field)
    expect(root.querySelector('p i')).not.toBe(inner)
  })

  it('an element that stands alone keeps what is in it', async () => {
    const cls = signal('one')
    const App = compile(`const App = () => <Util className={${live('cls()')}}><p><input /></p></Util>`, { cls }, written)
    const root = show(h(App, null))
    const field = root.querySelector('input')!
    cls.set('two')
    await Promise.resolve()
    expect(root.querySelector('p')!.className).toBe('two')
    expect(root.querySelector('input')).toBe(field)
  })

  it('children that a component hands on may be a condition, and each branch gets the props', async () => {
    const yes = signal(true)
    const App = compile(
      `const Hot = (props) => <Util className="hot">{() => props.children}</Util>; const App = () => <Hot>{() => yes() ? <b>x</b> : <i class="own">y</i>}</Hot>`,
      { yes },
      written,
    )
    const root = show(h(App, null))
    expect(root.querySelector('b')!.className).toBe('hot')
    yes.set(false)
    await Promise.resolve()
    expect(root.querySelector('b')).toBeNull()
    expect([...root.querySelector('i')!.classList].sort()).toEqual(['hot', 'own'])
  })

  it('children that a component hands on may be a component', () => {
    const Named = Object.assign((props: Props) => h('b', { class: props.className } as Props, 'x'), { displayName: 'Named' })
    const App = compile(
      `const Hot = (props) => <Util className="hot">{() => props.children}</Util>; const App = () => <Hot>{Named}</Hot>`,
      { Named },
      written,
    )
    expect(show(h(App, null)).innerHTML).toContain('<b class="hot">x</b>')
  })

  it('a function with parameters that a component hands on gets the props as a component does', async () => {
    const given: Props[] = []
    const App = compile(
      `const Menu = (props) => <Overlay isOpen type="modal" align="top" trigger={props.trigger}>{props.children}</Overlay>
       const App = () => <Menu trigger={(t) => <button ref={t.ref}>open</button>}>{(t) => { given.push(t); return <p ref={t.ref}>content</p> }}</Menu>`,
      { given },
      written,
    )
    show(h(App, null))
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(document.querySelector('p')!.textContent).toBe('content')
    expect(given).toHaveLength(1)
    // Values of now, not the functions that give them.
    expect([given[0]!.active, given[0]!.align, typeof given[0]!.alignX, given[0]!.role]).toEqual([true, 'top', 'string', 'dialog'])
  })

  it('both refs get the element and let go of it, and both handlers run, the own one first', () => {
    const calls: string[] = []
    const own = { current: null as Element | null }
    const seen: (Element | null)[] = []
    const App = compile(
      `const App = () => <ul>{render(<li ref={own} onClick={() => calls.push('own')}>a</li>, { ref: (el) => seen.push(el), onClick: () => calls.push('added'), onMouseEnter: () => calls.push('enter') })}</ul>`,
      { calls, own, seen },
      written,
    )
    const root = document.body.appendChild(document.createElement('div'))
    const stop = mount(h(App, null), root)
    const li = root.querySelector('li')!
    expect(own.current).toBe(li)
    expect(seen).toEqual([li])
    li.click()
    li.dispatchEvent(new MouseEvent('mouseenter'))
    expect(calls).toEqual(['own', 'added', 'enter'])
    stop()
    expect(own.current).toBeNull()
    expect(seen).toEqual([li, null])
  })
})

describe.each(['h()', 'client'] as const)('the own ref and handler of an element, %s', (written) => {
  it.each([
    ['Util', `<Util className="hot">CONTENT</Util>`],
    ['the trigger of an Overlay', `<Overlay openOn="manual" trigger={CONTENT}><p>content</p></Overlay>`],
    ['the content of an Overlay', `<Overlay isOpen type="modal" trigger={<i>open</i>}>CONTENT</Overlay>`],
  ])('%s', async (_name, source) => {
    const calls: string[] = []
    const own = { current: null as Element | null }
    const content = `<button ref={own} onClick={() => calls.push('own')}>go</button>`
    const root = document.body.appendChild(document.createElement('div'))
    const stop = mount(h(compile(`const App = () => ${source.replace('CONTENT', content)}`, { calls, own }, written), null), root)
    await Promise.resolve()
    const button = document.querySelector('button')!
    expect(own.current).toBe(button)
    button.click()
    expect(calls).toEqual(['own'])
    stop()
    expect(own.current).toBeNull()
  })
})

describe('List with children that are written out', () => {
  const setup = () => {
    // The warning is printed once per page, so each test takes the module anew.
    vi.resetModules()
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    stops.push(() => warn.mockRestore())

    return { warn, fresh: async () => (await import('../index')).List }
  }

  it.each(['h()', 'client', 'server'] as const)('leaves them as they are, and says once how it works, %s', async (written) => {
    const { warn, fresh } = setup()
    const scope = { List: await fresh() }
    const App = compile(
      `const App = () => <List itemProps={{ class: 'hot', title: 'all' }}><li class="own">a</li><li>b</li></List>`,
      scope,
      written,
    )
    const root = written === 'server' ? page(await renderToString(h(App, null))) : show(h(App, null))
    expect(look(root, 'li')).toMatchObject([
      { class: ['own'], rest: {}, text: 'a' },
      { class: [], rest: {}, text: 'b' },
    ])
    expect(warn.mock.calls).toHaveLength(1)
    expect(warn.mock.calls[0]![0]).toMatch(/^\[Pyreon\] <List itemProps> does not reach .* as `data` with a `component`/)
  })

  it.each([
    ['a wrapper', `<List itemProps={{ class: 'hot' }} wrapComponent="li"><b>a</b></List>`],
    ['a component that is written out', `<List itemProps={{ class: 'hot' }}><Plain /></List>`],
    ['text', `<List itemProps={{ class: 'hot' }}>text</List>`],
  ])('says it for %s too', async (_name, source) => {
    const { warn, fresh } = setup()
    const root = show(h(compile(`const App = () => ${source}`, { List: await fresh(), Plain }, 'client'), null))
    expect(root.innerHTML).not.toContain('hot')
    expect(warn).toHaveBeenCalledTimes(1)
  })

  it.each([
    ['data with a component', `<List itemProps={{ class: 'hot' }} data={['a']} component={Plain} />`],
    ['data with a tag name', `<List itemProps={{ class: 'hot' }} data={['a']} component="b" />`],
    ['components as children', `<List itemProps={{ class: 'hot' }}>{[Plain, Plain]}</List>`],
  ])('%s: they arrive, without a word', async (_name, source) => {
    const { warn, fresh } = setup()
    const root = show(h(compile(`const App = () => ${source}`, { List: await fresh(), Plain }, 'client'), null))
    expect(root.querySelector('b')!.className).toBe('hot')
    expect(warn).not.toHaveBeenCalled()
  })

  it.each([
    ['no itemProps', `<List wrapComponent="li"><b>a</b></List>`],
    ['an empty place', `<List itemProps={{ class: 'hot' }}>{[null, false, true, '']}</List>`],
  ])('says nothing for %s', async (_name, source) => {
    const { warn, fresh } = setup()
    show(h(compile(`const App = () => ${source}`, { List: await fresh() }, 'client'), null))
    expect(warn).not.toHaveBeenCalled()
  })
})

describe.each(['h()', 'client'] as const)('an Overlay with elements in both slots, %s', (written) => {
  const wait = () => new Promise((resolve) => setTimeout(resolve, 0))

  it('opens by a click on the trigger, says so, and gives the dialog its role', async () => {
    const own = { trigger: null as Element | null, content: null as Element | null }
    const App = compile(
      `const App = () => <Overlay type="modal" trigger={<button ref={(el) => { own.trigger = el }}>open</button>}><p ref={(el) => { own.content = el }}>content</p></Overlay>`,
      { own },
      written,
    )
    const root = show(h(App, null))
    const button = root.querySelector('button')!
    expect(own.trigger).toBe(button)
    expect(button.getAttribute('aria-expanded')).toBe('false')
    button.click()
    await wait()
    expect(button.getAttribute('aria-expanded')).toBe('true')
    const content = document.querySelector('p')!
    expect(own.content).toBe(content)
    expect(content.getAttribute('role')).toBe('dialog')
    expect(content.getAttribute('aria-modal')).toBe('true')
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
    await wait()
    expect(document.querySelector('p')).toBeNull()
    expect(button.getAttribute('aria-expanded')).toBe('false')
  })

  it('leaves the role of the content alone', async () => {
    const App = compile(`const App = () => <Overlay type="modal" isOpen trigger={<button>open</button>}><p role="alertdialog">content</p></Overlay>`, {}, written)
    show(h(App, null))
    await wait()
    expect(document.querySelector('p')!.getAttribute('role')).toBe('alertdialog')
  })

  it.each(['', ' id="mine"'])('a tooltip and its trigger name the same id%s', async (id) => {
    const App = compile(`const App = () => <Overlay type="tooltip" isOpen trigger={<button>open</button>}><p${id}>content</p></Overlay>`, {}, written)
    const root = show(h(App, null))
    await wait()
    const content = document.querySelector('p')!
    expect(content.getAttribute('role')).toBe('tooltip')
    expect(content.id).not.toBe('')
    if (id) expect(content.id).toBe('mine')
    expect(root.querySelector('button')!.getAttribute('aria-describedby')).toBe(content.id)
  })

  it('gives an element no prop that is for a component', async () => {
    const App = compile(`const App = () => <Overlay isOpen trigger={<button>open</button>}><p>content</p></Overlay>`, {}, written)
    const root = show(h(App, null))
    await wait()
    const names = (el: Element) => [...el.attributes].map(({ name }) => name).sort()
    expect(names(root.querySelector('button')!)).toEqual(['aria-expanded', 'aria-haspopup'])
    expect(names(document.querySelector('p')!).filter((name) => name !== 'style')).toEqual([])
  })
})

describe.each(['h()', 'client'] as const)('after the browser took over a page of the server, %s', (written) => {
  const hydrated = async (source: string, scope: Scope) => {
    const root = document.body.appendChild(document.createElement('div'))
    const live = source.replace(/live\((.*?)\)\}/g, written === 'client' ? '$1()}' : '_rp(() => $1())}')
    root.innerHTML = await renderToString(h(compile(live, scope, written === 'client' ? 'server' : 'h()'), null))
    const el = root.firstElementChild as HTMLElement
    stops.push(hydrateRoot(root, h(compile(live, scope, written), null)))
    expect(root.firstElementChild).toBe(el)

    return el
  }

  it('the trigger of an Overlay opens by a click and says so', async () => {
    const button = await hydrated(`const App = () => <Overlay type="modal" trigger={<button aria-label="own">open</button>}><p>content</p></Overlay>`, {})
    expect(button.getAttribute('aria-expanded')).toBe('false')
    button.click()
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(button.getAttribute('aria-expanded')).toBe('true')
    expect(button.getAttribute('aria-label')).toBe('own')
    expect(document.querySelector('p')!.getAttribute('role')).toBe('dialog')
  })

  it('an added class and style change and go, and the own ones stay', async () => {
    const cls = signal<string | undefined>('hot')
    const style = signal<object | undefined>({ color: 'red', width: '1px' })
    const el = await hydrated(`const App = () => <Util className={live(cls)} style={live(style)}><b class="own" style="height: 2px; width: 3px">x</b></Util>`, { cls, style })
    expect([[...el.classList].sort(), styleOf(el)]).toEqual([['hot', 'own'], { color: 'red', height: '2px', width: '3px' }])
    cls.set('cold')
    style.set({ color: 'blue' })
    await Promise.resolve()
    expect([[...el.classList].sort(), styleOf(el)]).toEqual([['cold', 'own'], { color: 'blue', height: '2px', width: '3px' }])
    cls.set(undefined)
    style.set(undefined)
    await Promise.resolve()
    expect([[...el.classList], styleOf(el)]).toEqual([['own'], { height: '2px', width: '3px' }])
  })

  it('an added attribute changes, and the own one stays', async () => {
    const open = signal('no')
    const el = await hydrated(
      `const App = () => <>{render(<li title="own">a</li>, { 'data-open': _rp(() => open()), title: _rp(() => open()) })}</>`,
      { open },
    )
    expect([el.dataset.open, el.title]).toEqual(['no', 'own'])
    open.set('yes')
    await Promise.resolve()
    expect([el.dataset.open, el.title]).toEqual(['yes', 'own'])
  })
})
