/**
 * Is a hook such as `useCartStore` one of `@pyreon/store`? Zustand's have the same names, and so has a hook around a
 * context. The file that makes the store tells, and it is seldom the one that uses it.
 */
import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { parseSync } from 'oxc-parser'
import { COMPAT_LAYERS, isLayerImport } from './compat-layer'
import { importOf, importsOneOf } from './fix'

const SUFFIXES = ['', '.ts', '.tsx', '.js', '.jsx', '/index.ts', '/index.tsx', '/index.js', '/index.jsx']

/** The program of the file that `specifier` means in `from`, `undefined` when there is none. */
function programOf(from: string, specifier: string): any {
  const base = resolve(dirname(from), specifier)
  // TypeScript lets the import of `cart.ts` say `./cart.js`.
  for (const path of [...SUFFIXES.map((suffix) => base + suffix), base.replace(/\.js(x?)$/, '.ts$1')]) {
    try {
      return parseSync(path, readFileSync(path, 'utf8'), { sourceType: 'module' }).program
    } catch {
      // No such file, or a folder.
    }
  }
}

/** Is `name` made in this file, not passed on from another one? */
function makes(program: any, name: string): boolean {
  return program.body.some((node: any) => {
    if (node.type === 'ExportDefaultDeclaration') return name === 'default'
    const made = node.type === 'ExportNamedDeclaration' ? node.declaration : node
    if (made?.type === 'VariableDeclaration') return made.declarations.some(({ id }: any) => id.name === name)

    return made?.type === 'FunctionDeclaration' && made.id?.name === name
  })
}

/** `true` also when the file that makes the store cannot be found: behind an alias, a package or a list of exports. */
export function mayBeStoreHook(program: any, filePath: string, name: string): boolean {
  if (makes(program, name)) return importsOneOf(program, ['defineStore'])
  const statement = importOf(program, name)
  const specifier = statement?.source.value as string | undefined
  if (!specifier?.startsWith('.')) return !COMPAT_LAYERS.some((layer) => specifier && isLayerImport(specifier, layer))
  const imported = statement.specifiers.find(({ local }: any) => local.name === name).imported
  const source = programOf(filePath, specifier)

  return !source || !makes(source, imported?.name ?? 'default') || importsOneOf(source, ['defineStore'])
}
