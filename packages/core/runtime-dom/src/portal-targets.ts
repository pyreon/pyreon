import type { PortalHost } from '@pyreon/core/internal'

/**
 * Where the hydration walk meets live Portals (#5434). A Portal appends its content to its target. The target can be an
 * element the server rendered and hydration has not reached yet, so the walk must be able to tell what a Portal owns from
 * server content: an element's server content ends where its first Portal starts.
 *
 * Which Portals are live is `<Portal>`'s own knowledge (`@pyreon/core`). `mountChild` hands it this host, and the first
 * Portal that mounts puts its answers in: an app without a Portal bundles none of them and pays a null check. Nothing is
 * registered when a module loads, and the server never gets here.
 *
 * The host exists once, here, whatever the number of `@pyreon/core` copies: a Portal of a second copy has another
 * `PortalSymbol`, so it never mounts and never reaches it (core's duplicate check reports the second copy as it loads).
 */
export const portalHost: PortalHost = {}

/** The node that ends `parent`'s own content: its first live Portal, or null for the end of its child list. */
export function contentEnd(parent: Node): ChildNode | null {
  return portalHost.end?.(parent) ?? null
}

/** Whether `node` starts the first live Portal of its parent, so that it is no server content. */
export function isPortalStart(node: Node): boolean {
  return node === contentEnd(node.parentNode as Node)
}

/** Remove `parent`'s own content from `node` on (all of it by default), and nothing a live Portal owns. */
export function clearContent(parent: Node, node: ChildNode | null = parent.firstChild, end: Node | null = contentEnd(parent)): void {
  while (node && node !== end) {
    const next: ChildNode | null = node.nextSibling
    node.remove()
    node = next
  }
}
