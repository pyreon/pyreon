import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { isKotlincAvailable, isSwiftcAvailable } from '../validate'
import { transform, validateKotlin, validateSwiftWithStubs } from './first-party-plugins'

/**
 * `<MiniMap nodeColor={color} />` and `flow.onNodeClick(open)` with a function given by its name: the runtime calls it
 * with its own node, so the function may take a `FlowNode`, only the parts of one that it reads, or no type at all.
 */

const HEAD = `import { onMount } from '@pyreon/core'
import { createFlow, Flow, MiniMap } from '@pyreon/flow'
import type { FlowNode } from '@pyreon/flow'
import { Text } from '@pyreon/primitives'
`

const app = (declarations: string, minimap: string, inside = ''): string => `${HEAD}${declarations}
export function Board() {
  const flow = createFlow({ nodes: [{ id: 'a', position: { x: 0, y: 0 }, data: { label: 'a' } }], edges: [] })
  ${inside}
  return <Flow instance={flow}><MiniMap ${minimap} /></Flow>
}
`

const COLOR = {
  'the parts it reads': `function color(n: { id: string }): string { return (n.id === 'a' ? '#ff0000' : '#ffffff') }`,
  'a node of the package': `function color(n: FlowNode): string { return (n.id === 'a' ? '#ff0000' : '#ffffff') }`,
  'an arrow with a type': `const color = (n: { id: string }) => (n.id === 'a' ? '#ff0000' : '#ffffff')`,
  'an arrow without a type': `const color = (n) => (n.id === 'a' ? '#ff0000' : '#ffffff')`,
}

const TARGETS = ['swift', 'kotlin'] as const

const emitted = (source: string, target: 'swift' | 'kotlin'): { code: string; warnings: string[] } => {
  const { code, warnings } = transform(source, { target })

  return { code: code!, warnings: [...(warnings ?? [])] }
}

/** The line that gives the minimap its colours. */
const minimapOf = (code: string): string => code.split('\n').find((line) => line.includes('nodeColor')) ?? ''

const LISTENERS = app(
  `function open(n: FlowNode): void { console.log('open-' + n.id) }`,
  'nodeColor={color}',
  `const color = (n: { id: string }) => (n.id === 'a' ? '#ff0000' : '#ffffff')
  const isFirst = (n: FlowNode) => n.id === 'a'
  onMount(() => { flow.onNodeClick(open) })
  const firsts = () => flow.nodes().filter(isFirst).length`,
).replace('<Flow instance', '<><Text>{String(firsts())}</Text><Flow instance').replace('</Flow>\n', '</Flow></>\n')

/** Arrows at the top of a file that return nothing. */
const TOP = `const open = (n: FlowNode) => { console.log('open-' + n.id) }
const show = (n: { id: string }) => { console.log(n.id); console.log('shown') }
const close = () => { console.log('close') }`

/** `limit` is a constant of the file and a prop: a function that stands there by its name reads its own. */
const LONG = `${HEAD}const limit = 2
function isLong(s: string): boolean { return s.length === limit }
const isFirst = (n: { id: string }) => n.id === 'a'
export function Board(props: { limit: number }) {
  const flow = createFlow({ nodes: [{ id: '😀', position: { x: 0, y: 0 }, data: { label: 'a' } }], edges: [] })
  const count = () => CHAIN.length
  return <><Text>{String(count() + props.limit)}</Text><Flow instance={flow} /></>
}
`

/** What both compilers take. */
const BUILT = [app(COLOR['a node of the package'], 'nodeColor={color}'), LISTENERS, app(TOP, 'nodeColor="#ff0000"', 'onMount(() => { flow.onNodeClick(open); flow.onEdgeClick(show); flow.onPaneClick(close) })'), LONG.replace('CHAIN', 'flow.nodes().map((n) => n.id).filter(isLong)')]

