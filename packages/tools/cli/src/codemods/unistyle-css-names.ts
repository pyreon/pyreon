import { type Ctx, insert, isMemberName, moduleOf, replace } from './bindings'
import { type At, keyOf, type ProjectValues, projectValues, valueOf } from './project-values'
import { walk } from './scope'
import { placeAt } from './taken-from'
import type { ByHand, ProjectCodemod } from './types'

type Node = import('typescript').Node
type ObjectLiteral = import('typescript').ObjectLiteralExpression
type Property = import('typescript').ObjectLiteralElementLike

const ID = 'unistyle-css-names'
const UNISTYLE = '@pyreon/unistyle'
const DOCS = 'https://pyreon.dev/docs/unistyle#names-of-the-sides'

const OLD = /^border(Width|Style|Color|Radius)(X|Y|Top|Right|Bottom|Left)(Left|Right)?$/
const NEW = /^border(X|Y|Top|Right|Bottom|Left)(Left|Right)?(Width|Style|Color|Radius)$/
const MENTIONS = /border(?:Width|Style|Color|Radius)(?:X|Y|Top|Right|Bottom|Left)|border(?:X|Y|Top|Right|Bottom|Left)(?:Left|Right)?(?:Width|Style|Color|Radius)/

/** `borderWidthTop` → `borderTopWidth`. */
const renamed = (name: string): string => name.replace(OLD, 'border$2$3$1')
/** `borderTopWidth` → `borderWidthTop`. */
const before = (name: string): string => name.replace(NEW, 'border$3$1$2')

/** The methods of a component definition whose argument holds styles. */
const STYLED = new Set(['theme', 'states', 'sizes', 'variants', 'multiple', 'modifiers', 'params'])
/** Its other methods. What is left is a dimension with a name of the app: `.tones({ … })`. */
const OTHER = new Set(['attrs', 'config', 'styles', 'compose', 'statics', 'withTheme'])

/** Names of the types of `@pyreon/unistyle` that describe a style. */
const STYLE_TYPES = new Set(['ITheme', 'StylesTheme', 'ResponsiveStyleTheme'])

const both = (old: string, wins: string): string =>
  `this style has \`${old}\` and \`${renamed(old)}\`, which are one key now. Keep \`${renamed(old)}\` with the value of \`${wins}\`: that is the one 0.62 drew (0.61 knows only \`${old}\`)`

const wins = (side: string, whole: string): string =>
  `\`${side}\` wins over \`${whole}\` now, also where it is written first, as \`paddingTop\` does. In 0.62 the later one won. Remove \`${side}\` if it should have no effect`

const elsewhere = (old: string): string => `if this is a style of Pyreon: \`${old}\` is \`${renamed(old)}\` now, and the old name draws nothing. ${DOCS}`

/** Is `call` a step of a component definition that is given styles? */
function isStyled({ ts }: Ctx, call: import('typescript').CallExpression): boolean {
  if (!ts.isPropertyAccessExpression(call.expression)) return false
  const name = call.expression.name.text
  if (STYLED.has(name)) return true
  if (OTHER.has(name)) return false
  // `el.theme(…).tones(…)` and `el.tones(…).theme(…)`
  let down: Node = call.expression.expression
  while (ts.isCallExpression(down) && ts.isPropertyAccessExpression(down.expression)) {
    if (STYLED.has(down.expression.name.text)) return true
    down = down.expression.expression
  }
  let up: Node = call.parent
  while (ts.isPropertyAccessExpression(up) && ts.isCallExpression(up.parent) && up.parent.expression === up) {
    if (STYLED.has(up.name.text)) return true
    up = up.parent.parent
  }

  return false
}

