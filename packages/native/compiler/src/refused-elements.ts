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

/** The package of each built-in element that is not from @pyreon/primitives. */
const OUTSIDE_PRIMITIVES: Readonly<Record<string, string>> = {
  For: '@pyreon/core',
  Show: '@pyreon/core',
  Suspense: '@pyreon/core',
  ErrorBoundary: '@pyreon/core',
  KeepAlive: '@pyreon/runtime-dom',
  RouterView: '@pyreon/router',
}

/** The package that an app imports the built-in element `tag` from. */
export const packageOfBuiltIn = (tag: string): string => OUTSIDE_PRIMITIVES[tag] ?? '@pyreon/primitives'

/** The elements of a router that are built-in ones. */
const OF_ROUTER: ReadonlySet<string> = new Set(['Link', 'RouterView'])

/** Whether the built-in element `tag` is the one of `module`. The package of the router is the one whose plugin says that it makes routers. */
function isBuiltInFrom(module: string, tag: string): boolean {
  if (BUILT_IN_FROM.has(module)) return true
  if (!OF_ROUTER.has(tag)) return false
  const routers = [...activeRegistries().exportRoles].filter(([, roles]) => [...roles.values()].includes('router'))

  return routers.length === 0 || routers.some(([router]) => router === module)
}

/**
 * Stops the build at an element of a package that no plugin lowers with the name of a built-in one: the target would show
 * that one. A component of the app with such a name has another one in native code (`type-names.ts`).
 */
export function refuseNameOfBuiltIn(e: JsxElementIR): void {
  const { tag } = e
  const binding = elementBinding(e)
  if (binding.kind !== 'package' || !isBuiltInTag(tag) || isBuiltInFrom(packageRoot(binding.module), tag)) return
  throw new Error(
    `[Pyreon] \`<${binding.written}>\` is \`${binding.name}\` of ${binding.module}, which has no native lowering, and a native build would show the built-in \`${tag}\` in its place. Import \`${tag}\` from ${packageOfBuiltIn(tag)} for iOS and Android, or put this element in \`<Web>\`.`,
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
