// A prop that an app gives with a signal in it (`class={wide() ? 'wide' : ''}`) follows the signal in every component
// that we publish.
//
// In an app our compiler sees to that: it writes `class={props.class}` as `class: () => props.class`. In a package
// three spellings read the prop ONCE, when the component runs, and nothing says so:
//   - JSX, when the package is built with a plain JSX transform. So a package with JSX compiles it with our compiler
//     (`ownJsx()` in its `vl-tools.config.mjs`), or is in JSX_WITHOUT_COMPILER with a reason and a test;
//   - `h('div', { class: props.class })`. Write `class: () => props.class`, or a getter;
//   - `{ ...props }`, which reads every prop. Write `mergeProps(props, { … })`.
// The same goes for a child: `h('p', null, props.label)`. Write `() => props.label`.
//
// It knows the props by where they come from: a first parameter called `props` (or `…Props`), and what `splitProps`,
// `mergeProps`, `omit` or `pick` make of it. A destructured parameter is found by `pyreon/no-props-destructure`. It does
// not see a value on its way through a `const` (`const size = props.size`), which is how a component reads a setting.
//
// Static: it parses the shipped source, and runs in `validate-fast` in about a second.

import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative, sep } from 'node:path'
import { parseSync } from 'oxc-parser'
import { usesOwnJsx } from './own-jsx.mjs'

const REPO = join(import.meta.dirname, '..')

/** Packages whose JSX is not compiled, each with the tests that put a signal behind its props. */
export const JSX_WITHOUT_COMPILER: Readonly<Record<string, { why: string; tests: readonly string[] }>> = {
  'packages/fundamentals/query': {
    why: 'its only JSX is the empty <div> that the devtools of TanStack fill',
    tests: [],
  },
  'packages/ui-system/elements': {
    why: 'three places of JSX (Overlay, Portal, the context of an overlay) hand on what is made once; everything that can change goes through h() with getters',
    tests: ['src/__tests__/follows.test.ts', 'src/__tests__/Overlay-follows.test.tsx'],
  },
  'packages/ui-system/kinetic': {
    why: 'its JSX chooses the part to render; the props of the element go through h() with getters',
    tests: ['src/__tests__/live-props.test.tsx', 'src/__tests__/live-class-style.test.tsx'],
  },
  'packages/zero/zero': {
    why: 'its JSX has only fixed attributes; the components that an app gives props are written with h()',
    tests: ['src/tests/icon-follows.test.ts', 'src/tests/image-follows.test.ts', 'src/tests/script-follows.test.ts', 'src/tests/meta-follows.test.ts'],
  },
}

/** Places that read a prop once on purpose: `file#prop`, with the reason. */
export const READ_ONCE: Readonly<Record<string, string>> = {
  'packages/fundamentals/charts/src/engine/Chart.tsx#accessibleTable': 'decides what the chart is made of, as its interaction settings do; the docs say that they are read when it mounts',
  'packages/fundamentals/charts/src/engine/Chart.tsx#tooltip': 'an interaction setting: it decides which listeners the chart gets when it mounts, and the docs say so',
  'packages/fundamentals/form/src/form-component.tsx#form': 'a <Form> belongs to one form as long as it is on the page',
  'packages/zero/zero-content/src/route-helpers.tsx#slug': 'the default not-found page, which only its own route shows, with the slug as a text',
  'packages/ui-system/elements/src/helpers/Content/component.tsx#$contentType': 'the slot (before, content, after) that <Element> makes it for',
  'packages/ui-system/elements/src/helpers/Wrapper/component.tsx#dangerouslySetInnerHTML': 'a guard that no element reaches: one with inner HTML has no second wrapper',
  'packages/ui-system/styler/src/globalStyle.ts#...props': 'a global style is resolved once per mount, and the docs say so: a value that changes is a CSS variable',
}

interface Node {
  readonly type: string
  readonly start: number
  readonly [key: string]: unknown
}

export interface Finding {
  readonly file: string
  readonly line: number
  readonly kind: 'read' | 'spread' | 'child'
  readonly prop: string
  readonly text: string
}

const DERIVE = new Set(['mergeProps', 'splitProps', 'omit', 'pick', '_pickProps', '_mergePropsExcept', '_mergePropsOmit', 'removeUndefinedProps'])
const isNode = (value: unknown): value is Node => typeof value === 'object' && value !== null && typeof (value as Node).type === 'string'
const isFunction = (node: Node): boolean => /^(?:Arrow)?Function(?:Expression|Declaration)$/.test(node.type)

/** `x as T`, `x!`, `(x)` and `x satisfies T` are `x`. */
function bare(node: unknown): Node | null {
  let at = node
  while (isNode(at) && /^(?:TSAs|TSNonNull|TSSatisfies|Parenthesized)Expression$/.test(at.type)) at = at.expression

  return isNode(at) ? at : null
}

const nameOf = (node: unknown): string | undefined => {
  const at = bare(node)

  return at?.type === 'Identifier' ? (at.name as string) : undefined
}

