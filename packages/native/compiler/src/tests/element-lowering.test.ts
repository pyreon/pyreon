import { createPluginScope } from '../plugin-scope'
import { type Binding, boundElement, madeElement, madeIdentifier } from '../binding'
import { describe, expect, it } from 'vitest'
import { chartsPlugin, transform } from './charts-plugin'
import { FIRST_PARTY_PLUGINS } from '../../../../../scripts/native-first-party-plugins'
import { coolgridPlugin, elementsPlugin } from './first-party-plugins'
import { createCompiler, type CompilerPlugin } from '../index'
import { createElementRegistry, type ElementLowering } from '../element-lowering'
import { createEmitContext, type EmitContext, type EmitContextBackend } from '../emit-context'
import type { JsxElementIR } from '../types'

const swift = (src: string) => transform(src, { target: 'swift' })
const kotlin = (src: string) => transform(src, { target: 'kotlin' })

/** `<tag>` as the parser leaves it: of the package `module`, or a name that nothing declares. */
const element = (tag: string, module?: string): JsxElementIR => {
  const binding: Binding = module === undefined ? { kind: 'free', written: tag } : { kind: 'package', module, name: tag, from: module, written: tag }

  return boundElement(tag, binding, [], [])
}

// The ui-system's two layout plugins, as the CLI loads them for an app that imports `@pyreon/elements` / `@pyreon/coolgrid`.
const UI_PLUGINS = [elementsPlugin, coolgridPlugin]
const builtIns = createElementRegistry(UI_PLUGINS)
// Every first-party plugin the CLI loads for an app that uses the library: the ui-system's own plus the charts one.
const withCharts = createElementRegistry([chartsPlugin, ...UI_PLUGINS])

describe('element lowering registry', () => {
  it('holds coolgrid and elements when their plugins are loaded; charts arrives only with its plugin', () => {
    expect(builtIns.find(element('Row'))?.module).toBe('@pyreon/coolgrid')
    expect(builtIns.find(element('Col'))?.module).toBe('@pyreon/coolgrid')
    expect(builtIns.find(element('Element'))?.module).toBe('@pyreon/elements')
    expect(builtIns.find(element('List'))?.module).toBe('@pyreon/elements')
    expect(builtIns.find(element('PieChart'))).toBeUndefined()
    expect(builtIns.find(element('Stack'))).toBeUndefined()
    // elements registers three lowerings: Element (→ Stack), List (→ a keyed Stack) and Text (→ the built-in text).
    expect(builtIns.entries.map((e) => e.owner)).toEqual(['@pyreon/elements', '@pyreon/elements', '@pyreon/elements', '@pyreon/coolgrid'])
    expect(withCharts.find(element('PieChart'))?.module).toBe('@pyreon/charts')
    expect(withCharts.entries.map((e) => e.owner)).toEqual(['@pyreon/charts', '@pyreon/elements', '@pyreon/elements', '@pyreon/elements', '@pyreon/coolgrid'])
  })

  it('an element is claimed by the export it stands for, under whatever name the file imports it', () => {
    const renamed = boundElement('R', { kind: 'package', module: '@pyreon/coolgrid', name: 'Row', from: '@pyreon/coolgrid', written: 'R' }, [], [])
    expect(builtIns.find(renamed)?.module).toBe('@pyreon/coolgrid')
    expect(builtIns.find(element('Row', '@pyreon/coolgrid/grid'))?.module).toBe('@pyreon/coolgrid')
    expect(builtIns.find(element('Row', '@acme/grid'))).toBeUndefined()
  })

  it("neither the app's own component nor a local of that name is claimed", () => {
    const own = { kind: 'app', file: '/app/Row.tsx', name: 'Row', is: 'component', from: './Row', written: 'Row' } as const
    expect(builtIns.find(boundElement('Row', own, [], []))).toBeUndefined()
    expect(builtIns.find(boundElement('Row', { kind: 'local', written: 'Row' }, [], []))).toBeUndefined()
  })

  it('a made element is claimed by its tag, except where it is a built-in one', () => {
    expect(builtIns.find(madeElement('Row', [], []))?.module).toBe('@pyreon/coolgrid')
    expect(builtIns.find(madeElement('Text', [], []))).toBeUndefined()
    expect(builtIns.find(element('Text', '@pyreon/elements'))?.module).toBe('@pyreon/elements')
  })

  it('rejects a second claim of one (module, tag) pair naming both owners, allows the same tag from another module', () => {
    const grid = (name: string, module: string) => ({
      name,
      elements: [{ module, tags: ['Row'], retag: (el: JsxElementIR) => el }],
    })
    expect(() => createElementRegistry([...UI_PLUGINS, grid('@acme/grid', '@pyreon/coolgrid')])).toThrow(
      /<Row> from @pyreon\/coolgrid is claimed by both "@pyreon\/coolgrid" and "@acme\/grid"/,
    )
    const both = createElementRegistry([...UI_PLUGINS, grid('@acme/grid', '@acme/grid')])
    expect(both.find(element('Row', '@acme/grid'))?.module).toBe('@acme/grid')
    expect(both.find(element('Row', '@pyreon/coolgrid'))?.module).toBe('@pyreon/coolgrid')
  })

  it('only Element is a style base (Container/Row/Col were never)', () => {
    expect(builtIns.isStyleBase('Element')).toBe(true)
    expect(builtIns.isStyleBase('Row')).toBe(false)
  })
})

