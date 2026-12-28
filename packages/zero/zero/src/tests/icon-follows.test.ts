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
import { mount } from '@pyreon/runtime-dom'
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
    h('svg', mergeProps<object>({ viewBox: '0 0 10 10' }, props), h('path', { d: path }))

const markup = (path: string) => `<svg viewBox="0 0 10 10"><path d="${path}"></path></svg>`

const onHost: Partial<Samples<IconProps>> = {
  class: ['one', 'two'],
  style: ['width: 1px', 'width: 2px'],
  title: ['one', 'two'],
  id: ['one', 'two'],
  'aria-label': ['one', 'two'],
}

const onSvg: Partial<Samples<IconProps>> = { ...onHost, fill: ['red', 'blue'], viewBox: ['0 0 1 1', '0 0 2 2'] }

it('<Icon> follows every prop', async () => {
  expect(await check<IconProps>(Icon, { ...onHost, svg: [markup('M1'), markup('M2')] }, { svg: markup('M1') })).toEqual([])
  expect(await check<IconProps>(Icon, { ...onSvg, as: [glyph('M1'), glyph('M2')] }, { as: glyph('M1') })).toEqual([])
})

it('a createIcon() component follows every prop', async () => {
  expect(await check(createIcon(markup('M1')), onHost)).toEqual([])
  expect(await check(createIcon(glyph('M1')), onSvg)).toEqual([])
})

const files = { up: '/up.svg', down: '/down.svg' }
const glyphs = { up: markup('M1'), down: markup('M2') }
const name = { values: ['up', 'down'], optional: false } as const

it.each([
  ['inline', createNamedIcon(glyphs), { ...onHost, name }],
  ['image', createNamedIcon(files, { mode: 'image' }), { ...onHost, name, alt: ['one', 'two'] }],
] as const)('a createNamedIcon() component follows every prop, %s', async (_mode, component, samples) => {
  expect(await check<NamedIconProps<typeof files>>(component, samples as never, { name: 'up' })).toEqual([])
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
