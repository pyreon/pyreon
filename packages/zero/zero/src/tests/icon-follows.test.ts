/**
 * @vitest-environment happy-dom
 *
 * `<Icon>`, a `createIcon()` and a `createNamedIcon()` component, an SVG imported with
 * `?component` and `<ColorModeToggle>` follow a value that changes after mount
 * (`@pyreon/test-utils/follows`).
 */
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import * as core from '@pyreon/core'
import { h, mergeProps } from '@pyreon/core'
import { signal } from '@pyreon/reactivity'
import { hydrateRoot, mount } from '@pyreon/runtime-dom'
import { renderToString } from '@pyreon/runtime-server'
import type { Samples } from '@pyreon/test-utils/follows'
import { follows, summary } from '@pyreon/test-utils/follows'
import { expect, it } from 'vitest'
import { ColorModeToggle } from '../color-mode'
import type { IconProps, NamedIconProps, SvgComponent } from '../icon'
import { createIcon, createNamedIcon, Icon } from '../icon'
import { imagePlugin } from '../image-plugin'

const check = async <Props>(
  component: unknown,
  samples: Partial<Samples<Props>>,
  props: Record<string, unknown> = {},
): Promise<string[]> => summary(await follows<Props>(component, samples, { props }))

const glyph =
  (path: string): SvgComponent =>
  (props) =>
    h('svg', mergeProps({ viewBox: '0 0 10 10' }, props), h('path', { d: path }))

const markup = (path: string) => `<svg viewBox="0 0 10 10"><path d="${path}"></path></svg>`

const onHost: Partial<Samples<IconProps>> = {
  class: ['one', 'two'],
  style: ['width: 1px', 'width: 2px'],
  title: ['one', 'two'],
  id: ['one', 'two'],
  'aria-label': ['one', 'two'],
}

const onSvg: Partial<Samples<IconProps>> = { ...onHost, fill: ['red', 'blue'], viewBox: ['0 0 1 1', '0 0 2 2'] }

/** The children of an icon from raw markup stand behind the markup. */
const beside: Partial<Samples<IconProps>> = { ...onHost, children: ['one', 'two'] }

it('<Icon> follows every prop', async () => {
  expect(await check<IconProps>(Icon, { ...beside, svg: [markup('M1'), markup('M2')] }, { svg: markup('M1') })).toEqual([])
  expect(await check<IconProps>(Icon, { ...onSvg, as: [glyph('M1'), glyph('M2')] }, { as: glyph('M1') })).toEqual([])
})

it('a createIcon() component follows every prop', async () => {
  expect(await check(createIcon(markup('M1')), beside)).toEqual([])
  expect(await check(createIcon(glyph('M1')), onSvg)).toEqual([])
})

const files = { up: '/up.svg', down: '/down.svg' }
const glyphs = { up: markup('M1'), down: markup('M2') }
const name = { values: ['up', 'down'], optional: false } as const

it.each([
  ['inline', createNamedIcon(glyphs), { ...beside, name }],
  ['image', createNamedIcon(files, { mode: 'image' }), { ...onHost, name, alt: ['one', 'two'] }],
] as const)('a createNamedIcon() component follows every prop, %s', async (_mode, component, samples) => {
  expect(await check<NamedIconProps<typeof files>>(component, samples as never, { name: 'up' })).toEqual([])
})

const icons = [
  ['<Icon as>', (props: object) => h(Icon, mergeProps({ as: glyph('M1') }, props))],
  ['<Icon svg>', (props: object) => h(Icon, mergeProps({ svg: markup('M1') }, props))],
  ['createIcon()', createIcon(markup('M1'))],
  ['createNamedIcon(), inline', createNamedIcon(glyphs)],
  ['createNamedIcon(), image', createNamedIcon(files, { mode: 'image' })],
] as const

const drawn = (component: unknown, props: object) => {
  const root = document.createElement('div')
  mount(h(component as never, mergeProps({ name: 'up' }, props) as never), root)

  return root.firstElementChild!
}

it.each(icons)('%s: `undefined` is a prop that is not given, and `null` takes the default away', (_name, component) => {
  const size = signal<string | null | undefined>(undefined)
  const wrapped = (props: { class?: string; style?: string | null }) =>
    h(component as never, { name: 'up', class: props.class, style: props.style } as never)
  const live = drawn(component, Object.defineProperty({}, 'style', { get: size, enumerable: true }))
  const style = (el: Element) => el.getAttribute('style')?.replaceAll(/[\s]|;$/g, '')
  const FILL = 'display:block;width:100%;height:100%'
  expect([drawn(component, {}), drawn(component, { style: undefined }), drawn(wrapped, {}), live].map(style)).toEqual([FILL, FILL, FILL, FILL])
  size.set('width: 1rem')
  expect([drawn(component, { style: 'width: 1rem' }), live].map(style)).toEqual(['width:1rem', 'width:1rem'])
  size.set(null)
  expect([drawn(component, { style: null }), drawn(wrapped, { style: null }), live].map((el) => style(el) || undefined)).toEqual([undefined, undefined, undefined])
  size.set(undefined)
  expect(style(live)).toBe(FILL)
})

