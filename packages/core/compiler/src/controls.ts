/**
 * Which handlers of the runtime a module needs for its form controls. A browser
 * drops the `value` of a `<select>` whose option is not there yet, and cuts the one
 * of an `<input>` whose limits come later. The runtime puts both right, but only
 * after a call of `trackSelectOptions()` or `trackInputLimits()`, so an app without
 * such a control does not carry the code. And what a visitor typed before the page was
 * hydrated is kept after a call of `trackVisitorChanges()`, for any field. The compiler
 * writes the call:
 *
 *  - for an element whose props are in the source: `<select value={v()}>`,
 *    `h('select', { value: 'b' })`, `<Element tag="select" value={v()}>`. The props
 *    decide, and a spread may hold a `value`;
 *  - for a component that is made from the name of a tag: `styled('select')`,
 *    `styled.select`, `kinetic('select')`, `.attrs({ tag: 'select' })`,
 *    `rocketstyle()({ name, component: 'select' })`. Its props come later, from any
 *    module, so the name decides.
 *
 * Most apps style an `<input>` and few have a range, so for that one the name alone
 * does not count: `type: 'range'` has to stand beside it, or `type="range"` where the
 * component is used, `<Volume type="range" max={max()} value={v()} />`.
 *
 * For `trackVisitorChanges()` an `<input>`, a `<textarea>` or a `<select>` is enough,
 * whatever its props are and however it is made: a field needs no `value` to be filled
 * in, and the app wants to hear of it. So is a component of `@pyreon/*` that is a field.
 *
 * Any other `'select'` is a word: `emit('select')`, `{ kind: 'select' }`.
 *
 * Mirrored by `controls.rs`, with the same result.
 */
import { isComponentElement, unwrapTypeLayers } from './ast'

type N = any
type Control = 'select' | 'input' | 'textarea'

/** A prop as it is written: its name, `null` for a spread, and its value, `null` without one. */
interface Written {
  name: string | null
  value: N | null
}

/** The functions that get a tag as their first argument. */
const TAKES_TAG: ReadonlySet<string> = new Set(['h', 'styled', 'kinetic'])

/** The props and options that hold a tag. */
const HOLDS_TAG: ReadonlySet<string> = new Set(['tag', 'as', 'component'])

const FIELDS: readonly Control[] = ['select', 'input', 'textarea']

/**
 * The components of our packages that are a field. A built package is one module, which
 * writes no call: everybody who uses a part of it would carry the code. So the module
 * that uses one does: `import { Field } from '@pyreon/primitives'`, `<tasks.Field />`.
 * `check-field-components` keeps the list complete, `visitor-changes-emit.test.ts` the
 * one of `controls.rs` the same.
 */
export const FIELD_COMPONENTS: ReadonlySet<string> = new Set(['Field', 'Playground', 'Select', 'Toggle'])

/** The attributes of an `<input>` by which the browser changes its value. */
const INPUT_LIMITS: ReadonlySet<string> = new Set(['type', 'min', 'max', 'step'])

const SPREAD: Written = { name: null, value: null }

/** The attributes of a JSX element. */
function attributesOf(opening: N): Written[] {
  return opening.attributes.map((a: N): Written => {
    if (a.type === 'JSXSpreadAttribute') return SPREAD
    const { name } = a.name

    // The name of `a:type` is a node.
    return { name: typeof name === 'string' ? name : '', value: a.value?.type === 'JSXExpressionContainer' ? a.value.expression : a.value }
  })
}

/** The properties of an object literal. A computed name can be any. */
function propertiesOf(object: N): Written[] {
  return object.properties.map((p: N): Written =>
    p.type === 'SpreadElement' || p.computed ? SPREAD : { name: String(p.key.name ?? p.key.value), value: p.value },
  )
}

/** The props in the second argument of `h()`. */
function propsOf(argument: N | undefined): Written[] {
  const props = unwrapTypeLayers(argument)
  if (!props || (props.type === 'Literal' && props.value === null)) return []

  return props.type === 'ObjectExpression' ? propertiesOf(props) : [SPREAD]
}

