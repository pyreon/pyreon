// ============================================================================
// `@pyreon/attrs` native FRONTEND — the chainable default-prop HOC onto native.
//
//   const Row = attrs({ name: 'Row', component: Element })
//     .attrs({ direction: 'rows', gap: 'md' })
//   // <Row padding={4}> → <Element direction='rows' gap='md' padding={4}>
//
// attrs is the composition foundation `@pyreon/rocketstyle` builds on: a
// `.attrs({ … })` chain accumulates DEFAULT props over a base component. This
// frontend captures (base, merged-default-attrs) and the emit rewrites each
// `<X …use-site>` to `<Base …defaults …use-site>` (use-site wins), then the base
// lowers via the canonical / Element path. Mirrors the styled(Prim) frontend —
// styled injects a `style`; attrs injects default attrs.
//
// SCOPE (v1): a base that is a CANONICAL primitive, `@pyreon/elements` Element or a component that the file makes itself;
// LITERAL default-attr values (theme tokens resolve like everywhere else). The
// callback form `.attrs((props) => ({ … }))` (dynamic, reads props) + `.config`
// (base swap) / `.statics` / `.compose` are walked-through / dropped — v1.
// ============================================================================

import {
  BOUND,
  namedTag,
  isCanonicalPrimitive,
  isStyleBasePrimitive,
  resolveThemeToken,
  writtenTag,
  type ThemeTable,
  type ExprIR,
} from '@pyreon/native-compiler/plugin-api'
import type { AttrsComponentIR } from './types'

export type { AttrsComponentIR }

// oxc AST walked loosely, matching the sibling native frontends.
// oxlint-disable-next-line @typescript-eslint/no-explicit-any
type AnyNode = any

const TS_WRAPPERS = new Set([
  'TSAsExpression',
  'TSSatisfiesExpression',
  'TSTypeAssertion',
  'TSNonNullExpression',
  'TSInstantiationExpression',
  'ParenthesizedExpression',
])

function unwrap(node: AnyNode | undefined): AnyNode | undefined {
  let cur = node
  for (let i = 0; i < 20 && cur; i++) {
    if (!TS_WRAPPERS.has(cur.type)) return cur
    cur = cur.expression
  }
  return cur
}

/** Extract the `component:` field (a primitive identifier / string) from the
 *  head `attrs({ name, component })` config object. */
function readComponentField(cfg: AnyNode, name: string, warnings: string[]): ReturnType<typeof namedTag> | null {
  // `attrs(Text)` — a BARE component — is NOT a form `@pyreon/attrs` accepts.
  // The runtime signature is `attrs({ name, component })`, it validates its
  // params, and the bare call throws at mount:
  //
  //   Parameter `component` is missing in params!
  //
  // This function used to accept the bare form, on a comment claiming it was
  // "the form @pyreon/attrs actually exposes, per its own docs". It is not:
  // the README and the manifest both show the options object, consistently.
  // The belief came from a PROSE shorthand in the manifest's multiplatform
  // line — "attrs(Base) default-prop HOC lowers via attrs-native", meaning
  // "attrs over a base" — being read as a call signature.
  //
  // The cost of accepting it was the worst shape a multi-target compiler can
  // produce: both native targets emitted and compiled clean while the web app
  // died at mount with a blank page. One source, two targets green, one
  // broken — and no gate before the web e2e can see it.
  //
  // So: refuse, and say exactly what to write. Refusing (rather than lowering
  // with a warning) keeps the three targets CONSISTENT — a shape that cannot
  // run on web must not quietly work on the other two.
  if (cfg?.type === 'Identifier') {
    warnings.push(
      `attrs(${cfg.name as string}) on '${name}': @pyreon/attrs takes an OPTIONS OBJECT — ` +
        `write attrs({ name: '${name}', component: ${cfg.name as string} }). The bare form ` +
        `throws at mount on web ("Parameter \`component\` is missing in params!"), so it would ` +
        `compile on iOS and Android and render a blank page in the browser.`,
    )
    return null
  }
  if (!cfg || cfg.type !== 'ObjectExpression') return null
  for (const p of (cfg.properties as AnyNode[]) ?? []) {
    if (p.type !== 'Property' && p.type !== 'ObjectProperty') continue
    // A COMPUTED key (`{ [component]: X }`) names whatever `component` holds at runtime, not "component".
    if ((!p.computed && p.key?.name === 'component') || p.key?.value === 'component') {
      const named = namedTag(unwrap(p.value))
      if (named !== undefined) return named
    }
  }
  return null
}