/** Where a file of the project says that a value is a style. */
function stylesIn(ctx: Ctx): Node[] {
  const { ts, sf } = ctx
  const styles = new Set<string>()
  const types = new Set<string>()
  for (const st of sf.statements) {
    if (!ts.isImportDeclaration(st) || moduleOf(ts, st.moduleSpecifier) !== UNISTYLE) continue
    const named = st.importClause?.namedBindings
    if (!named || !ts.isNamedImports(named)) continue
    for (const el of named.elements) {
      const name = (el.propertyName ?? el.name).text
      if (name === 'styles') styles.add(el.name.text)
      if (STYLE_TYPES.has(name)) types.add(el.name.text)
    }
  }
  const isStyleType = (type: Node | undefined): boolean => {
    let found = false
    const visit = (node: Node): void => {
      if (ts.isTypeReferenceNode(node) && ts.isIdentifier(node.typeName) && types.has(node.typeName.text)) found = true
      ts.forEachChild(node, visit)
    }
    if (type && types.size > 0) visit(type)

    return found
  }

  const found: Node[] = []
  walk(ctx, (node) => {
    if (ts.isCallExpression(node)) {
      if (isStyled(ctx, node)) found.push(...node.arguments)
      const [options] = node.arguments
      if (ts.isIdentifier(node.expression) && styles.has(node.expression.text) && options && ts.isObjectLiteralExpression(options)) {
        for (const p of options.properties) if (keyOf(ctx, p) === 'theme' && ts.isPropertyAssignment(p)) found.push(p.initializer)
      }
    }
    if (ts.isVariableDeclaration(node) && node.initializer && isStyleType(node.type)) found.push(node.initializer)
    if (ts.isSatisfiesExpression(node) && isStyleType(node.type)) found.push(node.expression)
    if (ts.isFunctionLike(node) && isStyleType(node.type)) found.push(node)
  })

  return found
}

/** What a function gives: the expression of an arrow, or every `return` that is its own. */
function resultsOf({ ts }: Ctx, fn: Node): Node[] {
  const { body } = fn as { body?: Node }
  if (!body) return []
  if (!ts.isBlock(body)) return [body]
  const results: Node[] = []
  const visit = (node: Node): void => {
    if (ts.isFunctionLike(node)) return
    if (ts.isReturnStatement(node) && node.expression) results.push(node.expression)
    ts.forEachChild(node, visit)
  }
  ts.forEachChild(body, visit)

  return results
}

type Place = { at: At; message: string }

/** The object literals that are styles, however a component definition gets them. */
function styleObjects(values: ProjectValues, from: readonly At[]): At<ObjectLiteral>[] {
  const found: At<ObjectLiteral>[] = []
  const seen = new Set<Node>()
  const visit = (at: At): void => {
    const { ctx, node } = values.follow(at)
    if (seen.has(node)) return
    seen.add(node)
    const { ts } = ctx
    const on = (...parts: readonly (Node | undefined)[]): void => {
      for (const part of parts) if (part) visit({ ctx, node: part })
    }
    if (ts.isObjectLiteralExpression(node)) {
      found.push({ ctx, node })
      for (const p of node.properties) {
        if (ts.isSpreadAssignment(p)) on(p.expression)
        else if (ts.isPropertyAssignment(p)) on(p.initializer)
        else if (ts.isShorthandPropertyAssignment(p)) on(p.name)
        else on(...resultsOf(ctx, p))
      }
    } else if (ts.isArrayLiteralExpression(node)) on(...node.elements)
    else if (ts.isSpreadElement(node) || ts.isAwaitExpression(node)) on(node.expression)
    else if (ts.isConditionalExpression(node)) on(node.whenTrue, node.whenFalse)
    else if (ts.isBinaryExpression(node)) on(node.left, node.right)
    else if (ts.isElementAccessExpression(node)) on(node.expression)
    else if (ts.isFunctionLike(node)) on(...resultsOf(ctx, node))
    else if (ts.isCallExpression(node)) {
      const callee = values.follow({ ctx, node: node.expression })
      const isOwn = ts.isFunctionLike(callee.node)
      if (isOwn) visit(callee)
      // `Object.assign`, `mode`, `.map` and most helpers hand on what they are given. One that has such a name in it may read it.
      if (!isOwn || !MENTIONS.test(callee.node.getText(callee.ctx.sf))) on(...node.arguments)
    }
  }
  for (const at of from) visit(at)

  return found
}

/** The keys that cover a side which 0.62 drew: `borderWidth` and `borderWidthY` for `borderTopWidth`. None for a key that is new. */
function wholesOf(side: string): string[] {
  const [, place, corner, what] = NEW.exec(side)!
  if (what === 'Radius') return corner ? [`border${what}`, `border${what}${place}`, `border${what}${corner}`] : []
  if (place === 'X' || place === 'Y') return []

  return [`border${what}`, `border${what}${place === 'Top' || place === 'Bottom' ? 'Y' : 'X'}`]
}