/** The text of a string literal, `''` for a number, `null` for anything that can change. */
function literalText(value: N | null): string | null {
  if (!value) return ''
  const expr = unwrapTypeLayers(value)
  if (typeof expr.value === 'string') return expr.value
  if (expr.type === 'TemplateLiteral' && expr.expressions.length === 0) return expr.quasis[0].value.cooked ?? ''
  const number = expr.type === 'UnaryExpression' ? unwrapTypeLayers(expr.argument) : expr

  return typeof number.value === 'number' ? '' : null
}

/** Whether `value` is, or can be, the name of `control`: `multi() ? 'select' : 'input'`, `props.as ?? 'select'`. */
function canName(value: N | null | undefined, control: Control): boolean {
  const expr = unwrapTypeLayers(value)
  if (!expr) return false
  if (expr.type === 'ConditionalExpression') return canName(expr.consequent, control) || canName(expr.alternate, control)
  if (expr.type === 'LogicalExpression') return canName(expr.left, control) || canName(expr.right, control)

  return literalText(expr) === control
}

/** `visible() ? 'text' : 'password'`: both take any text. */
function isPasswordToggle(value: N): boolean {
  const expr = unwrapTypeLayers(value)
  const takesAnyText = (side: N): boolean => /^(text|password)$/.test(unwrapTypeLayers(side).value)

  return expr.type === 'ConditionalExpression' && takesAnyText(expr.consequent) && takesAnyText(expr.alternate)
}

/**
 * Whether the browser may change the value of an `<input>` with these props when
 * another one is written: its `type` is an expression, or it is a range with a limit
 * that is an expression or stands behind the value. A spread may carry the value and
 * the limits. It does not count as a `type`: `{...form.register('email')}` is how
 * most fields are written, so every app with a form would pay for a range.
 */
function hasLimits(props: Written[]): boolean {
  let hasValue = false
  let isRangeType = false
  let isTypeOpen = false
  let isLimitOpen = false
  for (const { name, value } of props) {
    if (name === null) hasValue = isLimitOpen = true
    if (name === 'value' || name === 'defaultValue') hasValue = true
    if (name === null || !INPUT_LIMITS.has(name)) continue
    const text = literalText(value)
    if (text === null || hasValue) isLimitOpen = true
    if (name !== 'type') continue
    isRangeType = text?.toLowerCase() === 'range'
    isTypeOpen = text === null && !isPasswordToggle(value)
  }

  return hasValue && (isTypeOpen || (isRangeType && isLimitOpen))
}

/** Whether the `type` in these props is the text `range`, or `open` when it can change. */
function isRange(props: Written[], open: boolean): boolean {
  const type = props.findLast((p) => p.name === 'type')
  if (!type) return false
  const text = literalText(type.value)

  return text === null ? open && !isPasswordToggle(type.value) : text.toLowerCase() === 'range'
}

/** The local names of the functions in `TAKES_TAG`: `import { h as el } from '@pyreon/core'`. */
function namesOfTagFunctions(program: N): Map<string, string> {
  const names = new Map([...TAKES_TAG].map((name) => [name, name]))
  for (const statement of program.body) {
    if (statement.type !== 'ImportDeclaration') continue
    for (const s of statement.specifiers) {
      const imported = s.type === 'ImportSpecifier' ? s.imported.name : undefined
      if (TAKES_TAG.has(imported)) names.set(s.local.name, imported)
    }
  }

  return names
}

export interface Controls {
  /** Look at one node. Every node of the module has to come by. */
  see: (node: N) => void
  /** The functions of `@pyreon/runtime-dom` the module has to call. */
  hooks: () => string[]
}

