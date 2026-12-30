/**
 * Contract for `scripts/check-props-follow.ts`: it reports a place of a published
 * package that reads a prop once, and leaves alone what follows a signal.
 */
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { componentsOf, findReadsOnce, hasJsx, namesUsedIn, report, scannedPackages } from '../../../../../scripts/check-props-follow'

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
    ['spread from one prop', "return h('div', { ...props.attrs, role: 'x' })", '2 spread ...props.attrs'],
    ['copied with Object.assign()', "const all = Object.assign({ a: 1 }, props)\nreturn all", '2 spread ...props'],
    ['spread from a splitProps() part', "const [, rest] = splitProps(props, ['a'])\nreturn { ...rest }", '3 spread ...rest'],
  ])('%s', (_label, body, expected) => {
    expect(inComponent(body)).toEqual([expected])
  })

  it.each([
    ['a name that ends in Props', 'boxProps: Box'],
    ['a type that ends in Props', 'boxProps: BoxProps<T>'],
    ['a default value', 'boxProps: P = {}'],
  ])('in an arrow function, with %s', (_label, param) => {
    expect(found(`const Box = (${param}) => h('div', { class: boxProps.class })`)).toEqual(['1 read class'])
  })

  it('with any name, when the type says that they are props', () => {
    expect(found("const Box = (p: BoxProps) => h('div', { class: p.class })")).toEqual(['1 read class'])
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

describe('componentsOf', () => {
  it('gives the exported functions with a capital letter', () => {
    const text = 'export function Box() { return <b /> }\nexport const make = () => <b />\nfunction Inner() { return <b /> }\nexport function useBox() {}'
    expect(componentsOf('a.tsx', text)).toEqual(['Box'])
    expect(componentsOf('a.ts', 'export function Box() {}')).toEqual([])
  })

  it('and those that are a const or stand in a list of exports, under the name for the app', () => {
    const list = 'function Box() { return <b /> }\nconst _Box = nativeCompat(Box)\nconst Context = createContext()\nexport { _Box as Box, Context }'
    expect(componentsOf('a.tsx', list)).toEqual(['Box'])
    expect(componentsOf('a.tsx', "export const Box = () => <b />\nexport const Size = 2\nexport { Row } from './row'")).toEqual(['Box'])
  })
})

describe('namesUsedIn', () => {
  it('gives what the code uses, by the name that is exported', () => {
    expect(namesUsedIn('a.test.tsx', "import { Math as Formula, Row } from '../x'\nfollows(Formula)\nconst page = <Box />")).toEqual(['follows', 'Math', 'page', 'Box'])
  })

  it('but not an import, a text, a comment or a key', () => {
    expect(namesUsedIn('a.test.ts', "import { Box } from '../box'\n// Box\nit('<Box>', { Box: 1 })")).toEqual(['it'])
  })
})

describe('a package of another repo', () => {
  let root = ''

  afterEach(() => rmSync(root, { recursive: true, force: true }))

  const reportOf = (config: string, test = '') => {
    root = mkdtempSync(join(tmpdir(), 'pyreon-props-follow-'))
    const folder = join(root, 'packages/fundamentals/box')
    mkdirSync(join(folder, 'src/tests'), { recursive: true })
    writeFileSync(join(folder, 'package.json'), '{}')
    writeFileSync(join(folder, 'vl-tools.config.mjs'), config)
    writeFileSync(join(folder, 'src/box.tsx'), 'export function Box(props: BoxProps) { return <b class={props.class} /> }')
    writeFileSync(join(folder, 'src/tests/follows.test.ts'), test)
    const { notCompiled, notSwept } = report(root)

    return { notCompiled, notSwept }
  }
  const compiled = 'export default { build: { plugins: [ownJsx()] } }'

  it('with JSX needs the compiler, and a call in a comment is none', () => {
    const missing = { notCompiled: ['packages/fundamentals/box'], notSwept: [] }
    expect(reportOf('export default {}')).toEqual(missing)
    expect(reportOf('// ownJsx()\nexport default {}')).toEqual(missing)
  })

  it('that is compiled needs a follow test for every component', () => {
    expect(reportOf(compiled)).toEqual({ notCompiled: [], notSwept: ['packages/fundamentals/box#Box'] })
    expect(reportOf(compiled, 'follows(Box, samples)')).toEqual({ notCompiled: [], notSwept: [] })
  })
})

describe('the packages of this repo', () => {
  it('are the published ones that run in a browser', () => {
    const packages = scannedPackages()
    for (const name of ['core/primitives', 'fundamentals/calendar', 'ui-system/elements', 'zero/zero']) expect(packages).toContain(`packages/${name}`)
    for (const name of ['tools/react-compat', 'native/compiler', 'internals/test-utils']) expect(packages).not.toContain(`packages/${name}`)
  })

  it('read no prop once', () => {
    const { files, reads, notCompiled, notSwept, problems } = report()
    expect(files).toBeGreaterThan(200)
    expect({ reads, notCompiled, notSwept, problems }).toEqual({ reads: [], notCompiled: [], notSwept: [], problems: [] })
  })
})
