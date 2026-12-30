// A container made at the top level of a file (`export const i18n = createI18n({ … })`): one instance that every
// component of the app reads, where the same call inside a component makes one for each component.
//
// A plugin says so on the declaration it already has (`DeclEmitter.shared`). The rest follows from it: the call is a
// file-scope item (`module-items.ts`), its reads lower as the component's do, and another file can import it.

import type { DeclEmitter } from './call-lowering'
import type { EmitContext } from './emit-context'
import type { ReceiverLowering, ReceiverSite } from './expr-lowering'
import type { ModuleItemEmitter, ModuleReceiverSite } from './module-items'
import { isMadeName } from './shared-name'
import type { ExtDecl, ExtModuleItem } from './types'

/** How a declaration is written at the top level of a file. */
export interface SharedDeclaration {
  /** The plugin's `calls` that make it there. */
  readonly calls: readonly string[]
  /** The expression that makes the instance, `PyreonMachine(…)`: without a binding, a state wrapper or a `remember`. */
  swift(decl: ExtDecl, ctx: EmitContext): string
  kotlin(decl: ExtDecl, ctx: EmitContext): string
}

type SharingPlugin = {
  readonly name: string
  readonly modules?: readonly string[] | undefined
  readonly decls?: Readonly<Record<string, DeclEmitter>> | undefined
  readonly receivers?: Readonly<Record<string, ReceiverLowering>> | undefined
}

/** Each call that makes a shared instance, with the packages it is imported from. */
export function sharedCallsOf(plugins: readonly SharingPlugin[]): ReadonlyMap<string, readonly string[]> {
  return new Map(
    plugins.flatMap(({ name, modules, decls }) =>
      Object.values(decls ?? {}).flatMap((decl) => (decl.shared?.calls ?? []).map((call) => [call, modules ?? [name]] as const)),
    ),
  )
}

/** The file-scope items of `plugin` that its declarations make, by type. */
export function sharedItemsOf(plugin: SharingPlugin): Record<string, ModuleItemEmitter> {
  return Object.fromEntries(
    Object.entries(plugin.decls ?? {}).flatMap(([type, { shared }]) => (shared === undefined ? [] : [[type, sharedItem(shared, plugin.receivers?.[type])]])),
  )
}

const declOf = ({ plugin, type, name, payload }: ExtModuleItem): ExtDecl => ({ kind: 'ext', plugin, type, name, payload })

function siteOf({ expr, receiver }: ModuleReceiverSite): ReceiverSite {
  const decl = declOf(receiver)

  return expr.kind === 'call' ? { kind: 'call', expr, receiver: decl } : { kind: 'member', expr, receiver: decl }
}

function sharedItem(shared: SharedDeclaration, receiver: ReceiverLowering | undefined): ModuleItemEmitter {
  // Under the author's name it is the file's own until another file imports it: two files may each have a `machine`.
  const visibility = (item: ExtModuleItem, own: string, everywhere: string): string => (item.visible === true || isMadeName(item.name) ? everywhere : own)

  return {
    after: 'instances',
    shared: true,
    receivers: {
      swift: (site, ctx) => receiver?.swift?.expr?.(siteOf(site), ctx),
      kotlin: (site, ctx) => receiver?.kotlin?.expr?.(siteOf(site), ctx),
    },
    swift: (item, ctx) => [`${visibility(item, 'private ', '')}let ${ctx.ident(item.name)} = ${shared.swift(declOf(item), ctx)}`],
    kotlin: (item, ctx) => [`${visibility(item, 'private ', 'internal ')}val ${ctx.ident(item.name)} = ${shared.kotlin(declOf(item), ctx)}`],
  }
}