describe('which element a tag is, through the full emit', () => {
  it('a Row imported from a user module is NOT claimed (both targets)', () => {
    const src = `import { Row } from './mine'
export function App() { return (<Row>Hi</Row>) }`
    expect(swift(src).code).not.toContain('HStack')
    expect(kotlin(src).code).not.toContain('Row(')
    expect(swift(src).code).toContain('Row {')
  })

  it('a same-named LOCAL component shadows the claim', () => {
    const src = `function Col(props: { children?: unknown }) { return <Text>x</Text> }
export function App() { return (<Col size={3}>Hi</Col>) }`
    expect(swift(src).code).not.toContain('containerRelativeFrame')
  })

  it('a sub-path import normalises to the package root and is claimed', () => {
    const src = `import { Row } from '@pyreon/coolgrid/grid'
export function App() { return (<Row>Hi</Row>) }`
    expect(swift(src).code).toContain('HStack')
  })

  it.each([
    ['a renamed import', `import { Row as R } from '@pyreon/coolgrid'\nexport function App() { return (<R>Hi</R>) }`],
    ['a namespace import', `import * as Grid from '@pyreon/coolgrid'\nexport function App() { return (<Grid.Row>Hi</Grid.Row>) }`],
    ['a constant', `import { Row } from '@pyreon/coolgrid'\nconst Line = Row\nexport function App() { return (<Line>Hi</Line>) }`],
  ])('%s is the element it stands for', (_how, src) => {
    const plain = `import { Row } from '@pyreon/coolgrid'\nexport function App() { return (<Row>Hi</Row>) }`
    expect(swift(src).code).toBe(swift(plain).code)
    expect(kotlin(src).code).toBe(kotlin(plain).code)
    expect(swift(src).code).toContain('HStack')
  })
})

describe('a third-party plugin claim via createCompiler({ plugins })', () => {
  const banner: ElementLowering = {
    module: '@acme/ui',
    tags: ['Banner'],
    emit: {
      swift: (el, ctx) => {
        const id = ctx.staticAttr(el, 'id')
        ctx.warn('Banner: custom swift emit')
        return `AcmeBanner(id: ${ctx.stringLiteral(String(id))}) {\n${ctx.pad(ctx.indent + 2)}${ctx.emit({ ...el, tag: 'Stack' }, ctx.indent + 2)}\n${ctx.pad()}}`
      },
    },
  }
  const acme = (elements: readonly ElementLowering[]): CompilerPlugin => ({
    name: '@acme/ui',
    apiVersion: 2,
    elements,
  })
  const SRC = `import { Banner } from '@acme/ui'
export function App() { return (<Banner id="top"><Text>Hi</Text></Banner>) }`

  it('emits through the facade on the claiming target and falls through on the other', () => {
    const compiler = createCompiler({ plugins: [acme([banner])] })
    const sw = compiler.transform(SRC, { target: 'swift' })
    expect(sw.code).toContain('AcmeBanner(id: "top") {')
    expect(sw.warnings).toContain('Banner: custom swift emit')
    // No `kotlin` function → the generic path (a component call) takes over.
    expect(compiler.transform(SRC, { target: 'kotlin' }).code).not.toContain('AcmeBanner')
  })

  it('the same tag from another module is left alone', () => {
    const compiler = createCompiler({ plugins: [acme([banner])] })
    const other = SRC.replace('@acme/ui', './mine')
    expect(compiler.transform(other, { target: 'swift' }).code).not.toContain('AcmeBanner')
  })

  it('a lowering that declines a shape falls back to the generic component call through ctx.generic, not back into itself', () => {
    const decliner: ElementLowering = {
      module: '@acme/ui',
      tags: ['Maybe'],
      emit: {
        swift: (el, ctx) => (ctx.staticAttr(el, 'ok') === true ? 'Group { }' : (ctx.warn('Maybe: declined'), ctx.generic(el))),
        kotlin: (el, ctx) => (ctx.staticAttr(el, 'ok') === true ? 'Box { }' : (ctx.warn('Maybe: declined'), ctx.generic(el))),
      },
    }
    const compiler = createCompiler({ plugins: [acme([decliner])] })
    const decline = `import { Maybe } from '@acme/ui'
export function App() { return (<Maybe><Text>Hi</Text></Maybe>) }`
    const accept = decline.replace('<Maybe>', '<Maybe ok>')
    for (const target of ['swift', 'kotlin'] as const) {
      const declined = compiler.transform(decline, { target })
      expect(declined.code, target).toContain('Maybe {')
      expect(declined.warnings, target).toContain('Maybe: declined')
      expect(compiler.transform(accept, { target }).code, target).toContain(target === 'swift' ? 'Group { }' : 'Box { }')
    }
  })

  it('stops claiming when the plugin is not part of the compiler', () => {
    expect(swift(SRC).code).not.toContain('AcmeBanner')
  })

  it('a retag re-enters dispatch (the claim becomes a canonical Stack)', () => {
    const compiler = createCompiler({
      plugins: [acme([{ module: '@acme/ui', tags: ['Panel'], retag: (el) => ({ ...el, tag: 'Stack' }) }])],
    })
    const out = compiler.transform(
      `import { Panel } from '@acme/ui'
export function App() { return (<Panel><Text>Hi</Text></Panel>) }`,
      { target: 'swift' },
    )
    expect(out.code).toContain('VStack')
  })
})