it('`null` for `fill` and `style` is in the types: the way back to an icon without its own look', () => {
  const Check = createIcon(glyph('M1'))
  const Named = createNamedIcon(glyphs)
  const Mine = (props: { fill?: string; style?: string }) => Check({ fill: props.fill ?? null, style: props.style ?? null })
  const named: Parameters<typeof Named>[0] = { name: 'up', fill: null, style: null }
  const direct: IconProps = { as: glyph('M1'), fill: null, style: null }
  const look = (el: Element) => [el.getAttribute('fill'), el.getAttribute('style') || null]
  expect(look(drawn(Check, {}))).toEqual(['currentColor', expect.stringContaining('100%')])
  expect([drawn(Mine, {}), drawn(Icon, direct), drawn(Named, named)].map(look)).toEqual([[null, null], [null, null], [null, null]])
  expect(look(drawn(Mine, { fill: 'red' }))).toEqual(['red', null])
})

it('an inline icon has no `alt`, an <img> always has one', () => {
  const inline = createNamedIcon(glyphs)
  const image = createNamedIcon(files, { mode: 'image' })
  expect(drawn(inline, { alt: 'Up' }).hasAttribute('alt')).toBe(false)
  expect([{}, { alt: undefined }, { alt: 'Up' }].map((props) => drawn(image, props).getAttribute('alt'))).toEqual(['', '', 'Up'])
})

it('children of an icon from raw markup stand behind the markup: mounted, from the server, and after its start', async () => {
  const children = [h('b', null, 'one'), 'two']
  const inside = `<span style="display:contents">${markup('M1')}</span><b>one</b>two`
  for (const component of [Icon, createIcon(markup('M1')), createNamedIcon(glyphs)]) {
    const props = { name: 'up', svg: markup('M1'), children }
    const view = () => h(component as never, props as never)
    const html = (root: Element) => root.innerHTML.replaceAll('display: contents;', 'display:contents').replaceAll(/<!--.*?-->/g, '')
    expect(html(drawn(component, props))).toBe(inside)
    const root = document.createElement('div')
    root.innerHTML = await renderToString(view())
    const host = root.firstElementChild!
    const glyph = host.querySelector('svg')
    expect(html(host)).toBe(inside)
    hydrateRoot(root, view())
    expect(html(host)).toBe(inside)
    expect(host.querySelector('svg')).toBe(glyph)
  }
})

it('children that a component hands on with its own props follow a signal, and the glyph stays', () => {
  for (const component of [Icon, createIcon(markup('M1')), createNamedIcon(glyphs)]) {
    const word = signal('one')
    const handedOn = Object.defineProperty({ svg: markup('M1') }, 'children', { get: word, enumerable: true })
    const host = drawn(component, handedOn)
    const svg = host.querySelector('svg')
    expect([host.textContent, svg?.outerHTML]).toEqual(['one', markup('M1')])
    word.set('two')
    expect(host.textContent).toBe('two')
    expect(host.querySelector('svg')).toBe(svg)
  }
})

it('an icon from raw markup that is given no children keeps the markup of the server', async () => {
  const view = () => h(createIcon(markup('M1')), { children: undefined, class: 'one' })
  const root = document.createElement('div')
  root.innerHTML = await renderToString(view())
  const svg = root.querySelector('svg')
  hydrateRoot(root, view())
  expect(svg).not.toBe(null)
  expect(root.querySelector('svg')).toBe(svg)
})

/** The component of `import Logo from './logo.svg?component'`. */
const imported = async (): Promise<SvgComponent> => {
  const file = join(mkdtempSync(join(tmpdir(), 'pyreon-svg-')), 'logo.svg')
  writeFileSync(file, markup('M1'))
  const plugin = imagePlugin({ svg: true } as never) as { load: (id: string) => Promise<string> }
  const code = await plugin.load(`\0virtual:zero-svg:${file}?component`)
  const body = code
    .replace(/import \{([^}]*)\} from '@pyreon\/core'/, 'const {$1} = core')
    .replace('export default function SvgComponent', 'return function SvgComponent')

  return new Function('core', body)(core) as SvgComponent
}

it('an SVG imported with ?component follows every prop', async () => {
  const samples = { ...onHost, width: [10, 20], height: [10, 20] } as const
  expect(await check(await imported(), samples as never)).toEqual([])
  expect(await check(Icon, samples as never, { as: await imported() })).toEqual([])
})

it('<ColorModeToggle> follows every prop', async () => {
  const samples: Samples<Parameters<typeof ColorModeToggle>[0]> = { class: ['one', 'two'], style: ['color: red', 'color: blue'] }
  expect(await check(ColorModeToggle, samples)).toEqual([])
})

it('keeps the element while a prop other than the glyph changes', () => {
  const word = signal('one')
  const icon = signal<'up' | 'down'>('up')
  const props = Object.defineProperties({}, { class: { get: word, enumerable: true }, name: { get: icon, enumerable: true } })
  const show = (component: unknown) => {
    const root = document.createElement('div')
    mount(h(component as never, props as never), root)

    return () => root.firstElementChild!
  }
  const image = show(createNamedIcon(files, { mode: 'image' }))
  const inline = show(createNamedIcon(glyphs))
  const before = [image(), inline()]
  word.set('two')
  expect([image(), inline()]).toEqual(before)
  expect(before.map((el) => el.className)).toEqual(['two', 'two'])

  icon.set('down')
  expect(image()).toBe(before[0])
  expect(image().getAttribute('src')).toBe('/down.svg')
  expect(inline().innerHTML).toContain('M2')
})
