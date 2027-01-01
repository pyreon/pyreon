/**
 * Solid's rule for JSX: what an expression reads, updates the place where it stands. A component body runs once, and Solid's
 * compiler makes a function of each expression that calls something or reads a member. This pass does the same as edits in the
 * source, by the rules of `babel-plugin-jsx-dom-expressions` 0.40. The JSX itself stays, so whatever compiles it goes on as before.
 *
 *     <p title={name()}>{count()}</p>   →   <p title={() => (name())}>{() => (count())}</p>
 *     <Row of={row()} />                →   <Row of={_$live(() => (row()))} />
 */
import { type JSXAttributeItem, type JSXChild, type JSXElement, type JSXFragment, type Node, Visitor } from 'oxc-parser'
import { bareValue, ModuleSyntax } from './module-syntax'
import { declarationOf, type Scope, trackScopes } from './scopes'
import { SourceMapChain, type SourceMapLike, type TextEdit } from './source-map-chain'

type Jsx = JSXElement | JSXFragment
type Attribute = Extract<JSXAttributeItem, { type: 'JSXAttribute' }>
type Spread = Extract<JSXAttributeItem, { type: 'JSXSpreadAttribute' }>

/** What the edits call, from the layer. */
const HELPERS = {
  live: '_$live',
  place: '_$place',
  spread: '_$spread',
  placed: '_$placed',
  cond: '_$cond',
  kids: '_$kids',
  on: '_$on',
  prop: '_$prop',
  bound: '_$bound',
}

/** The name that a condition gets its tests by. It is a parameter, so one inside another is no conflict. */
const TEST = '_$test'
const LAYER = '@pyreon/solid-compat'
const RUNTIME = `${LAYER}/internal`

export interface SolidReads {
  edits: TextEdit[]
  /** The import of what the edits call. It goes to the end, where it moves nothing. */
  tail: string
}

/** `isDev`: the file tells the layer that it was read, so a component of a file that nobody compiled can get a warning. */
export function solidReads(module: ModuleSyntax, isDev: boolean): SolidReads {
  if (!module.program) return { edits: [], tail: '' }
  const { code } = module
  const found: Jsx[] = []
  const scopeOf = new Map<Node, Scope>()
  const namespaces = new Set<string>()
  const pyreons = new Set<string>()
  const scopes = trackScopes()
  new Visitor({
    ...scopes.visitor,
    ImportDeclaration(node) {
      scopes.visitor.ImportDeclaration?.(node)
      const from = node.source.value
      const isPyreon = from.startsWith('@pyreon/') && !from.startsWith(LAYER)
      for (const { type, local } of node.specifiers) {
        if (type === 'ImportNamespaceSpecifier') namespaces.add(local.name)
        if (isPyreon) pyreons.add(local.name)
      }
    },
    JSXElement(node) {
      found.push(node)
      scopeOf.set(node, scopes.current())
    },
    JSXFragment(node) {
      found.push(node)
    },
  }).visit(module.program)

  const rule = new Rule(namespaces, onceMarks(code))
  const text = new Wraps(code)
  for (const jsx of found) {
    const component = pyreons.has(ownerOf(jsx)) ? 'place' : 'live'
    const part = isComponent(jsx) ? component : undefined
    if (jsx.type === 'JSXElement') attributes(jsx, part, rule, text, scopeOf.get(jsx) as Scope)
    children(jsx, part, rule, text)
  }

  const edits = text.edits()
  let tail = text.imports()
  const [first] = module.program.body
  if (isDev && first && found.length > 0) {
    // Before the first statement, as a page may be shown while the file still runs.
    edits.unshift({ start: first.start, end: first.start, text: `_$seen(${JSON.stringify(module.id.split('?')[0])});` })
    tail += `\nimport { _seen as _$seen } from '${RUNTIME}'`
  }

  return { edits, tail }
}

/** One file, as the plugin gives it to a Solid app: for the tests of the layer. */
export function compileSolid(code: string, id: string, isDev = false): { code: string; map: SourceMapLike | null } {
  const chain = new SourceMapChain(code, id)
  const { edits, tail } = solidReads(new ModuleSyntax(code, id), isDev)
  chain.edit(edits)
  chain.append(tail)

  return { code: chain.code, map: chain.map() }
}

// ─── What is live ────────────────────────────────────────────────────────────

/** The places after a `/*@once*\/`: what stands there is read once. */
function onceMarks(code: string): Set<number> {
  const marks = new Set<number>()
  if (code.includes('@once')) for (const { index, 0: mark } of code.matchAll(/\/\*\s*@once\s*\*\/\s*/g)) marks.add(index + mark.length)

  return marks
}

function isFunction(node: Node): boolean {
  return node.type === 'ArrowFunctionExpression' || node.type === 'FunctionExpression' || node.type === 'FunctionDeclaration'
}