describe('a function given to a flow by its name', () => {
  it.each(TARGETS.flatMap((target) => Object.keys(COLOR).map((form) => [target, form] as const)))('%s: nodeColor of %s is the same as the arrow written there', (target, form) => {
    const named = emitted(app(COLOR[form as keyof typeof COLOR], 'nodeColor={color}'), target)
    const inline = emitted(app('', `nodeColor={(n) => (n.id === 'a' ? '#ff0000' : '#ffffff')}`), target)

    expect(minimapOf(named.code)).not.toBe('')
    expect(minimapOf(named.code)).toBe(minimapOf(inline.code))
    expect(named.warnings).toEqual(inline.warnings)
  })

  it.each(TARGETS)('%s: an arrow at the top of the file that returns nothing is one too', (target) => {
    const boardOf = (code: string): string => code.slice(code.search(/(?:struct|fun) Board\b/))
    const wire = (declaration: string): string => app(declaration, 'nodeColor="#ff0000"', 'onMount(() => { flow.onNodeClick(open) })')
    const inline = emitted(app('', 'nodeColor="#ff0000"', `onMount(() => { flow.onNodeClick((n) => { console.log('open-' + n.id) }) })`), target)

    for (const type of ['n: FlowNode', 'n: { id: string }', 'n']) {
      const named = emitted(wire(`const open = (${type}) => { console.log('open-' + n.id) }`), target)

      expect(boardOf(named.code)).toBe(boardOf(inline.code))
      expect(named.code).not.toMatch(/(?:let|val) `?open\b/)
      expect(named.warnings).toEqual([])
    }
    expect(emitted(wire(`const open = () => { console.log('open') }`), target).code).toMatch(/onNodeClick\(\{ _ (?:in|->) `?open`?\(\) \}\)/)
  })

  it.each(TARGETS)('%s: a list that holds something else than nodes takes the function by its name', (target) => {
    const filtered = (chain: string): string => {
      const { code, warnings } = emitted(LONG.replace('CHAIN', chain), target)
      expect(warnings).toEqual([])

      return code.split('\n').find((line) => line.includes('count()')) ?? ''
    }
    const byName = target === 'swift' ? '.filter(isLong)' : '.filter(::isLong)'

    expect(filtered('flow.nodes().map((n) => n.id).filter(isLong)')).toContain(byName)
    expect(filtered('flow.nodes().filter(isFirst).map((n) => n.id).filter(isLong)')).toContain(byName)
    expect(filtered('flow.selectedNodes().filter(isLong)')).toContain(byName)
    for (const chain of ['flow.nodes()', 'flow.nodes.peek()', '(flow.nodes()).slice(0, 1)', `flow.getIncomers('a')`]) expect(filtered(`${chain}.filter(isFirst)`)).not.toContain('isFirst')
    expect(filtered('flow.nodes().filter(isFirst).filter(isFirst)')).not.toContain('isFirst')
  })

  it.each(TARGETS)('%s: a listener and a filter take one too', (target) => {
    const { code, warnings } = emitted(LISTENERS, target)

    expect(warnings).toEqual([])
    expect(code).not.toMatch(/onNodeClick\(\(?(?:open|::open)\)?\)/)
    expect(code).not.toContain('isFirst')
  })

  it('swift: a listener that takes nothing names what it is given, the function of `batch` is given nothing', () => {
    const close = 'const close = () => { console.log("closed") }'
    const { code, warnings } = emitted(app('', 'nodeColor="#ff0000"', `${close}\n  onMount(() => { flow.onPaneClick(() => close()); flow.onNodeClick(close); flow.batch(() => close()) })`), 'swift')

    expect(warnings).toEqual([])
    expect(code).toMatch(/onPaneClick\(\{ _ in\s+close\(\)/)
    expect(code).toMatch(/onNodeClick\(\{ _ in\s+close\(\)/)
    expect(code).toMatch(/batch\(\{\s+close\(\)/)
  })

  it.each(TARGETS)('%s: the build stops where the function cannot be written out, and names the line', (target) => {
    const refused = (source: string): string => {
      try {
        transform(source, { target, filename: 'Board.tsx' })
      } catch (e) {
        return (e as Error).message
      }

      return 'built'
    }
    const inline = 'Write the arrow inline: `(value) => …`.'

    expect(refused(app(COLOR['a node of the package'], 'nodeColor={color}', `const first = () => color({ id: 'a', position: { x: 0, y: 0 }, data: {} })`))).toMatch(new RegExp(String.raw`Board\.tsx:8:\d+: .*it is used here too, where its parameter has no native type\. ${inline.replace(/[()]/g, '\\$&')}`))
    const base = `const base = '#ff0000'\nfunction color(n: FlowNode): string { return n.id === 'a' ? base : '#ffffff' }`
    expect(refused(app(base, 'nodeColor={color}', `const base = 'mine'`))).toContain(`it reads \`base\`, which is something else in this place. ${inline}`)
    expect(refused(app(`function color(n: FlowNode, other = '#ffffff'): string { return n.id === 'a' ? '#ff0000' : other }`, 'nodeColor={color}'))).toContain(`one of its parameters has a default value. ${inline}`)
  })

  it.each(TARGETS)('%s: a function of another file is refused, one without parameters is not', (target) => {
    const dir = mkdtempSync(join(tmpdir(), 'pyreon-flow-callbacks-'))
    try {
      const colors = `export function color(n: { id: string }): string { return n.id === 'a' ? '#ff0000' : '#ffffff' }
export function opened(): void { console.log('opened') }
export const show = (n: { id: string }) => { console.log(n.id) }
export const closed = () => { console.log('closed') }
export const isLong = (s: string) => s.length === 2
`
      const board = (minimap: string, listener = 'opened'): string =>
        app(`import { closed, color, isLong, opened, show } from './Colors'`, minimap, `onMount(() => { flow.onNodeClick(${listener}); flow.onPaneClick(closed); console.log(String(flow.nodes().map((n) => n.id).filter(isLong).length)) })`)
      const files = ['Colors.tsx', 'Board.tsx'].map((name) => join(dir, name))
      const compile = (...args: Parameters<typeof board>): string => {
        writeFileSync(files[0]!, colors)
        writeFileSync(files[1]!, board(...args))

        return transform(board(...args), { target, filename: files[1]!, compiledModules: files }).code!
      }
      const refused = 'it is declared in another file, where its parameter has another type'

      expect(() => compile('nodeColor={color}')).toThrow(refused)
      expect(() => compile('nodeColor="#ff0000"', 'show')).toThrow(refused)
      const code = compile('nodeColor="#ff0000"')
      expect(code).toContain('opened()')
      expect(code).toContain('closed()')
      expect(code).toMatch(/\.filter\((?:::)?isLong\)/)
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  it.each(TARGETS)('%s: a function with a type of its own may be called elsewhere', (target) => {
    const { code, warnings } = emitted(app(COLOR['the parts it reads'], 'nodeColor={color}', `const first = color({ id: 'a' })`).replace('</Flow>\n', '<Text>{first}</Text></Flow>\n'), target)

    expect(warnings).toEqual([])
    expect(code).toMatch(/\bfunc? color\(/)
  })

  it.each(TARGETS)('%s: a parameter around the place is the parameter, whatever the file calls so', (target) => {
    const { code } = emitted(app(`function open(n: FlowNode): void { console.log('of the file ' + n.id) }`, 'nodeColor="#ff0000"', `const wire = (open: () => void) => { flow.onNodeClick(open) }\n  onMount(() => { wire(() => console.log('of the call')) })`), target)

    expect(code).toMatch(/onNodeClick\([^\n]*\bopen\b/)
    expect(code).not.toMatch(/onNodeClick\([^)]*of the file/s)
  })

  it.each(TARGETS)('%s: a prop of the same name does not hide the function of the file', (target) => {
    const source = app(`function open(n: FlowNode): void { console.log('of the file ' + n.id) }`, 'nodeColor={props.open}', 'onMount(() => { flow.onNodeClick(open) })').replace('Board()', 'Board(props: { open: string })')
    const { code, warnings } = emitted(source, target)

    expect(warnings).toEqual([])
    expect(code.slice(code.indexOf('onNodeClick('))).toMatch(/^onNodeClick\(\{[^}]*of the file/)
  })

  it.each(TARGETS)('%s: a function that reads what a parameter around the place hides stops the build', (target) => {
    const source = app(`const base = 'of the file '\nfunction open(n: FlowNode): void { console.log(base + n.id) }`, 'nodeColor="#ff0000"', `const wire = (base: string) => { flow.onNodeClick(open); console.log(base) }\n  onMount(() => { wire('x') })`)

    expect(() => emitted(source, target)).toThrow('it reads `base`, which is something else in this place')
  })

  it.each(TARGETS)('%s: another name that is only spelled the same is no second use', (target) => {
    const { code, warnings } = emitted(app(COLOR['a node of the package'], 'nodeColor={color}', `const shout = (color: string) => color + '!'`).replace('</Flow>\n', `<Text>{shout('red')}</Text></Flow>\n`), target)

    expect(warnings).toEqual([])
    expect(minimapOf(code)).toContain('#ff0000')
  })

  it.each(TARGETS)('%s: what is called `flow` or `MiniMap` in the app itself takes its functions as any other', (target) => {
    const own = `import { createFlow, Flow } from '@pyreon/flow'
import { Text } from '@pyreon/primitives'
const isBig = (n: number) => n > 1
const color = (n: { id: string }) => n.id
function MiniMap(props: { nodeColor: (n: { id: string }) => string }) { return <Text>{props.nodeColor({ id: 'a' })}</Text> }
export function Board() {
  const flow = createFlow({ nodes: [{ id: 'a', position: { x: 0, y: 0 }, data: { label: 'a' } }], edges: [] })
  const lists = [[1, 2], [3]]
  const counts = lists.map((flow) => flow.filter(isBig).length)
  return <><Flow instance={flow} /><MiniMap nodeColor={color} /><Text>{counts.length}</Text></>
}
`
    const { code } = emitted(own, target)

    expect(code).toMatch(/flow\.filter\((?:::)?isBig\)/)
    expect(code).toMatch(/MiniMap_?\(nodeColor(?: =|:) (?:::)?color\)/)
  })

  it.skipIf(!isSwiftcAvailable())('compiles in Swift', () => {
    for (const source of BUILT) {
      const v = validateSwiftWithStubs(emitted(source, 'swift').code)
      expect(v.ok, v.error ?? '').toBe(true)
    }
  })

  it.skipIf(!isKotlincAvailable())('compiles in Kotlin', () => {
    for (const source of BUILT) {
      const v = validateKotlin(emitted(source, 'kotlin').code)
      expect(v.ok, v.error ?? '').toBe(true)
    }
  })
})
