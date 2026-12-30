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

describe('a function given to a flow by its name', () => {
  it.each(TARGETS.flatMap((target) => Object.keys(COLOR).map((form) => [target, form] as const)))('%s: nodeColor of %s is the same as the arrow written there', (target, form) => {
    const named = emitted(app(COLOR[form as keyof typeof COLOR], 'nodeColor={color}'), target)
    const inline = emitted(app('', `nodeColor={(n) => (n.id === 'a' ? '#ff0000' : '#ffffff')}`), target)

    expect(minimapOf(named.code)).not.toBe('')
    expect(minimapOf(named.code)).toBe(minimapOf(inline.code))
    expect(named.warnings).toEqual(inline.warnings)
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
    expect(refused(app(base, 'nodeColor={color}', `const base = 'mine'`))).toContain(`it reads \`base\` of the file, which \`Board\` has another one of. ${inline}`)
    expect(refused(app(`function color(n: FlowNode, other = '#ffffff'): string { return n.id === 'a' ? '#ff0000' : other }`, 'nodeColor={color}'))).toContain(`one of its parameters has a default value. ${inline}`)
  })

  it.each(TARGETS)('%s: a function of another file is refused, one without parameters is not', (target) => {
    const dir = mkdtempSync(join(tmpdir(), 'pyreon-flow-callbacks-'))
    try {
      const colors = `export function color(n: { id: string }): string { return n.id === 'a' ? '#ff0000' : '#ffffff' }\nexport function opened(): void { console.log('opened') }\n`
      const board = (minimap: string): string => app(`import { color, opened } from './Colors'`, minimap, 'onMount(() => { flow.onNodeClick(opened) })')
      const files = ['Colors.tsx', 'Board.tsx'].map((name) => join(dir, name))
      const compile = (minimap: string): string => {
        writeFileSync(files[0]!, colors)
        writeFileSync(files[1]!, board(minimap))

        return transform(board(minimap), { target, filename: files[1]!, compiledModules: files }).code!
      }

      expect(() => compile('nodeColor={color}')).toThrow('it is declared in another file, where its parameter has another type')
      expect(compile('nodeColor="#ff0000"')).toContain('opened()')
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  it.each(TARGETS)('%s: a function with a type of its own may be called elsewhere', (target) => {
    const { code, warnings } = emitted(app(COLOR['the parts it reads'], 'nodeColor={color}', `const first = color({ id: 'a' })`).replace('</Flow>\n', '<Text>{first}</Text></Flow>\n'), target)

    expect(warnings).toEqual([])
    expect(code).toMatch(/\bfunc? color\(/)
  })

  it.skipIf(!isSwiftcAvailable())('compiles in Swift', () => {
    for (const source of [app(COLOR['a node of the package'], 'nodeColor={color}'), LISTENERS]) {
      const v = validateSwiftWithStubs(emitted(source, 'swift').code)
      expect(v.ok, v.error ?? '').toBe(true)
    }
  })

  it.skipIf(!isKotlincAvailable())('compiles in Kotlin', () => {
    for (const source of [app(COLOR['a node of the package'], 'nodeColor={color}'), LISTENERS]) {
      const v = validateKotlin(emitted(source, 'kotlin').code)
      expect(v.ok, v.error ?? '').toBe(true)
    }
  })
})