function isJsx(node: Node): node is Jsx {
  return node.type === 'JSXElement' || node.type === 'JSXFragment'
}

function nodesIn(node: Node): Node[] {
  const inside: Node[] = []
  for (const value of Object.values(node)) {
    for (const item of Array.isArray(value) ? value : [value]) {
      if (typeof (item as Node | null)?.type === 'string') inside.push(item as Node)
    }
  }

  return inside
}

class Rule {
  readonly #namespaces: ReadonlySet<string>
  readonly #once: ReadonlySet<number>

  constructor(namespaces: ReadonlySet<string>, once: ReadonlySet<number>) {
    this.#namespaces = namespaces
    this.#once = once
  }

  /** The expression may give another value later: it calls something or reads a member. `tags`: JSX counts too. */
  isLive(value: Node, tags = false): boolean {
    return !this.#once.has(value.start) && this.#reads(value, tags)
  }

  #reads(value: Node, tags: boolean): boolean {
    const node = bareValue(value)
    if (isFunction(node)) return false
    // A member of `import * as styles` is an import like any other.
    if (node.type === 'MemberExpression' && node.object.type === 'Identifier' && this.#namespaces.has(node.object.name)) {
      return node.computed && this.isLive(node.property, tags)
    }

    return readsBelow(node, tags)
  }

  /**
   * The value is JSX, or has some in it, and a part of that is evaluated when it is made: a handler, a spread. All other live
   * parts are functions by then. `<Show when={user()}><button onClick={user().select} /></Show>` has to wait for its user.
   */
  isMadeWithReads(value: Node): boolean {
    const node = bareValue(value)
    if (isFunction(node)) return false
    if (!isJsx(node)) return nodesIn(node).some((inside) => this.isMadeWithReads(inside))
    if (node.type === 'JSXElement' && node.openingElement.attributes.some((item) => this.#isReadAtOnce(item, isComponent(node)))) return true

    // A component gets such content as a function.
    return !isComponent(node) && this.hasMadeWithReads(node.children)
  }

  hasMadeWithReads(content: readonly JSXChild[]): boolean {
    return content.some((child) => {
      const value = child.type === 'JSXExpressionContainer' ? child.expression : child

      return this.#isNowRead(value) || (!this.isLive(value) && this.isMadeWithReads(value))
    })
  }

  #isReadAtOnce(item: JSXAttributeItem, isPart: boolean): boolean {
    if (item.type === 'JSXSpreadAttribute') return isLiveSpread(item.argument, this)
    const value = item.value?.type === 'JSXExpressionContainer' ? item.value.expression : undefined
    if (!value || nameOf(item) === 'ref') return false

    return this.#isNowRead(value) || (!isPart && isHandler(nameOf(item)) && this.isLive(value))
  }

  /** Marked `@once`, and not a plain value. */
  #isNowRead(value: Node): boolean {
    return this.#once.has(value.start) && this.#reads(value, false)
  }
}

function readsBelow(node: Node, tags: boolean): boolean {
  if (isFunction(node)) return false
  if (isJsx(node)) return tags && (node.type === 'JSXElement' || node.children.length > 0)
  switch (node.type) {
    case 'CallExpression':
    case 'ImportExpression':
    case 'MemberExpression':
    case 'SpreadElement':
    case 'TaggedTemplateExpression':
      return true
    case 'BinaryExpression':
      if (node.operator === 'in') return true
  }

  return nodesIn(node).some((inside) => readsBelow(inside, tags))
}

/** Props that go on, `{...props}`, are live too: they hold the getters of the component. */
function isLiveSpread(value: Node, rule: Rule): boolean {
  return rule.isLive(value) || bareValue(value).type === 'Identifier'
}

// ─── The edits ───────────────────────────────────────────────────────────────

class Wraps {
  readonly #code: string
  readonly #opens: TextEdit[] = []
  readonly #closes: TextEdit[] = []
  readonly #used = new Set<keyof typeof HELPERS>()

  constructor(code: string) {
    this.#code = code
  }

  /** Put `open` and `close` around the text from `start` to `end`. The outer one first. */
  around({ start, end }: { start: number; end: number }, open: string, close: string): void {
    this.#opens.push({ start, end: start, text: open })
    this.after(end, close)
  }

  after(at: number, text: string): void {
    this.#closes.unshift({ start: at, end: at, text })
  }

  replace(start: number, end: number, text: string): void {
    this.#opens.push({ start, end, text })
  }

  textOf({ start, end }: Node): string {
    return this.#code.slice(start, end)
  }

  helper(name: keyof typeof HELPERS): string {
    this.#used.add(name)

    return HELPERS[name]
  }

