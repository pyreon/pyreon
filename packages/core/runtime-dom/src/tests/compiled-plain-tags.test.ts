/**
 * Mounted proof that a prop or a state of a Plain Mode component can be a JSX
 * tag: it renders what the binding holds, and follows it. The text of the
 * output is locked by the compiler's `plain.test.ts`.
 */
import { _rp, type ComponentFn, h, type Props } from '@pyreon/core'
import { signal } from '@pyreon/reactivity'
import { renderToString } from '@pyreon/runtime-server'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { onHydrationMismatch } from '../hydration-debug'
import { hydrateRoot, mount } from '../index'
import { compilePlainModule } from './plain-harness'

interface Module extends Record<string, unknown> {
  C: ComponentFn
  go: () => void
}

const Home = (props: Props) => h('b', null, 'home ', props.children as string)
const About = (props: Props) => h('i', null, 'about ', props.children as string)

const load = (source: string, ssr = false): Module =>
  compilePlainModule<Module>(`import { state, derived } from '@pyreon/core/plain'\n${source}`, ['C', 'go'], { Home, About }, { ssr }).exports

let unmount: (() => void) | undefined
let root: HTMLElement

function show(C: ComponentFn, props: Props = {}): void {
  root = document.createElement('div')
  document.body.append(root)
  unmount = mount(h(C, props), root)
}

const html = (of = root.innerHTML): string => of.replace(/<!--.*?-->/g, '')

afterEach(() => {
  unmount?.()
  unmount = undefined
  document.body.innerHTML = ''
})