function* childrenOf(node: Node): Generator<Node> {
  for (const [key, value] of Object.entries(node)) {
    if (key === 'typeAnnotation' || key === 'typeParameters' || key === 'returnType') continue
    if (Array.isArray(value)) yield* value.filter(isNode)
    else if (isNode(value)) yield value
  }
}

/** Every node below `node` that runs with it: not what is inside a function or a getter. */
function* runsWith(node: Node): Generator<Node> {
  for (const child of childrenOf(node)) {
    if (isFunction(child)) continue
    yield child
    yield* runsWith(child)
  }
}

/** The names that hold the props of a component, or a part of them. */
function carriersOf(component: Node): Set<string> {
  const names = new Set<string>()
  const first = (component.params as Node[] | undefined)?.[0]
  const own = nameOf(first)
  if (own === undefined || !/props$/i.test(own)) return names
  names.add(own)
  for (const node of runsWith(component)) {
    if (node.type !== 'VariableDeclarator') continue
    const from = bare(node.init)
    if (from === null) continue
    const call = from.type === 'CallExpression' && DERIVE.has(nameOf(from.callee) ?? '')
    const taken = call ? (from.arguments as Node[]).some((arg) => names.has(nameOf(arg) ?? '')) : names.has(nameOf(from) ?? '')
    if (!taken) continue
    const target = node.id as Node
    if (target.type === 'Identifier') names.add(target.name as string)
    if (target.type === 'ArrayPattern') for (const part of target.elements as (Node | null)[]) names.add(nameOf(part) ?? '')
  }
  names.delete('')

  return names
}

const keyOf = (property: Node): string => {
  const key = property.key as Node

  return key.type === 'Identifier' ? (key.name as string) : key.type === 'Literal' ? String(key.value) : ''
}

/**
 * What `h()` does not bind: the identity of a vnode (`as` is the element itself), a ref and an event handler. The
 * children of an app are functions already where they change.
 */
const NOT_BOUND = /^(?:key|ref|as|children|on[A-Z].*)$/

/** The object literals that become the props of an element: written in `h()` or `mergeProps()`, or named first (`const extra = { … }`). */
function propsObjects(component: Node): Set<Node> {
  const named = new Map<string, Node>()
  const all = new Set<Node>()
  const add = (value: unknown): void => {
    const at = bare(value)
    const object = at?.type === 'Identifier' ? named.get(at.name as string) : at
    if (!object || all.has(object)) return
    if (object.type === 'ObjectExpression') all.add(object)
    for (const part of runsWith(object)) {
      if (part.type === 'ObjectExpression') all.add(part)
      if (part.type === 'SpreadElement') add(part.argument)
    }
  }
  const nodes = [...runsWith(component)]
  for (const node of nodes) {
    const object = node.type === 'VariableDeclarator' ? bare(node.init) : null
    if (object?.type === 'ObjectExpression') named.set(nameOf(node.id) ?? '', object)
  }
  for (const node of nodes) {
    if (node.type !== 'CallExpression') continue
    const name = nameOf(node.callee)
    const args = node.arguments as Node[]
    if (name === 'h') add(args[1])
    if (name === 'mergeProps') for (const arg of args) add(arg)
  }

  return all
}

/** The places in one component that read a prop once. */
function readsOnce(component: Node): { at: Node; kind: Finding['kind']; prop: string }[] {
  const carriers = carriersOf(component)
  const found: { at: Node; kind: Finding['kind']; prop: string }[] = []
  if (carriers.size === 0) return found
  /** The prop that `value` reads, without what an `h()` inside it does: that one is looked at on its own. */
  const readIn = (value: Node): string | undefined => {
    if (isFunction(value) || (value.type === 'CallExpression' && nameOf(value.callee) === 'h')) return undefined
    if (value.type === 'MemberExpression' && carriers.has(nameOf(value.object) ?? '')) {
      return nameOf(value.property) ?? String((value.property as Node).value)
    }
    for (const child of childrenOf(value)) {
      const prop = readIn(child)
      if (prop !== undefined) return prop
    }

    return undefined
  }
  for (const node of runsWith(component)) {
    if (node.type === 'SpreadElement') {
      const name = nameOf(node.argument)
      if (name !== undefined && carriers.has(name)) found.push({ at: node, kind: 'spread', prop: `...${name}` })
    }
    if (node.type !== 'CallExpression' || nameOf(node.callee) !== 'h') continue
    for (const child of (node.arguments as Node[]).slice(2)) {
      const prop = readIn(child)
      if (prop !== undefined && prop !== 'children') found.push({ at: child, kind: 'child', prop })
    }
  }
  for (const object of propsObjects(component)) {
    for (const property of object.properties as Node[]) {
      // An object in the props (`style: { width: props.width }`) is looked at on its own.
      if (property.type !== 'Property' || property.kind === 'get' || bare(property.value)?.type === 'ObjectExpression') continue
      const name = keyOf(property)
      const value = bare(property.value)
      if (value !== null && !NOT_BOUND.test(name) && readIn(value) !== undefined) found.push({ at: property, kind: 'read', prop: name })
    }
  }

  return found.sort((a, b) => a.at.start - b.at.start)
}