  /** In order. What ends at a place comes before what begins there. */
  edits(): TextEdit[] {
    return [...this.#closes, ...this.#opens].sort((a, b) => a.start - b.start)
  }

  imports(): string {
    const names = [...this.#used].map((name) => `_${name} as ${HELPERS[name]}`)

    return names.length > 0 ? `\nimport { ${names.join(', ')} } from '${RUNTIME}'` : ''
  }
}

function nameOf({ name }: Attribute): string {
  return name.type === 'JSXNamespacedName' ? `${name.namespace.name}:${name.name.name}` : name.name
}

function isHandler(name: string): boolean {
  return name.startsWith('on')
}

function isComponent(jsx: Jsx): boolean {
  if (jsx.type === 'JSXFragment') return false
  const { name } = jsx.openingElement

  return name.type === 'JSXMemberExpression' || (name.type === 'JSXIdentifier' && !/^[a-z]/.test(name.name))
}

/** The variable that a tag begins with: `UI` of `<UI.Button>`. */
function ownerOf(jsx: Jsx): string {
  if (jsx.type === 'JSXFragment') return ''
  let { name } = jsx.openingElement
  while (name.type === 'JSXMemberExpression') name = name.object

  return name.type === 'JSXIdentifier' ? name.name : ''
}

function attributes(jsx: JSXElement, part: Part | undefined, rule: Rule, text: Wraps, scope: Scope): void {
  let spreads = 0
  let directives = 0
  for (const item of jsx.openingElement.attributes) {
    if (item.type === 'JSXSpreadAttribute') {
      if (isLiveSpread(item.argument, rule)) spread(item, spreads++, rule, text, part === 'place' ? 'placed' : 'spread')
      continue
    }
    const directive = part ? undefined : directiveOf(item, text)
    if (directive) use(item, directive, directives++, text)
    else if (part) partAttribute(item, rule, text, scope)
    else elementAttribute(item, rule, text, scope)
  }
}

/** Read by the runtime, at its place among the attributes. */
function spread(item: Spread, at: number, rule: Rule, text: Wraps, as: 'spread' | 'placed'): void {
  const isCall = rule.isLive(item.argument)
  text.replace(item.start, text.textOf(item).indexOf('...') + item.start + 3, `_spread${at}={${text.helper(as)}(${isCall ? '() => ' : ''}(`)
  text.after(item.end - 1, '))')
}

function use(item: Attribute, directive: string, at: number, text: Wraps): void {
  const value = expressionOf(item)
  const open = `_use${at}={[${directive}, () => (`
  if (value) {
    text.replace(item.start, value.start, open)
    text.after(value.end, ')]')
  } else text.replace(item.start, item.end, `${open}${item.value ? text.textOf(item.value) : true})]}`)
}

function expressionOf(item: Attribute): Node | undefined {
  const value = item.value?.type === 'JSXExpressionContainer' ? item.value.expression : undefined

  return value?.type === 'JSXEmptyExpression' ? undefined : value
}

function partAttribute(item: Attribute, rule: Rule, text: Wraps, scope: Scope): void {
  const value = expressionOf(item)
  if (item.value && isJsx(item.value) && rule.isMadeWithReads(item.value)) {
    text.around(item.value, `{${text.helper('live')}(() => (`, '))}')
  } else if (value && nameOf(item) === 'ref') reference(value, text, scope)
  else if (value) prop(value, rule, text)
}

function elementAttribute(item: Attribute, rule: Rule, text: Wraps, scope: Scope): void {
  const name = nameOf(item)
  const value = expressionOf(item)
  const kind = item.name.type === 'JSXNamespacedName' ? item.name.namespace.name : ''
  if (item.name.type === 'JSXNamespacedName' && (kind === 'attr' || kind === 'bool')) {
    text.replace(item.name.start, item.name.end, item.name.name.name)
  }
  if (!value) return
  if (kind === 'bool') text.around(value, `${rule.isLive(value) ? '() => ' : ''}!!(`, ')')
  else if (isHandler(name)) {
    if (bareValue(value).type === 'ArrayExpression') text.around(value, `${text.helper('bound')}(`, ')')
  } else if (name === 'ref') reference(value, text, scope)
  else if (rule.isLive(value)) text.around(value, '() => (', ')')
}

/** What is done with the element itself: `use:`, a listener that no other element gets first, and a property. */
function directiveOf({ name }: Attribute, text: Wraps): string | undefined {
  if (name.type !== 'JSXNamespacedName') return undefined
  const of = name.name.name
  switch (name.namespace.name) {
    case 'use':
      return of
    case 'on':
      return `${text.helper('on')}(${JSON.stringify(of)})`
    case 'oncapture':
      return `${text.helper('on')}(${JSON.stringify(of)}, true)`
    case 'prop':
      return `${text.helper('prop')}(${JSON.stringify(of)})`
  }

  return undefined
}

/** `ref={box}` sets a variable. A function that has the name is called. */
function reference(value: Node, text: Wraps, scope: Scope): void {
  const node = bareValue(value)
  if (isFunction(node)) return
  if (node.type === 'Identifier' && declarationOf(node.name, scope) === 'fixed') return
  const call = "typeof _$ref === 'function' && _$ref(_$el)"
  if (node.type === 'Identifier' || node.type === 'MemberExpression') {
    const target = text.textOf(node)
    text.replace(value.start, value.end, `(_$el) => { const _$ref = ${target}; typeof _$ref === 'function' ? _$ref(_$el) : (${target} = _$el) }`)
  } else if (node.type === 'ChainExpression' && node.expression.type === 'MemberExpression') {
    const { object } = node.expression
    const holder = text.textOf(object)
    const member = text.textOf(node).slice(holder.length).replace(/^\?\.(\[)?/, (_, bracket?: string) => bracket ?? '.')
    text.replace(value.start, value.end, `(_$el) => { const _$ref = ${text.textOf(node)}; typeof _$ref === 'function' ? _$ref(_$el) : ${holder} && ((${holder})${member} = _$el) }`)
  } else text.around(value, '(_$el) => { const _$ref = (', `); ${call} }`)
}

/**
 * What a component gets for something live: a getter, or a function to `place` on the page. That is how Pyreon's compiler writes
 * the only expression between the tags, so a component of Pyreon may read its children once.
 */
type Part = 'live' | 'place'

/** A prop of a component. */
function prop(value: Node, rule: Rule, text: Wraps, as: Part = 'live'): void {
  if (rule.isLive(value)) live(value, rule, text, as)
  else if (rule.isMadeWithReads(value)) text.around(value, `${text.helper('live')}(() => (`, '))')
}

/** What is read at `value` as a function, for a component `as` what it gets. */
function live(value: Node, rule: Rule, text: Wraps, as?: Part): void {
  const getter = as ? `${text.helper(as)}(` : ''
  const end = as ? ')' : ''
  const tests = testsIn(value, rule)
  if (tests.length === 0) {
    text.around(value, `${getter}() => (`, `)${end}`)

    return
  }
  text.around(value, `${getter}${text.helper('cond')}((${TEST}) => (`, `))${end}`)
  for (const [at, test] of tests.entries()) {
    const not = bareValue(test).type === 'BinaryExpression' ? '' : '!!'
    text.around(test, `${TEST}(${at}, () => ${not}(`, '))')
  }
}

/**
 * The tests of `a() ? <A /> : <B />` and `a() && <A />`. What follows a test is only made again when the answer is another one, so
 * a page stays while `items().length > 0` stays true.
 */
function testsIn(value: Node, rule: Rule): Node[] {
  const node = bareValue(value)
  if (node.type === 'ConditionalExpression') {
    const { test, consequent, alternate } = node
    const isMadeAnew = rule.isLive(consequent, true) || rule.isLive(alternate, true)

    return isMadeAnew && rule.isLive(test) ? [test, ...testsIn(consequent, rule), ...testsIn(alternate, rule)] : []
  }
  let first: Node = bareValue(value)
  while (first.type === 'LogicalExpression' && first.operator !== '&&') first = bareValue(first.left)

  return first.type === 'LogicalExpression' && rule.isLive(first.right, true) && rule.isLive(first.left) ? [first.left] : []
}

function isShown(child: JSXChild): boolean {
  if (child.type === 'JSXText') return !/^[\r\n]\s*$/.test(child.value) && child.value !== ''

  return child.type !== 'JSXExpressionContainer' || child.expression.type !== 'JSXEmptyExpression'
}

/** `part`: what a component gets for an expression that is alone between its tags. */
function children(jsx: Jsx, part: Part | undefined, rule: Rule, text: Wraps): void {
  const shown = jsx.children.filter(isShown)
  const [only] = shown
  if (part && only && shown.length === 1) {
    if (only.type === 'JSXExpressionContainer') prop(only.expression, rule, text, part)
    else if (rule.isMadeWithReads(only)) text.around(only, `{${text.helper('live')}(() => (`, '))}')

    return
  }
  if (part && jsx.type === 'JSXElement' && jsx.closingElement && rule.hasMadeWithReads(jsx.children)) {
    // All of it: the component gets one list.
    text.around({ start: jsx.openingElement.end, end: jsx.closingElement.start }, `{${text.helper('kids')}(() => <>`, '</>)}')
  }
  for (const child of shown) {
    if (child.type === 'JSXExpressionContainer' && rule.isLive(child.expression)) live(child.expression, rule, text)
  }
}
