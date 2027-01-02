/**
 * The elements that stop a build: the output would show something else under their name, or call what is not there.
 */
import { JSX_AUTO_IMPORTS } from '@pyreon/compiler/jsx-auto-imports'
import { activeRegistries } from './active-registries'
import { elementBinding } from './binding'
import { isBuiltInTag } from './canonical-primitives'
import { packageRoot } from './package-exports'
import type { JsxElementIR } from './types'

/** The packages whose elements are the built-in ones. */
const BUILT_IN_FROM: ReadonlySet<string> = new Set(JSX_AUTO_IMPORTS.map(({ source }) => source))

const OF_CORE: ReadonlySet<string> = new Set(['For', 'Show', 'Suspense', 'ErrorBoundary'])

/** The elements of a router that are built-in ones. */
const OF_ROUTER: ReadonlySet<string> = new Set(['Link', 'RouterView'])

/** The packages whose plugin says that they make routers. */
const routers = (): string[] => [...activeRegistries().exportRoles].filter(([, roles]) => [...roles.values()].includes('router')).map(([module]) => module)

/** Whether the built-in element `tag` is the one of `module`. */
function isBuiltInFrom(module: string, tag: string): boolean {
  if (BUILT_IN_FROM.has(module)) return true
  if (!OF_ROUTER.has(tag)) return false
  const known = routers()

  return known.length === 0 || known.includes(module)
}

/** The package that a file for all targets imports the built-in element `tag` from: none has `KeepAlive`, which only the web's renderer exports. */
function packageOf(tag: string): string | undefined {
  if (tag === 'KeepAlive') return undefined
  if (OF_CORE.has(tag)) return '@pyreon/core'

  return tag === 'RouterView' ? routers()[0] : '@pyreon/primitives'
}

/**
 * Stops the build at an element of a package that no plugin lowers with the name of a built-in one: the target would show
 * that one. A component of the app with such a name has another one in native code (`type-names.ts`).
 */
export function refuseNameOfBuiltIn(e: JsxElementIR): void {
  const { tag } = e
  const binding = elementBinding(e)
  if (binding.kind !== 'package' || !isBuiltInTag(tag) || isBuiltInFrom(packageRoot(binding.module), tag)) return
  const from = packageOf(tag)
  const repair = from === undefined ? 'Put' : `Import \`${tag}\` from ${from} for iOS and Android, or put`
  throw new Error(
    `[Pyreon] \`<${binding.written}>\` is \`${binding.name}\` of ${binding.module}, which has no native lowering, and a native build would show the built-in \`${tag}\` in its place. ${repair} this element in \`<Web>\`.`,
  )
}

/** SwiftUI's names for a layout and a control. An app can write them without an import. */
const SWIFTUI_NAMES: ReadonlySet<string> = new Set(['VStack', 'HStack', 'ZStack', 'ScrollView', 'TextField', 'Checkbox'])

/** Stops the build at an element that nothing declares: the output would call a view that is not there. */
export function refuseUndeclaredElement(e: JsxElementIR): void {
  const binding = elementBinding(e)
  if (binding.kind !== 'free' || SWIFTUI_NAMES.has(e.tag) || !/^[A-Z]/.test(e.tag)) return
  throw new Error(
    `[Pyreon] \`<${binding.written}>\` is neither imported nor declared in this file, and no built-in element has that name. Import it, or \`declare\` it when it is a view of your native project. A build for iOS or Android does not read \`jsxAutoImport.mappings\` of the Vite config.`,
  )
}
