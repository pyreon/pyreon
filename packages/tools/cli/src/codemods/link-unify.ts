import { applyEdits, type Ctx, moduleOf, parse, renameBinding, replace } from './bindings'
import { placeAt, takenFrom } from './taken-from'
import type { ByHand, Codemod } from './types'

type Node = import('typescript').Node
type Identifier = import('typescript').Identifier

const ROUTER = '@pyreon/router'
const ZERO = new Set(['@pyreon/zero', '@pyreon/zero/link'])

/** Router exports that got a new name. */
const RENAMED = new Map([
  ['RouterLink', 'Link'],
  ['RouterLinkProps', 'LinkProps'],
])

/** Exports of zero whose replacement depends on what the code wants. */
const GONE = new Map([
  ['createLink', '`createLink` is gone: write the component and call `useLink(props)` in it'],
  ['LinkRenderProps', '`LinkRenderProps` is gone with `createLink`: the props of a component around `useLink` are `LinkProps`'],
  ['prefetchRoute', '`prefetchRoute(path)` is gone: `router.preloadComponents(path)` loads the code of a route'],
])

/** Members of zero's old `useLink()` result, and the member that replaces each. */
const USE_LINK_MEMBERS = new Map([
  ['handleClick', 'navigate'],
  ['handleMouseEnter', 'prefetch'],
  ['handleTouchStart', 'prefetch'],
])

interface Bindings {
  /** Unaliased imports of a renamed router export: specifier per old name. */
  plain: Map<string, import('typescript').ImportSpecifier>
  /** Local names of the router's link, and of zero's (which took `href`). */
  routerLinks: Set<string>
  zeroLinks: Set<string>
  /** Local names of zero's `useLink`. */
  useLinks: Set<string>
  /** `import * as R from '@pyreon/router'` names. */
  namespaces: Set<string>
}

function scanRouterImport(ctx: Ctx, el: import('typescript').ImportSpecifier, found: Bindings): void {
  const imported = (el.propertyName ?? el.name).text
  const next = RENAMED.get(imported)
  if (next === undefined) return
  if (imported === 'RouterLink') found.routerLinks.add(el.name.text)
  // `RouterLink as X` keeps X: only the imported name changes.
  if (el.propertyName !== undefined) replace(ctx, el.propertyName, next)
  else found.plain.set(imported, el)
}

/** `export { RouterLink } from '@pyreon/router'`: the re-export keeps its public name. */
function scanExport(ctx: Ctx, st: import('typescript').ExportDeclaration): void {
  const { ts } = ctx
  if (moduleOf(ts, st.moduleSpecifier) !== ROUTER || st.exportClause === undefined || !ts.isNamedExports(st.exportClause)) return
  for (const el of st.exportClause.elements) {
    const next = RENAMED.get((el.propertyName ?? el.name).text)
    if (next === undefined) continue
    if (el.propertyName !== undefined) replace(ctx, el.propertyName, next)
    else replace(ctx, el.name, `${next} as ${el.name.text}`)
  }
}

function scanStatements(ctx: Ctx): Bindings {
  const { ts } = ctx
  const found: Bindings = {
    plain: new Map(),
    routerLinks: new Set(),
    zeroLinks: new Set(),
    useLinks: new Set(),
    namespaces: new Set(),
  }
  for (const st of ctx.sf.statements) {
    if (ts.isExportDeclaration(st)) {
      scanExport(ctx, st)
      continue
    }
    if (!ts.isImportDeclaration(st)) continue
    const from = moduleOf(ts, st.moduleSpecifier)
    const named = st.importClause?.namedBindings
    if (named === undefined) continue
    if (ts.isNamespaceImport(named)) {
      if (from === ROUTER) found.namespaces.add(named.name.text)
      continue
    }
    for (const el of named.elements) {
      if (from === ROUTER) scanRouterImport(ctx, el, found)
      if (!ZERO.has(from)) continue
      const imported = (el.propertyName ?? el.name).text
      if (imported === 'Link') found.zeroLinks.add(el.name.text)
      if (imported === 'useLink') found.useLinks.add(el.name.text)
    }
  }

  return found
}