describe.each(['swift', 'kotlin'] as const)('%s: the element that a retag returns', (target) => {
  const plugin = (name: string, tag: string, to: string): CompilerPlugin => ({
    name,
    apiVersion: 2,
    elements: [{ module: name, tags: [tag], retag: (el) => ({ ...el, tag: to }) }],
  })
  const compile = (plugins: readonly CompilerPlugin[], tag: string) =>
    createCompiler({ plugins }).transform(`import { ${tag} } from '@acme/ui'\nimport { Text } from '@pyreon/primitives'\nexport function App() { return <${tag}><Text>a</Text></${tag}> }`, { target, filename: 'app.tsx' })

  it('is the built-in one, also where another plugin has an element of its name', () => {
    const alone = compile([plugin('@acme/ui', 'Panel', 'Stack')], 'Panel')

    expect(alone.code).toContain(target === 'swift' ? 'VStack' : 'Column')
    expect(compile([plugin('@acme/ui', 'Panel', 'Stack'), plugin('@other/ui', 'Stack', 'Inline')], 'Panel')).toEqual(alone)
  })

  it('stops the build where it is a component of the app that a plugin builds', () => {
    const card = `import { attrs } from '@pyreon/attrs'\nimport { Text } from '@pyreon/primitives'\nimport { Panel } from '@acme/ui'\nconst Card = attrs({ name: 'Card', component: Text })\nexport function App() { return <Panel>a</Panel> }`
    const compiler = createCompiler({ discovered: FIRST_PARTY_PLUGINS, plugins: [plugin('@acme/ui', 'Panel', 'Card')] })

    expect(() => compiler.transform(card, { target, filename: 'app.tsx' })).toThrow(/app\.tsx:5:32: .*the plugin "@acme\/ui" rewrites it to `<Card>`, which a plugin lowers too/s)
  })

  it('stops the build where it is an element of a plugin again, and names the element, its place and the plugin', () => {
    const itself = [plugin('@acme/ui', 'Panel', 'Panel')]
    const circle = [plugin('@acme/ui', 'Panel', 'Card'), plugin('@other/ui', 'Card', 'Panel')]

    for (const plugins of [itself, circle]) expect(() => compile(plugins, 'Panel')).toThrow(/app\.tsx:3:32: .*`<Panel>`: the plugin "@acme\/ui" rewrites it/s)
  })
})