/**
 * Parse `const X = attrs({ name, component: Base }).attrs({ … })…` from a
 * var-declarator `init`. Returns null if it isn't an attrs chain over a
 * canonical / Element base (a warning is pushed for a non-primitive base).
 */
export function parseAttrsDefn(
  name: string,
  init: AnyNode | undefined,
  warnings: string[],
  theme: ThemeTable,
  factory = 'attrs',
): AttrsComponentIR | null {
  // Walk the chain bottom-up, collecting `.attrs({ … })` objects (chain order).
  const attrObjs: AnyNode[] = []
  let cur: AnyNode | undefined = unwrap(init)
  let head: AnyNode | undefined
  while (cur && cur.type === 'CallExpression') {
    const callee = unwrap(cur.callee)
    if (callee?.type === 'Identifier' && callee.name === factory) {
      head = cur // `attrs({ name, component })` — the base config
      break
    }
    if (callee?.type !== 'MemberExpression') return null
    const method = callee.property?.name as string | undefined
    if (method === 'attrs') attrObjs.unshift(unwrap((cur.arguments as AnyNode[])?.[0]))
    // .config / .statics / .compose — walked through (v1 ignores them).
    cur = unwrap(callee.object)
  }
  if (!head) return null

  const component = readComponentField(unwrap((head.arguments as AnyNode[])?.[0]), name, warnings)
  if (!component) return null
  const base = component.tag
  const binding = component[BOUND]
  // A component that the file made in this way too stands on an element in the end.
  const isMade = binding?.kind === 'app' && binding.is === 'value' && binding.from === undefined
  if (!isMade && !isCanonicalPrimitive(base) && !isStyleBasePrimitive(base)) {
    const written = writtenTag(component)
    warnings.push(
      `attrs(${written}) on '${name}': only a CANONICAL @pyreon/primitives base ` +
        `(Stack/Text/Button/…), an @pyreon/elements Element or a component that this file makes lowers to native — '${written}' has no native ` +
        `primitive, so <${name}> was left unresolved.`,
    )
    return null
  }

  // Merge the default attrs across the chain (later `.attrs()` wins).
  const merged = new Map<string, ExprIR>()
  const dropped: string[] = []
  for (const obj of attrObjs) {
    if (!obj || obj.type !== 'ObjectExpression') {
      // A callback `.attrs((p) => …)` or non-literal — not lowered in v1.
      if (obj) dropped.push('(dynamic)')
      continue
    }
    for (const p of (obj.properties as AnyNode[]) ?? []) {
      if (p.type !== 'Property' && p.type !== 'ObjectProperty') continue
      // A computed key (`{ [k]: v }`) is only known at runtime — name it in the
      // dropped list rather than skip it silently.
      if (p.computed && typeof p.key?.value !== 'string') {
        dropped.push('[computed key]')
        continue
      }
      const key = p.key?.name ?? p.key?.value
      if (typeof key !== 'string') continue
      const v = unwrap(p.value)
      if (v?.type === 'Literal' && (typeof v.value === 'string' || typeof v.value === 'number')) {
        merged.set(key, { kind: 'literal', value: v.value })
      } else if (
        v?.type === 'UnaryExpression' &&
        v.operator === '-' &&
        v.argument?.type === 'Literal'
      ) {
        merged.set(key, { kind: 'literal', value: -Number(v.argument.value) })
      } else {
        const tok = resolveThemeToken(v, theme)
        if (tok !== null) merged.set(key, { kind: 'literal', value: tok })
        else dropped.push(key)
      }
    }
  }
  if (dropped.length > 0) {
    warnings.push(
      `attrs(...) '${name}': default attr value(s) [${dropped.join(', ')}] are dynamic / non-literal — ` +
        `only literal + theme-token default attrs lower to native (dropped).`,
    )
  }

  return {
    name,
    ...component,
    defaultAttrs: [...merged.entries()].map(([n, value]) => ({ name: n, value })),
  }
}
