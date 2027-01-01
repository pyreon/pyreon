/** `jsxImportSource` as TypeScript finds it: in `tsconfig.json`, and in what that one extends. */
import { existsSync, readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, isAbsolute, join, resolve } from 'node:path'
import { parseSync } from 'oxc-parser'
import { unwrapExpression } from './padding'

/** What is read here of a config. It is somebody's file, so nothing in it is sure. */
interface Tsconfig {
  compilerOptions?: { jsxImportSource?: unknown }
  extends?: unknown
  files?: unknown
  references?: unknown
}

const listOf = (value: unknown): unknown[] => (Array.isArray(value) ? value : value === undefined ? [] : [value])
const isString = (value: unknown): value is string => typeof value === 'string'

/** The value of a JSON expression. */
function valueOf(node: any): unknown {
  switch (node?.type) {
    case 'ObjectExpression':
      return Object.fromEntries(
        node.properties.flatMap((p: any) => (p.type === 'Property' ? [[p.key.value ?? p.key.name, valueOf(p.value)]] : [])),
      )
    case 'ArrayExpression':
      return node.elements.map(valueOf)
    default:
      return node?.value
  }
}

/** A tsconfig may have comments and commas at the end, as JavaScript has them. */
function readTsconfig(file: string): Tsconfig {
  let source: string
  try {
    source = readFileSync(file, 'utf8')
  } catch {
    return {}
  }
  const [statement] = parseSync('tsconfig.js', `(${source}\n)`).program.body
  const value = statement?.type === 'ExpressionStatement' ? valueOf(unwrapExpression(statement.expression)) : undefined

  return (value as Tsconfig | undefined) ?? {}
}

/** The file that `extends: name` means for a config in `folder`. */
function parentFile(name: string, folder: string): string | undefined {
  const names = [name, `${name}.json`, `${name}/tsconfig.json`]
  if (name.startsWith('.') || isAbsolute(name)) return names.map((path) => resolve(folder, path)).find((path) => path.endsWith('.json') && existsSync(path))
  const { resolve: find } = createRequire(join(folder, 'tsconfig.json'))
  for (const specifier of names) {
    try {
      const file = find(specifier)
      if (file.endsWith('.json')) return file
    } catch {
      // Not this one: a package may name its config with or without the ending.
    }
  }

  return undefined
}

function jsxSourceIn(file: string, seen: Set<string>): string | undefined {
  if (seen.has(file)) return undefined
  seen.add(file)
  const { compilerOptions, extends: parents, files, references } = readTsconfig(file)
  if (isString(compilerOptions?.jsxImportSource)) return compilerOptions.jsxImportSource
  const folder = dirname(file)
  // The last of several parents wins.
  const others = listOf(parents).filter(isString).reverse().map((name) => parentFile(name, folder))
  // A config without files of its own leaves its folder to others beside it: `tsconfig.app.json` in the templates of Vite.
  // A folder that it names is a package of its own.
  if (Array.isArray(files) && files.length === 0) {
    const paths = listOf(references).map((reference) => (reference as { path?: unknown } | null)?.path)
    others.push(...paths.filter(isString).map((path) => resolve(folder, path)).filter((path) => dirname(path) === folder && path.endsWith('.json')))
  }
  for (const other of others) {
    const source = other && jsxSourceIn(other, seen)
    if (source) return source
  }

  return undefined
}

/** The package that the JSX types of the code in `folder` come from, `undefined` when no `tsconfig.json` there says it. */
export function tsconfigJsxSource(folder: string): string | undefined {
  return jsxSourceIn(join(folder, 'tsconfig.json'), new Set())
}