/** `'hover'` → `'intent'`, also in the branches of a ternary. */
function rewriteHover(ctx: Ctx, value: Node | undefined): void {
  const { ts } = ctx
  if (value === undefined) return
  if (ts.isStringLiteralLike(value)) {
    if (value.text === 'hover') ctx.edits.push({ start: value.getStart(ctx.sf) + 1, end: value.getEnd() - 1, text: 'intent' })
  } else if (ts.isJsxExpression(value) || ts.isParenthesizedExpression(value)) {
    rewriteHover(ctx, value.expression)
  } else if (ts.isConditionalExpression(value)) {
    rewriteHover(ctx, value.whenTrue)
    rewriteHover(ctx, value.whenFalse)
  }
}

/** The props of one link: JSX attributes, or the object literal of `h(Link, { … })`. */
function rewriteProps(ctx: Ctx, props: readonly Node[], wasZero: boolean): void {
  const { ts } = ctx
  const nameOf = (p: Node): string | undefined => {
    const name = (p as { name?: Node }).name

    return name !== undefined && (ts.isIdentifier(name) || ts.isStringLiteral(name)) ? name.text : undefined
  }
  const hasTo = props.some((p) => nameOf(p) === 'to')
  for (const p of props) {
    const name = nameOf(p)
    if (name === 'href' && wasZero && !hasTo) {
      replace(ctx, (p as unknown as { name: Node }).name, ts.isShorthandPropertyAssignment(p) ? 'to: href' : 'to')
    }
    if (name === 'prefetch' && (ts.isJsxAttribute(p) || ts.isPropertyAssignment(p))) rewriteHover(ctx, p.initializer)
  }
}

function rewriteLinks(ctx: Ctx, found: Bindings): void {
  const { ts } = ctx
  const isLink = (n: Node): n is Identifier => ts.isIdentifier(n) && (found.routerLinks.has(n.text) || found.zeroLinks.has(n.text))
  const visit = (node: Node): void => {
    if (ts.isJsxSelfClosingElement(node) || ts.isJsxOpeningElement(node)) {
      if (isLink(node.tagName)) rewriteProps(ctx, node.attributes.properties, found.zeroLinks.has(node.tagName.text))
    } else if (ts.isCallExpression(node) && node.arguments.length >= 2) {
      const [component, props] = node.arguments
      if (component !== undefined && props !== undefined && isLink(component) && ts.isObjectLiteralExpression(props)) {
        rewriteProps(ctx, props.properties, found.zeroLinks.has(component.text))
      }
    } else if (
      ts.isPropertyAccessExpression(node) &&
      ts.isIdentifier(node.expression) &&
      found.namespaces.has(node.expression.text) &&
      node.name.text === 'RouterLink'
    ) {
      replace(ctx, node.name, 'Link')
    }
    ts.forEachChild(node, visit)
  }
  visit(ctx.sf)
}

/** `const link = useLink(…)` members, and `const { handleClick } = useLink(…)`. */
function rewriteUseLink(ctx: Ctx, useLinks: ReadonlySet<string>): void {
  const { ts } = ctx
  const results = new Set<string>()
  const others = new Set<string>()
  const isUseLink = (n: Node | undefined): boolean =>
    n !== undefined && ts.isCallExpression(n) && ts.isIdentifier(n.expression) && useLinks.has(n.expression.text)
  const collect = (node: Node): void => {
    if (ts.isVariableDeclaration(node) && isUseLink(node.initializer)) {
      if (ts.isIdentifier(node.name)) results.add(node.name.text)
      else if (ts.isObjectBindingPattern(node.name)) {
        for (const el of node.name.elements) {
          const key = el.propertyName ?? el.name
          const next = ts.isIdentifier(key) ? USE_LINK_MEMBERS.get(key.text) : undefined
          if (next === undefined) continue
          if (el.propertyName !== undefined) replace(ctx, el.propertyName, next)
          else replace(ctx, el.name, `${next}: ${(el.name as Identifier).text}`)
        }
      }
    } else if ((ts.isVariableDeclaration(node) || ts.isParameter(node) || ts.isBindingElement(node)) && ts.isIdentifier(node.name)) {
      others.add(node.name.text)
    }
    ts.forEachChild(node, collect)
  }
  collect(ctx.sf)
  const visit = (node: Node): void => {
    if (ts.isPropertyAccessExpression(node) && ts.isIdentifier(node.expression)) {
      const name = node.expression.text
      const next = USE_LINK_MEMBERS.get(node.name.text)
      // A name that is also something else in this file is left for the type checker.
      if (next !== undefined && results.has(name) && !others.has(name)) replace(ctx, node.name, next)
    }
    ts.forEachChild(node, visit)
  }
  visit(ctx.sf)
}