export const unistyleCssNames: ProjectCodemod = {
  id: ID,
  package: UNISTYLE,
  alsoMigrates: ['@pyreon/rocketstyle'],
  introducedIn: '0.63.0',
  description:
    'Rename the style keys whose side stood at the end to the CSS names: `borderWidthTop` → `borderTopWidth`, `borderRadiusTopLeft` → `borderTopLeftRadius`, `borderWidthX` → `borderXWidth`.',
  note: `A side wins over the whole in every order, as with \`padding\`: \`{ borderTopWidth: 0, borderWidth: 1 }\` has no line on top. ${DOCS}`,
  matches: (p) => /\.[mc]?[jt]sx?$/.test(p),
  transformProject: (_root, files) => {
    if (!files.some(({ source }) => MENTIONS.test(source))) return { files: [], byHand: [] }
    const values = projectValues(ID, files)
    const byHand = new Map<string, { path: string } & ByHand>()
    const list = ({ at: { ctx, node }, message }: Place): void => {
      const place = { path: ctx.sf.fileName, ...placeAt(ctx, node, message) }
      byHand.set(`${place.path}:${place.line} ${message}`, place)
    }
    const starts = files.flatMap(({ path, source }): At[] => {
      // A component definition, or something of unistyle: other files are read when one of these uses them.
      if (!/\.\s*(?:theme|states|sizes|variants|multiple|modifiers|params)\s*\(/.test(source) && !source.includes(UNISTYLE)) return []
      const ctx = values.file(path)

      return stylesIn(ctx).map((node) => ({ ctx, node }))
    })

    const done = new Set<Node>()
    const changed = new Set<Ctx>()
    /** The values that have a new name: who reads them under the old one is renamed as well. */
    const moved = new Set<Node>()

    for (const { ctx, node: object } of styleObjects(values, starts)) {
      const { ts } = ctx
      const keys = object.properties.map((p) => keyOf(ctx, p))
      object.properties.forEach((p: Property, i) => {
        const key = keys[i]
        if (key === undefined || !p.name) return
        if (OLD.test(key)) {
          done.add(p.name)
          const other = keys.indexOf(renamed(key))
          if (other !== -1) {
            list({ at: { ctx, node: p }, message: both(key, drawnLast(keys, key, i, other)) })

            return
          }
          changed.add(ctx)
          moved.add(valueOf(ctx, p))
          if (ts.isShorthandPropertyAssignment(p)) insert(ctx, p.name.getStart(ctx.sf), `${renamed(key)}: `)
          else if (ts.isIdentifier(p.name)) replace(ctx, p.name, renamed(key))
          else ctx.edits.push({ start: p.name.getStart(ctx.sf) + 1, end: p.name.getEnd() - 1, text: renamed(key) })
        } else if (NEW.test(key) && !keys.includes(before(key))) {
          const whole = wholesOf(key).find((name) => keys.lastIndexOf(name) > i)
          if (whole) list({ at: { ctx, node: p }, message: wins(key, renamed(whole)) })
        }
      })
    }

    for (const { path, source } of files) {
      if (!MENTIONS.test(source)) continue
      const ctx = values.file(path)
      const { ts } = ctx
      walk(ctx, (node) => {
        if (!(ts.isIdentifier(node) || ts.isStringLiteralLike(node)) || !OLD.test(node.text) || done.has(node)) return
        const { parent } = node
        // A variable of the app with such a name. In `{ borderWidthTop }` and `const { borderWidthTop } = t` it is a key too.
        const isKey = !ts.isIdentifier(node) || isMemberName(ts, node) || ts.isShorthandPropertyAssignment(parent) || (ts.isBindingElement(parent) && !parent.propertyName && ts.isObjectBindingPattern(parent.parent))
        if (!isKey) return
        if (ts.isPropertyAccessExpression(parent)) {
          const value = values.field(values.follow({ ctx, node: parent.expression }), node.text)
          if (value && moved.has(value.node)) {
            changed.add(ctx)
            replace(ctx, node, renamed(node.text))

            return
          }
        }
        list({ at: { ctx, node }, message: elsewhere(node.text) })
      })
    }

    return {
      files: [...changed].map((ctx) => ({ path: ctx.sf.fileName, next: written(ctx) })),
      byHand: [...byHand.values()],
    }
  },
}

/** Which of two names of one side 0.62 drew: it wrote all old names where the first of them, or the whole, stands. */
function drawnLast(keys: readonly (string | undefined)[], old: string, at: number, other: number): string {
  const what = OLD.exec(old)![1]
  const first = keys.findIndex((key) => key === `border${what}` || (key !== undefined && OLD.exec(key)?.[1] === what))

  return Math.min(first, at) > other ? old : renamed(old)
}

/** The file with its edits. */
function written({ sf, edits }: Ctx): string {
  let out = sf.text
  for (const { start, end, text } of edits.sort((a, b) => b.start - a.start)) out = out.slice(0, start) + text + out.slice(end)

  return out
}
