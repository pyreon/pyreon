/**
 * Which compat layer runs a file.
 *
 * `pyreon({ compat: 'react' })` in the Vite config hands the JSX of the whole
 * app to `@pyreon/react-compat`: every file of it is React code, and only
 * Pyreon's own packages keep their JSX. What explains Pyreon's JSX, or rewrites
 * React to it, is wrong there. This module reads that option, so our tools go by
 * what the build does.
 *
 * A package without a Vite config that says it (a package of components beside
 * the app, or a config that computes the option) is taken by the layer that its
 * `package.json` names, and by the framework that the file imports when it
 * names several.
 */
import { SizedMap } from '@pyreon/sized-map'
import { parseSync } from 'oxc-parser'
import type { RuleMeta } from '../types'
import { walkSubtree } from './ast'
import { importsOneOf } from './fix'
import { nativeComponents } from './native-components'
import { unwrapExpression } from './padding'
import { aboutProjects, getNearestPackageName, isProjectDependency, packageFolder, viteConfig } from './project-deps'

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

/** package folder → what its Vite config says. */
const configured = aboutProjects(new SizedMap<string, CompatLayer | null | undefined>({ maxEntries: 500 }))

function configuredLayer(folder: string): CompatLayer | null | undefined {
  if (configured.has(folder)) return configured.get(folder)
  const config = viteConfig(folder)
  const layer = config && readLayer(config.file, config.source)
  configured.set(folder, layer)

  return layer
}

/** The layers that may run the code of the package that `filePath` is in. Empty for a plain Pyreon project. */
export function projectLayers(filePath: string): readonly CompatLayer[] {
  const folder = packageFolder(filePath)
  const layer = folder === null ? undefined : configuredLayer(folder)
  if (layer !== undefined) return layer === null ? [] : [layer]

  return COMPAT_LAYERS.filter((name) => isProjectDependency(filePath, `@pyreon/${name}-compat`))
}

/** Comments and directives before the first statement. The JSX transform reads its pragma there and nowhere else. */
const BEFORE_CODE = /^(?:\s|#!.*|\/\/.*|\/\*[\s\S]*?\*\/|'use \w+';?|"use \w+";?)*/

/** The package after `@jsxImportSource`, which says whom a single file is written for. `undefined` without one. */
export function jsxSourceOf(source: string): string | undefined {
  return /@jsxImportSource\s+([^\s*]+)/.exec(BEFORE_CODE.exec(source)?.[0] ?? '')?.[1]
}

const IMPORTS = /\bfrom\s*['"]([^'"\n]+)['"]/g

/**
 * The layer whose framework this file is written for, `null` for a file written for Pyreon. Its first comment can say it:
 * `@pyreon/core` in a compat app (docs, "Pyreon components in compat apps"), or a layer in any project.
 */
export function compatLayerOf(filePath: string, source: string): CompatLayer | null {
  const jsxSource = jsxSourceOf(source)
  const named = COMPAT_LAYERS.find((layer) => jsxSource === `@pyreon/${layer}-compat`)
  if (named) return named
  const layers = projectLayers(filePath)
  if (layers.length === 0 || jsxSource === '@pyreon/core') return null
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
