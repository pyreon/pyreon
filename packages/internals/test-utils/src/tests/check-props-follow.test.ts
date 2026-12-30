/**
 * Contract for `scripts/check-props-follow.ts`: it reports a place of a published
 * package that reads a prop once, and leaves alone what follows a signal.
 */
import { describe, expect, it } from 'vitest'
import { findReadsOnce, hasJsx, report, scannedPackages } from '../../../../../scripts/check-props-follow'

const found = (text: string, file = 'packages/x/y/src/a.tsx') => findReadsOnce(file, text).map((f) => `${f.line} ${f.kind} ${f.prop}`)
const inComponent = (body: string) => found(`function Box(props: BoxProps) {\n${body}\n}`)

describe('findReadsOnce reports a prop that is read once', () => {
  it.each([
    ['handed to h()', "return h('div', { class: props.class })", '2 read class'],
    ['inside an expression', "return h('div', { title: props.title ?? 'x' })", '2 read title'],
    ['inside a template string', 'return h(Panel, { label: `${props.label}!` })', '2 read label'],
    ['behind a cast', "return h('div', { id: (props as Own).id })", '2 read id'],
    ['of an object inside the props', "return h('div', { style: { width: props.width } })", '2 read width'],
    ['of a splitProps() part', "const [own, rest] = splitProps(props, ['a'])\nreturn h('div', { title: rest.title })", '3 read title'],
    ['of a mergeProps() result', "const all = mergeProps({ a: 1 }, props)\nreturn h('div', { title: all.title })", '3 read title'],
    ['of another name for the props', "const p = props\nreturn h('div', { title: p.title })", '3 read title'],
    ['in an object with a name', 'const extra = { title: props.title }\nreturn h(Panel, mergeProps(props, extra))', '2 read title'],
    ['in an object that is spread', "const extra = { title: props.title }\nreturn h('div', { ...extra, role: 'x' })", '2 read title'],
    ['in a call of mergeProps()', "const all = mergeProps(props, { title: props.title })\nreturn h('div', all)", '2 read title'],
    ['as a child', "return h('p', null, props.label)", '2 child label'],
    ['inside a child', "return h('p', null, props.icon ? h('i', null) : null)", '2 child icon'],
    ['spread into h()', "return h('div', { ...props, role: 'x' })", '2 spread ...props'],
    ['spread into an object', 'const all = { a: 1, ...props }\nreturn all', '2 spread ...props'],
    ['spread from a splitProps() part', "const [, rest] = splitProps(props, ['a'])\nreturn { ...rest }", '3 spread ...rest'],
  ])('%s', (_label, body, expected) => {
    expect(inComponent(body)).toEqual([expected])
  })

  it('in an arrow function, and with a name that ends in Props', () => {
    expect(found("const Box = (boxProps: BoxProps) => h('div', { class: boxProps.class })")).toEqual(['1 read class'])
  })
})

describe('findReadsOnce does not report', () => {
  it.each([
    ['an accessor', "return h('div', { class: () => props.class })"],
    ['a getter', 'return h(Panel, { get label() { return props.label } })'],
    ['a key, a ref, the element itself and an event handler', "return h(Styled, { key: props.id, ref: props.ref, as: props.tag, onClick: props.onClick })"],
    ['the children', "return h('p', { children: props.children }, props.children ?? 'Send')"],
    ['a child that is a function', "return h('p', null, () => props.label)"],
    ['an object that is no props', 'const options = { size: props.size }\nconst chart = useChart(options)\nreturn h(Canvas, { chart })'],
    ['a spread of JSX, which the compiler binds', 'return <div {...props} />'],
    ['mergeProps()', "return h('div', mergeProps(props, { role: 'x' }))"],
    ['a spread that runs again', "return h('div', { style: () => ({ ...props }) })"],
    ['an object that is not the props', "const theme = useTheme()\nreturn h('div', { ...theme, class: theme.class })"],
    ['a value that does not come from the props', "return h('div', { class: 'x', title: name() })"],
  ])('%s', (_label, body) => {
    expect(inComponent(body)).toEqual([])
  })

  it('a function without props', () => {
    expect(found("const make = (options: Options) => h('div', { class: options.class, ...options })")).toEqual([])
  })
})

describe('hasJsx', () => {
  it.each([
    ['an element', 'export const a = () => <b>x</b>', true],
    ['a fragment', 'export const a = () => <>x</>', true],
    ['a generic call and text that looks like JSX', "export const a = pick<Item>(list)\nexport const b = '<b>x</b>'", false],
  ])('%s', (_label, text, expected) => {
    expect(hasJsx('a.tsx', text)).toBe(expected)
  })
})

describe('the packages of this repo', () => {
  it('are the published ones that run in a browser', () => {
    const packages = scannedPackages()
    for (const name of ['core/primitives', 'fundamentals/calendar', 'ui-system/elements', 'zero/zero']) expect(packages).toContain(`packages/${name}`)
    for (const name of ['tools/react-compat', 'native/compiler', 'internals/test-utils']) expect(packages).not.toContain(`packages/${name}`)
  })

  it('read no prop once', () => {
    const { files, reads, notCompiled, problems } = report()
    expect(files).toBeGreaterThan(200)
    expect({ reads, notCompiled, problems }).toEqual({ reads: [], notCompiled: [], problems: [] })
  })
})
