/**
 * Which compat layer runs a file.
 *
 * `pyreon({ compat: 'react' })` in the Vite config hands the JSX of the whole
 * app to `@pyreon/react-compat`: every file of it is React code, and only
 * Pyreon's own packages keep their JSX. What explains Pyreon's JSX, or rewrites
 * React to it, is wrong there. This module reads that option, so our tools go by
 * what the build does.
 *
 * Where no Vite config says it (a package of components beside the app, or a
 * config that computes the option), `jsxImportSource` of the `tsconfig.json`
 * does. Without that it is the layer that `package.json` names, and the
 * framework that the file imports when it names several.
 */
import { dirname, join, resolve } from 'node:path'
import { SizedMap } from '@pyreon/sized-map'
import { parseSync } from 'oxc-parser'
import type { RuleMeta } from '../types'
import { walkSubtree } from './ast'
import { importsOneOf } from './fix'
import { nativeComponents } from './native-components'
import { unwrapExpression } from './padding'
import { aboutProjects, getNearestPackageName, isProjectDependency, packageFolder, viteConfig } from './project-deps'
import { tsconfigJsxSource } from './tsconfig'

export const COMPAT_LAYERS = ['react', 'preact', 'vue', 'solid', 'svelte'] as const

export type CompatLayer = (typeof COMPAT_LAYERS)[number]

/** The packages of each framework, by the names that the Vite plugin points at the layer. */
const FRAMEWORK: Record<CompatLayer, readonly string[]> = {
  react: ['react', 'react-dom'],
  preact: ['preact', '@preact/signals', '@preact/signals-core'],
  vue: ['vue', '@vue/reactivity', '@vue/runtime-core', '@vue/runtime-dom'],
  solid: ['solid-js'],
  svelte: ['svelte'],
}

/** Does the import `specifier` (`react`, `preact/hooks`, `@pyreon/react-compat`) belong to `layer`? */
export function isLayerImport(specifier: string, layer: CompatLayer): boolean {
  return [...FRAMEWORK[layer], `@pyreon/${layer}-compat`].some(
    (name) => specifier === name || specifier.startsWith(`${name}/`),
  )
}

const isLayer = (value: unknown): value is CompatLayer => COMPAT_LAYERS.some((layer) => layer === value)

/** What one `pyreon(…)` call says: a layer, `null` for none, `undefined` when it cannot be read. */
function layerOfCall(call: any): CompatLayer | null | undefined {
  const options = unwrapExpression(call.arguments[0])
  if (!options) return null
  if (options.type !== 'ObjectExpression') return undefined
  let found: CompatLayer | null | undefined = null
  for (const property of options.properties) {
    if (property.type !== 'Property' || property.computed) {
      found = undefined
      continue
    }
    if ((property.key.name ?? property.key.value) !== 'compat') continue
    const value = unwrapExpression(property.value)
    if (value.type === 'Identifier' && value.name === 'undefined') found = null
    else found = value.type === 'Literal' && isLayer(value.value) ? value.value : undefined
  }

  return found
}

/** What the source of a Vite config says about `compat`, read without running it. */
function readLayer(file: string, source: string): CompatLayer | null | undefined {
  const { program } = parseSync(file, source, { sourceType: 'module' })
  const plugin = new Set<string>()
  const said = new Set<CompatLayer | null | undefined>()
  for (const statement of program.body) {
    if (statement.type !== 'ImportDeclaration' || statement.source.value !== '@pyreon/vite-plugin') continue
    for (const specifier of statement.specifiers) plugin.add(specifier.local.name)
  }
  walkSubtree(program, (node) => {
    if (node.type !== 'CallExpression' || node.callee.type !== 'Identifier') return
    if (plugin.has(node.callee.name)) said.add(layerOfCall(node))
  })

  return said.size === 1 ? [...said][0] : undefined
}

/** The layer whose JSX types `source` has, `null` for Pyreon's own, `undefined` when it says neither. */
function layerOfJsxSource(source: string | undefined): CompatLayer | null | undefined {
  return source === '@pyreon/core' ? null : COMPAT_LAYERS.find((layer) => source === `@pyreon/${layer}-compat`)
}

/** What `read` finds in `folder` or in the nearest folder above it, up to `top`. */
function nearest<T>(folder: string, top: string, read: (folder: string) => T | undefined): T | undefined {
  for (let at = folder; ; at = dirname(at)) {
    const found = read(at)
    if (found !== undefined || at === top || at === dirname(at)) return found
  }
}

/** folder → what the configs from there up to the folder of its package say. */
const configured = aboutProjects(new SizedMap<string, CompatLayer | null | undefined>({ maxEntries: 500 }))