/**
 * 0.60 has one navigation link: `Link` from `@pyreon/router`, which
 * `@pyreon/zero` re-exports.
 *
 * - `RouterLink` / `RouterLinkProps` become `Link` / `LinkProps`. When the file
 *   already uses that name for something else, the import becomes
 *   `Link as RouterLink` and the body stays as it is.
 * - zero's `<Link href>` becomes `<Link to>` (also in `h(Link, { href })`).
 * - `prefetch="hover"` becomes `prefetch="intent"`.
 * - The members of zero's `useLink()` result: `handleClick` → `navigate`,
 *   `handleMouseEnter` / `handleTouchStart` → `prefetch`.
 *
 * NOT rewritten, because the replacement depends on what the code wants:
 * `createLink(…)`, `prefetchRoute(…)` and `LinkRenderProps`. They are listed by
 * hand, and so is `<zero.Link href>` of an `import * as zero`; the upgrade guide
 * has the replacement for each.
 */
export const linkUnify: Codemod = {
  id: 'link-unify',
  package: '@pyreon/router',
  alsoMigrates: ['@pyreon/zero'],
  introducedIn: '0.60.0',
  description:
    'One link: `RouterLink` becomes `Link`, zero\'s `<Link href>` becomes `<Link to>`, `prefetch="hover"` becomes `"intent"`, and `useLink()` members get their new names.',
  note: 'A link under another name (`const L = Link`) or with its props in a spread is not followed: rename `href` to `to` there yourself. https://pyreon.dev/docs/upgrading-to-v1#one-link',
  matches: (p) => /\.[mc]?[jt]sx?$/.test(p),
  transform(source, relPath) {
    if (!source.includes('@pyreon/router') && !source.includes('@pyreon/zero')) return null
    if (!/\bRouterLink(Props)?\b|\bLink\b|\buseLink\b/.test(source)) return null
    const ctx = parse('link-unify', source, relPath)
    const found = scanStatements(ctx)
    for (const [from, spec] of found.plain) renameBinding(ctx, spec, from, RENAMED.get(from) as string)
    rewriteLinks(ctx, found)
    if (found.useLinks.size > 0) rewriteUseLink(ctx, found.useLinks)

    return applyEdits(ctx, source)
  },
  byHand(source, relPath) {
    if (!source.includes('@pyreon/zero') || !/\bLink\b|\bcreateLink\b|\bprefetchRoute\b|\bLinkRenderProps\b/.test(source)) return []
    const ctx = parse('link-unify', source, relPath)
    const { ts } = ctx
    const hasHref = (node: Node): boolean =>
      (ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) &&
      node.attributes.properties.some((p) => ts.isJsxAttribute(p) && ts.isIdentifier(p.name) && p.name.text === 'href')

    return takenFrom(ctx, ZERO, new Set([...GONE.keys(), 'Link'])).flatMap(({ name, node, by }): ByHand[] => {
      const gone = GONE.get(name)
      if (gone !== undefined) return [placeAt(ctx, node, gone)]

      return by === 'member' && hasHref(node.parent) ? [placeAt(ctx, node, "`href` of this link is `to` now, and its `prefetch=\"hover\"` is `\"intent\"`")] : []
    })
  },
}