/** Pure: unit-tested. */
export function findReadsOnce(file: string, text: string): Finding[] {
  const { program, errors } = parseSync(file, text)
  if (errors.length > 0) throw new Error(`[Pyreon] check-props-follow cannot parse ${file}: ${errors[0]!.message}`)
  const lines = text.split('\n')
  const found: Finding[] = []
  const visit = (node: Node): void => {
    if (isFunction(node)) {
      for (const { at, kind, prop } of readsOnce(node)) {
        const line = text.slice(0, at.start).split('\n').length
        found.push({ file, line, kind, prop, text: lines[line - 1]!.trim() })
      }
    }
    for (const child of childrenOf(node)) visit(child)
  }
  visit(program as unknown as Node)

  return found
}

/** Whether the file makes elements with JSX. */
export function hasJsx(file: string, text: string): boolean {
  if (!file.endsWith('.tsx')) return false
  const look = (node: Node): boolean => /^JSX(?:Element|Fragment)$/.test(node.type) || [...childrenOf(node)].some(look)

  return look(parseSync(file, text).program as unknown as Node)
}

function walk(dir: string, out: string[]): void {
  for (const name of readdirSync(dir)) {
    if (/^(?:node_modules|tests|__tests__|__stories__|stories)$/.test(name)) continue
    const path = join(dir, name)
    if (statSync(path).isDirectory()) walk(path, out)
    else if (/\.tsx?$/.test(name) && !/\.(?:test|test-d|spec|stories|d|bench)\.tsx?$/.test(name)) out.push(path)
  }
}

/** The published packages whose components run in a browser with Pyreon's own rules. */
export function scannedPackages(repo = REPO): string[] {
  const out: string[] = []
  for (const category of readdirSync(join(repo, 'packages'))) {
    // `native` has no web components, `internals` is not published, and `tools` have no component for an app.
    if (/^(?:native|internals|tools)$/.test(category) || !statSync(join(repo, 'packages', category)).isDirectory()) continue
    for (const name of readdirSync(join(repo, 'packages', category))) {
      const folder = join(repo, 'packages', category, name)
      const manifest = join(folder, 'package.json')
      if (!existsSync(manifest) || !existsSync(join(folder, 'src'))) continue
      if (JSON.parse(readFileSync(manifest, 'utf8')).private !== true) out.push(relative(repo, folder).split(sep).join('/'))
    }
  }

  return out.sort()
}

export interface Report {
  readonly files: number
  readonly reads: Finding[]
  readonly notCompiled: string[]
  readonly problems: string[]
}

export function report(repo = REPO): Report {
  const reads: Finding[] = []
  const notCompiled: string[] = []
  const problems: string[] = []
  const used = new Set<string>()
  let files = 0
  for (const folder of scannedPackages(repo)) {
    const all: string[] = []
    walk(join(repo, folder, 'src'), all)
    let jsx = false
    for (const path of all) {
      const file = relative(repo, path).split(sep).join('/')
      const text = readFileSync(path, 'utf8')
      files++
      jsx ||= hasJsx(file, text)
      for (const finding of findReadsOnce(file, text)) {
        const id = `${file}#${finding.prop}`
        if (id in READ_ONCE) used.add(id)
        else reads.push(finding)
      }
    }
    const known = JSX_WITHOUT_COMPILER[folder]
    if (jsx && !usesOwnJsx(join(repo, folder)) && !known) notCompiled.push(folder)
    if (known && (!jsx || usesOwnJsx(join(repo, folder)))) problems.push(`JSX_WITHOUT_COMPILER lists ${folder}, which needs no entry. Remove it.`)
    for (const test of known?.tests ?? []) {
      if (!existsSync(join(repo, folder, test))) problems.push(`JSX_WITHOUT_COMPILER names ${test} of ${folder}, which is not there.`)
    }
  }
  for (const id of Object.keys(READ_ONCE)) if (!used.has(id)) problems.push(`READ_ONCE lists ${id}, which reads nothing once. Remove the entry.`)

  return { files, reads, notCompiled, problems }
}

function main(): void {
  const { files, reads, notCompiled, problems } = report()
  if (files === 0) problems.push('it scanned NO files: the scan is broken, not clean')
  for (const folder of notCompiled) {
    problems.push(
      `${folder} ships JSX that a plain transform compiles, so its props do not follow a signal. Add \`ownJsx()\` to its ` +
        'vl-tools.config.mjs (`.agents/rules/architecture.md`, "The JSX of our own packages").',
    )
  }
  for (const { file, line, kind, prop, text } of reads) {
    const fix = kind === 'spread' ? 'write `mergeProps(…)` or `splitProps(…)`' : kind === 'child' ? 'write the child as a function' : `write \`${prop}: () => …\``
    problems.push(`${file}:${line} reads a prop once, ${fix}, or name the reason in READ_ONCE:  ${text}`)
  }
  if (problems.length === 0) {
    console.log(`[check-props-follow] OK: ${files} files, every prop follows its signal`)

    return
  }
  for (const problem of problems) console.error(`[check-props-follow] ${problem}`)
  process.exit(1)
}

if (import.meta.main) main()