export function findControls(program: N): Controls {
  const functions = namesOfTagFunctions(program)
  let needsOptions = false
  let needsLimits = false
  let hasField = false

  /** An element or a component with all its props. A component with `type="range"` is taken for an `<input>`. */
  const element = (isTag: (control: Control) => boolean, isComponent: boolean, props: Written[]): void => {
    hasField ||= FIELDS.some(isTag)
    needsOptions ||= isTag('select') && props.some((p) => p.name === null || p.name === 'value')
    needsLimits ||= (isTag('input') || (isComponent && isRange(props, false))) && hasLimits(props)
  }
  /** A component that is made from a tag and gets its props, or more of them, later. */
  const component = (isTag: (control: Control) => boolean, props: Written[]): void => {
    hasField ||= FIELDS.some(isTag)
    needsOptions ||= isTag('select')
    needsLimits ||= isTag('input') && isRange(props, true)
  }
  const holdsTag = (props: Written[]) => (control: Control) =>
    props.some((p) => p.name !== null && HOLDS_TAG.has(p.name) && canName(p.value, control))

  const see = (node: N): void => {
    switch (node.type) {
      case 'JSXOpeningElement': {
        const props = attributesOf(node)
        const tag = node.name.type === 'JSXIdentifier' ? node.name.name : ''
        element((control) => tag === control || holdsTag(props)(control), isComponentElement({ openingElement: node }), props)
        hasField ||= node.name.type === 'JSXMemberExpression' && FIELD_COMPONENTS.has(node.name.property.name)
        break
      }
      case 'ImportDeclaration':
      case 'ExportNamedDeclaration':
        if (node.source?.value.startsWith('@pyreon/')) {
          hasField ||= node.specifiers.some((s: N) => FIELD_COMPONENTS.has((s.imported ?? s.local).name))
        }
        break
      case 'ObjectExpression': {
        const props = propertiesOf(node)
        component(holdsTag(props), props)
        break
      }
      case 'CallExpression': {
        const name = node.callee.type === 'Identifier' ? functions.get(node.callee.name) : undefined
        const isTag = (control: Control): boolean => canName(node.arguments[0], control)
        if (name === 'h') element(isTag, literalText(node.arguments[0]) === null, propsOf(node.arguments[1]))
        else if (name) component(isTag, [])
        break
      }
      case 'MemberExpression':
        if (!node.computed && node.object.type === 'Identifier' && functions.get(node.object.name) === 'styled') {
          component((control) => node.property.name === control, [])
        }
    }
  }

  return {
    see,
    hooks: () => [
      ...(needsOptions ? ['trackSelectOptions'] : []),
      ...(needsLimits ? ['trackInputLimits'] : []),
      ...(hasField ? ['trackVisitorChanges'] : []),
    ],
  }
}

/** The lines that call `hook`, under a name of their own: an app may import the public one itself. */
export function hookCall(hook: string): string {
  return `import { ${hook} as _$${hook} } from "@pyreon/runtime-dom";\n_$${hook}();\n`
}

const NAMES_CONTROL = new RegExp(`['"\`.](?:${FIELDS.join('|')})\\b`)
const OUR_IMPORT = /\}\s*from\s*['"]@pyreon\//
const NAMES_COMPONENT = new RegExp(`\\b(?:${[...FIELD_COMPONENTS].join('|')})\\b`)

/**
 * Whether `controlSetup` can have lines for this source: it names a control (`'select'`,
 * `styled.textarea`), or one of the components of our packages that are a field. Most
 * scripts do neither, and are not parsed for it.
 */
export const mayHaveControls = (source: string): boolean =>
  NAMES_CONTROL.test(source) || (NAMES_COMPONENT.test(source) && OUR_IMPORT.test(source))

/**
 * The lines a script needs for its controls, `''` for most. The JSX transform writes
 * them into every module it compiles, and a script without JSX is none of them:
 * `export const Select = styled('select')` in a `styles.ts`.
 */
export function controlSetup(program: unknown): string {
  const controls = findControls(program)
  const visit = (node: N): void => {
    controls.see(node)
    for (const key in node) {
      const value = node[key]
      if (Array.isArray(value)) {
        for (const item of value) if (typeof item?.type === 'string') visit(item)
      } else if (typeof value?.type === 'string') visit(value)
    }
  }
  visit(program)

  return controls.hooks().map(hookCall).join('')
}