/**
 * What the types of the JSX in `folder` say. Those of `@pyreon/core` fit Vue code as well, and a package without a Vite
 * config has nothing else to go by, so beside the Vue layer in `package.json` they do not say whose code it is.
 */
function layerOfTypes(folder: string, top: string): CompatLayer | null | undefined {
  const layer = nearest(folder, top, (at) => layerOfJsxSource(tsconfigJsxSource(at)))

  return layer === null && isProjectDependency(join(top, 'package.json'), '@pyreon/vue-compat') ? undefined : layer
}

/** One package can hold several apps, `apps/shop/vite.config.ts` and `apps/admin/vite.config.ts`: the nearest config counts. */
function configuredLayer(folder: string, top: string): CompatLayer | null | undefined {
  if (configured.has(folder)) return configured.get(folder)
  const config = nearest(folder, top, viteConfig)
  const said = config && readLayer(config.file, config.source)
  const layer = said === undefined ? layerOfTypes(folder, top) : said
  configured.set(folder, layer)

  return layer
}

/** The layers that may run the code of the package that `filePath` is in. Empty for a plain Pyreon project. */
export function projectLayers(filePath: string): readonly CompatLayer[] {
  const folder = packageFolder(filePath)
  const layer = folder === null ? undefined : configuredLayer(dirname(resolve(filePath)), folder)
  if (layer !== undefined) return layer === null ? [] : [layer]

  return COMPAT_LAYERS.filter((name) => isProjectDependency(filePath, `@pyreon/${name}-compat`))
}

/** What may stand above the first statement, apart from a block comment. */
const ABOVE_CODE = /\s+|\/\/.*|#!.*|(['"])use \w+\1;?/y

/** Where the first statement begins. The JSX transform reads its pragma in a comment above it and nowhere else. */
function codeStart(source: string): number {
  let at = 0
  for (;;) {
    ABOVE_CODE.lastIndex = at
    if (ABOVE_CODE.test(source)) {
      at = ABOVE_CODE.lastIndex
      continue
    }
    const end = source.startsWith('/*', at) ? source.indexOf('*/', at + 2) : -1
    if (end === -1) return at
    at = end + 2
  }
}

/** The package after `@jsxImportSource`, which says whom a single file is written for. `undefined` without one. */
export function jsxSourceOf(source: string): string | undefined {
  return /@jsxImportSource\s+([^\s*]+)/.exec(source.slice(0, codeStart(source)))?.[1]
}

const IMPORTS = /\bfrom\s*['"]([^'"\n]+)['"]/g

/**
 * The layer whose framework this file is written for, `null` for a file written for Pyreon. Its first comment can say it:
 * `@pyreon/core` in a compat app (docs, "Pyreon components in compat apps"), or the layer whose framework its author has
 * in mind. That comment does not put a file on a layer, only the option of the plugin does.
 */
export function compatLayerOf(filePath: string, source: string): CompatLayer | null {
  const jsxSource = jsxSourceOf(source)
  const named = layerOfJsxSource(jsxSource)
  if (named !== undefined) return named
  const layers = projectLayers(filePath)
  if (layers.length === 0) return null
  // The plugin leaves the JSX of Pyreon's own packages alone. The example apps in this repo are not among them.
  if (/^@pyreon\/(?!example-)/.test(getNearestPackageName(filePath) ?? '')) return null
  if (layers.length === 1) return layers[0] ?? null
  const imports = [...source.matchAll(IMPORTS)].map((match) => match[1] ?? '')

  return layers.find((layer) => imports.some((specifier) => isLayerImport(specifier, layer))) ?? null
}

/** Can a layer make the rule silent? Most rules say nothing about it, so the layer of a file is seldom asked for. */
export const goesByLayer = ({ notInCompat, about, aboutPackage }: RuleMeta): boolean => Boolean(notInCompat || about || aboutPackage)

/**
 * Has the rule nothing to say in this file, because `layer` runs it? Either the layer's own way is right where Pyreon's
 * is not, or the names that the rule goes by are not Pyreon's here: TanStack's `useForm`, the `effect` of Preact's
 * signals, the `<For>` of Solid and of Chakra UI, the `useCartStore` of Zustand.
 */
export function isSilentInCompat(meta: RuleMeta, layer: CompatLayer | null, filePath: string, program: any): boolean {
  if (layer === null) return false
  if (meta.aboutPackage && !isProjectDependency(filePath, meta.aboutPackage)) return true
  if (meta.about && !importsOneOf(program, meta.about)) return true

  return Boolean(meta.notInCompat?.includes(layer)) && !(meta.inNativeCompat && nativeComponents(program).size > 0)
}