describe('a prop or state as a JSX tag in Plain Mode, mounted', () => {
  const POLYMORPHIC = `export function C({ as: Tag = 'div', ...rest }) { return <Tag class="box" {...rest}>text</Tag> }\nconst go = () => {}`

  it('an element name, its default, and a component', () => {
    const { C } = load(POLYMORPHIC)
    show(C)
    expect(html()).toBe('<div class="box">text</div>')
    unmount!()
    show(C, { as: 'section', id: 's' })
    expect(html()).toBe('<section class="box" id="s">text</section>')
    unmount!()
    show(C, { as: Home })
    expect(html()).toBe('<b>home text</b>')
  })

  it('a prop that turns from a component to an element and back renders in the same place', () => {
    const { C } = load(`let count = state(0)
export const C = ({ Row }) => <p>one <Row title={count}><input /><b>{count}</b></Row> two</p>
export const go = () => { count++ }`)
    const row = signal<ComponentFn | string>(Home)
    show(C, { Row: _rp(() => row()) })
    expect(html()).toBe('<p>one <b>home <input><b>0</b></b> two</p>')
    row.set('u')
    expect(html()).toBe('<p>one <u title="0"><input><b>0</b></u> two</p>')
    row.set(About)
    expect(html()).toBe('<p>one <i>about <input><b>0</b></i> two</p>')
  })

  it('what is in it, its focus and its text stay until the tag is another one, and follow what they read', () => {
    const { C, go } = load(`let count = state(0)
export const C = ({ Row }) => <main><Row title={count}><input /><b>{count}</b></Row></main>
export const go = () => { count++ }`)
    const level = signal(1)
    show(C, { Row: _rp(() => (level() < 3 ? 'section' : Home)) })
    const input = root.querySelector('input')!
    input.focus()
    input.value = 'typed'
    level.set(2)
    go()
    expect(html()).toBe('<main><section title="1"><input><b>1</b></section></main>')
    expect(root.querySelector('input')).toBe(input)
    expect(document.activeElement).toBe(input)
    level.set(3)
    go()
    expect(html()).toBe('<main><b>home <input><b>2</b></b></main>')
  })

  it('only the code chooses the tag, whatever a spread holds', async () => {
    const row = { _tag: 'h1', id: 'r' }
    const forms: Array<[string, Props]> = [
      ["({ as: Tag = 'div', ...rest }) { return <Tag {...rest}>x</Tag> }", row],
      ["({ as: Tag = 'div', row }) { return <Tag {...row}>x</Tag> }", { row }],
      ["({ as: Tag = 'div', row }) { return <Tag id=\"r\" {...row} title={undefined}>x</Tag> }", { row }],
    ]
    for (const [form, props] of forms) {
      const source = `export function C${form}\nconst go = () => {}`
      const expected = '<div id="r">x</div>'
      show(load(source).C, props)
      expect(html()).toBe(expected)
      unmount!()
      const served = await renderToString(h(load(source, true).C, props))
      expect(html(served)).toBe(expected)
      root.innerHTML = served
      const element = root.querySelector('div')
      unmount = hydrateRoot(root, h(load(source).C, props))
      expect(html()).toBe(expected)
      expect(root.querySelector('div')).toBe(element)
      unmount()
    }
  })

  it('a tag without a value renders nothing, also when a spread holds one', () => {
    const { C } = load('export function C({ Row, ...rest }) { return <p><Row {...rest}>x</Row></p> }\nconst go = () => {}')
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    show(C, { _tag: 'h1' })
    expect(html()).toBe('<p></p>')
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('A JSX tag that is a prop or state has no value'))
    warn.mockRestore()
  })

  it('a prop named `component` arrives', () => {
    const { C } = load('export function C({ Row }) { return <Row component="em">x</Row> }\nconst go = () => {}')
    show(C, { Row: (props: Props) => h(props.component as string, null, props.children as string) })
    expect(html()).toBe('<em>x</em>')
  })

  it('a local, an import and a parameter of the same name are the tag they name', () => {
    const { C } = load(`export const C = ({ Tag, tags }) => {
  const inner = () => { const Tag = Home; return <Tag>local</Tag> }
  return <main><Tag>prop</Tag>{inner()}{tags.map((Tag) => <Tag>parameter</Tag>)}<About>import</About></main>
}
const go = () => {}`)
    show(C, { Tag: 'u', tags: ['s'] })
    expect(html()).toBe('<main><u>prop</u><b>home local</b><s>parameter</s><i>about import</i></main>')
  })

  it('a state that is assigned another component, and a derived', () => {
    const { C, go } = load(`let View = state.raw(Home)
const Tag = derived(View === Home ? 'b' : 'i')
export const C = () => <main><View>v</View><Tag>t</Tag></main>
export const go = () => { View = About }`)
    show(C)
    expect(html()).toBe('<main><b>home v</b><b>t</b></main>')
    go()
    expect(html()).toBe('<main><i>about v</i><i>t</i></main>')
  })

  it('a member of a prop, and what its attributes and children read stays live', () => {
    const { C, go } = load(`let count = state(0)
export const C = ({ ui }) => <ui.Row title={count}>{count}</ui.Row>
export const go = () => { count++ }`)
    show(C, { ui: { Row: 'em' } })
    const row = root.querySelector('em')
    expect(html()).toBe('<em title="0">0</em>')
    go()
    expect(html()).toBe('<em title="1">1</em>')
    expect(root.querySelector('em')).toBe(row)
  })

  it('the default of a prop holds an element whose tag is another prop, and follows it', () => {
    const { C } = load(`export const C = ({ Row = () => <b>{label}</b>, icon = <Row />, label }) => <p>{icon}, {icon}</p>
const go = () => {}`)
    const row = signal<ComponentFn | string | undefined>(undefined)
    const label = signal('one')
    show(C, { Row: _rp(() => row()), label: _rp(() => label()) })
    expect(html()).toBe('<p><b>one</b>, <b>one</b></p>')
    label.set('two')
    expect(html()).toBe('<p><b>two</b>, <b>two</b></p>')
    row.set('hr')
    expect(html()).toBe('<p><hr>, <hr></p>')
  })

  it.each<[string, ComponentFn | string, string]>([
    ['an element', 'section', '<section class="box">text</section>'],
    ['a component', Home, '<b>home text</b>'],
  ])('the server renders %s, the browser takes its markup over, and it still changes', async (_name, first, markup) => {
    const as = signal(first)
    const props = (): Props => ({ as: _rp(() => as()) })
    const server = await renderToString(h(load(POLYMORPHIC, true).C, props()))
    expect(html(server)).toBe(markup)
    root = document.createElement('div')
    root.innerHTML = server
    document.body.append(root)
    const element = root.firstElementChild
    const mismatches: unknown[] = []
    const off = onHydrationMismatch((m) => mismatches.push(m))
    unmount = hydrateRoot(root, h(load(POLYMORPHIC).C, props()))
    off()
    expect(mismatches).toEqual([])
    expect(root.firstElementChild).toBe(element)
    expect(html()).toBe(markup)
    as.set('u')
    expect(html()).toBe('<u class="box">text</u>')
  })
})
