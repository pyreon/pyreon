/**
 * `check-field-components` — the compiler knows every component of ours that is a form field.
 *
 * What a visitor typed before the page was hydrated is kept by code that only an app with a
 * field carries (`trackVisitorChanges()` in `@pyreon/runtime-dom`). The compiler asks for it
 * where it sees an `<input>`, a `<textarea>` or a `<select>`. It never sees the one inside a
 * built package, so it knows the components that make one by name: `FIELD_COMPONENTS` in
 * `packages/core/compiler/src/controls.ts`. A field that is missing there loses the text.
 *
 * The gate reads the sources of the published packages an app builds its pages from, with the
 * compiler's own rule for what a field is. Not `lib/`: that holds nothing more, and an old one
 * would pass.
 */
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { dirname, join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseSync } from 'oxc-parser'
import { controlSetup, FIELD_COMPONENTS } from '../packages/core/compiler/src/controls'

type Node = { type: string; [key: string]: unknown }

const isNode = (v: unknown): v is Node => typeof v === 'object' && v !== null && typeof (v as Node).type === 'string'
const childrenOf = (node: Node): Node[] => Object.values(node).flat().filter(isNode)

/** `<Field />` of the same package, which the compiler's rule does not count without an import from `@pyreon/*`. */
const usesKnown = (node: Node): boolean =>
  (node.type === 'JSXIdentifier' && FIELD_COMPONENTS.has(node.name as string)) || childrenOf(node).some(usesKnown)

const hasField = (...body: Node[]): boolean =>
  controlSetup({ type: 'Program', body }).includes('trackVisitorChanges') || body.some(usesKnown)

/** The primitives make their elements with `draw(tag, props, …)`: for the compiler's rule it is the `h()` inside of it. */
function readDrawAsH(node: Node): void {
  const callee = node.callee as Node | undefined
  if (node.type === 'CallExpression' && callee?.type === 'Identifier' && callee.name === 'draw') callee.name = 'h'
  childrenOf(node).forEach(readDrawAsH)
}

/** Fields that lose nothing, and why. One that is no field any more fails. */
export const EXEMPT: Record<string, string> = {
  'packages/fundamentals/command/src/components.tsx: CommandInput': 'stands in the palette, which the server never renders',
  'packages/fundamentals/upload/src/components.tsx: Input': 'hidden: a script opens the dialog of the system',
  'packages/zero/zero-content/src/blog/components.tsx: NewsletterForm': 'the app neither writes the field nor hears of it, so the text stays',
  'packages/zero/zero-content/src/search/search-runtime.tsx: Search': 'a script opens it',
}

/** The name of a component this node declares: `function Field() {}`, `const Field = …`, `return function Field() {}`. */
function componentOf(node: Node): string | undefined {
  if (!/^(FunctionDeclaration|FunctionExpression|VariableDeclarator)$/.test(node.type)) return undefined
  const name = (node.id as Node | null)?.name as string | undefined

  return name && /^[A-Z][a-z]/.test(name) ? name : undefined
}

/** The components of a file that make a field. `''` stands for one outside of a component. */
export function fieldsOf(file: string, code: string): string[] {
  const program = parseSync(file, code).program as unknown as Node
  const body = program.body as Node[]
  readDrawAsH(program)
  if (!hasField(...body)) return []
  const found = new Set<string>()
  /** Whether a component in `node` makes a field. */
  const visit = (node: Node): boolean => {
    const isInside = childrenOf(node).map(visit).some(Boolean)
    const name = componentOf(node)
    if (isInside || !name || !hasField(node)) return isInside
    found.add(name)

    return true
  }
  visit(program)

  return found.size ? [...found] : ['']
}

const SKIP = /(^|\/)(tests|__tests__|node_modules|bench|scripts|templates)(\/|$)|\.(test|bench|d)\.tsx?$|\/manifest\.ts$/

function sources(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name)
    if (SKIP.test(path.slice(dir.length))) continue
    if (statSync(path).isDirectory()) sources(path, out)
    else if (/\.tsx?$/.test(name)) out.push(path)
  }

  return out
}

export interface Report {
  /** `file: Component` for each field the compiler does not know. */
  unknown: string[]
  /** Names in the list, and exemptions, that no package has any more. */
  idle: string[]
}

/** Not `tools`: atlas and loom are pages of their own, and a compat package turns it on in its `hydrate()`. */
export function check(root: string): Report {
  const unknown: string[] = []
  const seen = new Set<string>()
  for (const kind of ['core', 'fundamentals', 'ui-system', 'zero']) {
    for (const pkg of readdirSync(join(root, 'packages', kind))) {
      const home = join(root, 'packages', kind, pkg)
      if (!existsSync(join(home, 'src')) || JSON.parse(readFileSync(join(home, 'package.json'), 'utf8')).private) continue
      for (const path of sources(join(home, 'src'))) {
        for (const name of fieldsOf(path, readFileSync(path, 'utf8'))) {
          const place = `${relative(root, path)}: ${name || 'a field outside of a component'}`
          if (FIELD_COMPONENTS.has(name)) seen.add(name)
          else if (EXEMPT[place]) seen.add(place)
          else unknown.push(place)
        }
      }
    }
  }

  return { unknown, idle: [...FIELD_COMPONENTS, ...Object.keys(EXEMPT)].filter((name) => !seen.has(name)) }
}

if (import.meta.main) {
  const { unknown, idle } = check(resolve(dirname(fileURLToPath(import.meta.url)), '..'))
  for (const place of unknown) console.error(`✗ ${place}`)
  for (const name of idle) console.error(`✗ "${name}" is no field of a package any more: remove it from FIELD_COMPONENTS or EXEMPT`)
  if (unknown.length) {
    console.error(
      `\n${unknown.length} component(s) make a form field and the compiler does not know them, so an app that has no other field ` +
        'loses what a visitor typed before the page was hydrated. Add the name to FIELD_COMPONENTS in ' +
        'packages/core/compiler/src/controls.ts and to is_field_component in native/src/controls.rs, or to EXEMPT with the reason.',
    )
  }
  if (unknown.length || idle.length) process.exit(1)
  console.log(`✓ check-field-components: the compiler knows the fields of our packages (${[...FIELD_COMPONENTS].join(', ')})`)
}