describe.each(['swift', 'kotlin'] as const)('%s: an element that a plugin hands to ctx.emit', (target) => {
  const ui = (tag: string, emit: (el: JsxElementIR, ctx: EmitContext) => string): CompilerPlugin => ({
    name: '@acme/ui',
    apiVersion: 2,
    elements: [{ module: '@acme/ui', tags: [tag], styleBase: true, emit: { swift: emit, kotlin: emit } }],
  })
  const ownStack = `import { attrs } from '@pyreon/attrs'\nimport { Text } from '@pyreon/primitives'\nimport { Banner } from '@acme/ui'\n`
  const compile = (plugin: CompilerPlugin, source: string) =>
    createCompiler({ discovered: FIRST_PARTY_PLUGINS, plugins: [plugin] }).transform(source, { target, filename: 'app.tsx' })
  const stack = target === 'swift' ? /VStack\(alignment: \.leading\) \{\s+Text\("a"\)/ : /Column \{\s+Text\(text = "a"\)/

  it('is the built-in one where the plugin gave it another tag, also in a component of the app with that name', () => {
    const { code, warnings } = compile(
      ui('Banner', (el, ctx) => ctx.emit({ ...el, tag: 'Stack' })),
      `${ownStack}const Stack = attrs({ name: 'Stack', component: Banner })\nexport function App() { return <Stack><Text>a</Text></Stack> }`,
    )

    expect(code).toMatch(stack)
    expect(warnings).toEqual([])
  })

  it('is the built-in one where the plugin says so', () => {
    const acmeStack = ui('Stack', (el, ctx) => ctx.emit(madeElement('Stack', el.attrs, el.children, el)))

    expect(compile(acmeStack, `import { Stack } from '@acme/ui'\nimport { Text } from '@pyreon/primitives'\nexport function App() { return <Stack><Text>a</Text></Stack> }`).code).toMatch(stack)
  })

  it('stays the one of the app where the plugin only passes it on', () => {
    const { code } = compile(
      ui('Banner', (el, ctx) => ctx.emit({ ...el, tag: 'Inline', attrs: [] })),
      `${ownStack}import { Element } from '@pyreon/elements'\nconst Stack = attrs({ name: 'Stack', component: Element }).attrs({ gap: 8 })\nexport function App() { return <Banner><Stack><Text>a</Text></Stack></Banner> }`,
    )

    expect(code).toMatch(target === 'swift' ? /HStack[^]*VStack\(alignment: \.leading, spacing: 40\)/ : /Row[^]*spacedBy\(40\.dp\)/)
  })

  it('stops the build where it is the one that `emit` was given', () => {
    for (const same of [(el: JsxElementIR) => el, (el: JsxElementIR) => ({ ...el })]) {
      expect(() => compile(ui('Banner', (el, ctx) => ctx.emit(same(el))), `${ownStack}export function App() { return <Banner><Text>a</Text></Banner> }`)).toThrow(
        /app\.tsx:4:32: .*`<Banner>`: the plugin "@acme\/ui" passes the element that its `emit` was given to `ctx\.emit`.*Use `ctx\.generic`/s,
      )
    }
  })
})

describe('EmitContext', () => {
  const el: JsxElementIR = madeElement('X', [], [])
  const calls: string[] = []
  const backend: EmitContextBackend = {
    emit: (e, indent) => {
      calls.push(`emit:${e.tag}@${indent}`)
      return 'out'
    },
    staticAttr: (_e, name) => (name === 'a' ? 'v' : undefined),
    stringLiteral: (v) => JSON.stringify(v),
    identifier: (n) => `_${n}`,
    warn: (m) => {
      calls.push(`warn:${m}`)
    },
    expr: () => '',
    exprAs: () => '',
    scope: () => createPluginScope(),
    stringAttr: (_e, name, indent) => (name === 's' ? `s@${indent}` : undefined),
    layoutModifiers: () => '.m()',
    action: (_h, indent) => `act@${indent}`,
    constExpr: (name) => (name === 'K' ? { kind: 'literal', value: 1 } : undefined),
    colorScope: () => ({ mode: 'dark' }),
  }

  it('defaults indentation to the element and delegates to the backend', () => {
    const ctx = createEmitContext('kotlin', backend, 4)
    expect(ctx.target).toBe('kotlin')
    expect(ctx.pad()).toBe('    ')
    expect(ctx.pad(2)).toBe('  ')
    expect(ctx.emit(el)).toBe('out')
    expect(ctx.emit(el, 6)).toBe('out')
    expect(ctx.staticAttr(el, 'a')).toBe('v')
    expect(ctx.staticAttr(el, 'b')).toBeUndefined()
    expect(ctx.stringLiteral('q')).toBe('"q"')
    expect(ctx.ident('x')).toBe('_x')
    ctx.warn('w')
    expect(calls).toEqual(['emit:X@4', 'emit:X@6', 'warn:w'])
  })

  it('the members both targets share delegate with the context indentation as the default', () => {
    const ctx = createEmitContext('kotlin', backend, 4)
    expect(ctx.stringAttr(el, 's')).toBe('s@4')
    expect(ctx.stringAttr(el, 's', 8)).toBe('s@8')
    expect(ctx.stringAttr(el, 'none')).toBeUndefined()
    expect(ctx.layoutModifiers(el)).toBe('.m()')
    expect(ctx.action(madeIdentifier('h'))).toBe('act@4')
    expect(ctx.action(madeIdentifier('h'), 2)).toBe('act@2')
    expect(ctx.constExpr('K')).toEqual({ kind: 'literal', value: 1 })
    expect(ctx.constExpr('nope')).toBeUndefined()
    expect(ctx.colorScope<{ mode: string }>()?.mode).toBe('dark')
  })
})
