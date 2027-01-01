/**
 * Element lowering registry — how a LIBRARY's JSX elements reach native code
 * without the compiler core knowing the library.
 *
 * A lowering claims `tags` imported from `module` and either RETAGS the
 * element to a built-in one that the emitter then lowers
 * as usual, or EMITS target code itself through the `EmitContext` facade.
 * Lowerings are declared on a plugin (`CompilerPlugin.elements`). The built-in
 * ones (`plugins/coolgrid.ts`, `plugins/elements.ts`) are built-in PLUGINS that
 * travel the same path as any third-party one — there is no private back door,
 * and no process-global registry: each `createCompiler` instance owns its
 * {@link ElementRegistry}.
 *
 * An element is claimed by what it stands for (`binding.ts`): the export of `module` that a tag names, under whatever name
 * the file imports it. The app's own component of that name, and one of another package, are something else. An element that
 * nothing declares, and one that the compiler makes, are claimed by the tag; a made `<Stack>` is the built-in one.
 */

import { elementBinding } from './binding'
import { isBuiltInTag } from './canonical-primitives'
import type { KotlinEmitContext, SwiftEmitContext } from './emit-context'
import { packageRoot } from './package-exports'
import type { JsxElementIR } from './types'

/** What a retag may do besides returning the new element: report a warning against the tag the author wrote. */
export interface RetagContext {
  warn(message: string): void
}

export interface ElementLowering {
  /** Package root the tags must be imported from, e.g. `@pyreon/coolgrid`. */
  readonly module: string
  /** The exports of `module` that this lowering claims. */
  readonly tags: readonly string[]
  /**
   * Rewrite the element to a built-in one (`Stack`), which takes its place. The
   * result is final: neither a plugin nor a component of the app that has its
   * name claims it. Return `undefined` to decline (the element then goes to
   * `emit`).
   */
  retag?(el: JsxElementIR, ctx: RetagContext): JsxElementIR | undefined
  /**
   * Emit target code. A target with no function here falls through to the generic path. An element that is built here,
   * or gets another tag, and goes to `ctx.emit` is the built-in one of its tag. For the built-in element of the tag
   * that this lowering claims, use `madeElement`.
   */
  readonly emit?: {
    swift?(el: JsxElementIR, ctx: SwiftEmitContext): string
    kotlin?(el: JsxElementIR, ctx: KotlinEmitContext): string
  }
  /**
   * The tags may be the base of `styled()` / `rocketstyle()` / `attrs()` (they
   * lower to a canonical primitive, so the style connector applies unchanged).
   */
  readonly styleBase?: boolean
}

/** What plugins claim elements with: a lowering, or a colour scope. */
interface ElementClaim {
  readonly module: string
  readonly tags: readonly string[]
}

export interface ElementClaims<T> {
  /** The claim on what `el` stands for. */
  find(el: JsxElementIR): T | undefined
}

/**
 * Index `claims` by export and module. Throws `conflict` when two plugins claim one export: the winner would depend on the
 * plugins' order, which the app cannot see.
 */
export function elementClaims<T extends ElementClaim>(
  claims: readonly { readonly owner: string; readonly claim: T }[],
  conflict: (tag: string, module: string, owners: readonly [string, string]) => string,
): ElementClaims<T> {
  const byTag = new Map<string, Map<string, { readonly owner: string; readonly claim: T }>>()
  for (const entry of claims) {
    const { module } = entry.claim
    for (const tag of entry.claim.tags) {
      const owners = byTag.get(tag) ?? new Map<string, typeof entry>()
      const other = owners.get(module)
      if (other !== undefined) throw new Error(`[Pyreon] ${conflict(tag, module, [other.owner, entry.owner])}`)
      byTag.set(tag, owners.set(module, entry))
    }
  }

  return {
    find(el) {
      const binding = elementBinding(el)
      if (binding.kind === 'package') {
        const owners = byTag.get(binding.name)
        return (owners?.get(binding.module) ?? owners?.get(packageRoot(binding.module)))?.claim
      }
      if (binding.kind !== 'free' && !(binding.kind === 'made' && !isBuiltInTag(el.tag))) return undefined
      const [first] = byTag.get(el.tag)?.values() ?? []

      return first?.claim
    },
  }
}

export interface RegisteredElementLowering {
  readonly lowering: ElementLowering
  /** The plugin that declared it. */
  readonly owner: string
}

/** One compiler instance's element lowerings, with the lookups the emitters need. */
export interface ElementRegistry extends ElementClaims<ElementLowering> {
  readonly entries: readonly RegisteredElementLowering[]
  /** True when `name` is a tag a lowering marks usable as a style base. */
  isStyleBase(name: string): boolean
}

/**
 * Build a registry from every plugin's `elements`, in plugin order. Throws when
 * a `(module, tag)` pair is claimed twice — two lowerings for one pair would
 * make the winner depend on plugin order, which the app cannot see — and names
 * both owners.
 *
 * @example
 * createElementRegistry([{ name: '@acme/grid', elements: [{ module: '@acme/grid', tags: ['Row'] }] }])
 */
export function createElementRegistry(
  plugins: readonly { readonly name: string; readonly elements?: readonly ElementLowering[] | undefined }[],
): ElementRegistry {
  const entries = plugins.flatMap(({ name, elements }) => (elements ?? []).map((lowering): RegisteredElementLowering => ({ lowering, owner: name })))
  const claims = elementClaims(
    entries.map(({ lowering, owner }) => ({ owner, claim: lowering })),
    (tag, module, [first, second]) =>
      `element lowering for <${tag}> from ${module} is claimed by both "${first}" and "${second}". ` +
      `A (module, tag) pair has exactly one lowering — remove one of the two plugins from this app.`,
  )
  const styleBases = new Set(entries.flatMap(({ lowering }) => (lowering.styleBase === true ? lowering.tags : [])))

  return Object.freeze<ElementRegistry>({ entries, find: claims.find, isStyleBase: (name) => styleBases.has(name) })
}
