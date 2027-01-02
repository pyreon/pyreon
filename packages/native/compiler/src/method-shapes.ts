/**
 * The ARGUMENT SHAPES of the JS Array/String methods PMTC maps.
 *
 * Both emitters lower a JS method call through a `switch (prop)` whose arms
 * are gated on an argument count (or a literal-argument shape). An arm that
 * does not match `break`s out into the GENERIC member emit, which re-emits the
 * call VERBATIM under its web name. For a method the native stdlib spells the
 * same way that is fine; for every other one it is a silent mis-emit —
 * `s.toUpperCase('tr')` became Swift `s.toUpperCase("tr")`, `xs.filter(fn,
 * ctx)` became `xs.filter(fn, ctx)`, `xs.indexOf(x, 2)` became Kotlin
 * `xs.indexOf(x, 2)` on a `List` — none of which exist, and none warned.
 *
 * `unmappedMethodWarning` (unlowered-props.ts) catches methods with NO arm.
 * This module catches the other half of the same class: methods that ARE
 * mapped, reached with an argument shape their arm does not cover. It is keyed
 * on the method's JS signature rather than on each arm, so a new arm cannot
 * forget to name its own uncovered shapes.
 *
 * Two outcomes, never a silent verbatim emit:
 *
 *   - arguments JS ITSELF ignores (a `thisArg` handed to an arrow callback,
 *     any argument to `toUpperCase()` / `trim()` / `reverse()`) are DROPPED —
 *     the lowering of the core arity is then exactly what JS computes — with a
 *     named warning, because the dropped argument is also not evaluated;
 *   - every other uncovered shape reaches the verbatim emit with a named
 *     warning saying what to write instead.
 *
 * The faithfully expressible extra arguments (`indexOf` / `includes`
 * `fromIndex`, `startsWith` `position`, `endsWith` `endPosition`, `split`
 * `limit`) are LOWERED in the emitters' own arms and never reach here.
 */
import { isCompoundExpr } from './expr-utils'
import { inferType, unwrapOptionalType } from './infer-type'
import type { InferenceCtx } from './infer-type'
import type { ExprIR, TypeIR } from './types'

/** What the `concat` arms ask of the emitter that calls them: a type for an expression, and the file's named types. */
export interface ConcatTypes {
  typeOf: (e: ExprIR) => TypeIR
  /** Whether a bare type name is one of the file's structs or enums (a name that is neither may alias anything). */
  isDeclared: (name: string) => boolean
  isEnum: (name: string) => boolean
}

export function concatTypes(ctx: InferenceCtx): ConcatTypes {
  const isEnum = (name: string): boolean => ctx.enums?.cases.has(name) === true

  return { typeOf: (e) => inferType(e, ctx), isEnum, isDeclared: (name) => isEnum(name) || ctx.structs.has(name) }
}

/** The element type of an array type (through `| undefined`), `unknown` when it is not one. */
export function arrayElementType(t: TypeIR): TypeIR {
  const inner = unwrapOptionalType(t)

  return inner.kind === 'array' ? inner.element : { kind: 'unknown' }
}

const isNil = (t: TypeIR): boolean => t.kind === 'null' || t.kind === 'undefined'

const hasNil = (t: TypeIR): boolean => isNil(t) || (t.kind === 'union' && t.branches.some(isNil))

/** Whether a value of type `t` can be an array at runtime, as far as the compiler can tell. */
function mayBeArray(t: TypeIR, types: ConcatTypes): boolean {
  if (t.kind === 'array' || t.kind === 'unknown') return true
  if (t.kind === 'typeRef') return !types.isDeclared(t.name)

  return t.kind === 'union' && t.branches.some((b) => mayBeArray(b, types))
}

/**
 * How `xs.concat(arg)` appends `arg`: JS appends an array element by element (`items`) and any other value as one
 * element (`item`). Undefined when the compiler cannot tell which, or when the array cannot hold the value's absent
 * case: the call is then named (`concatUnknownArgWarning`), never guessed.
 */
export function concatPart(arg: ExprIR, element: TypeIR, types: ConcatTypes): 'items' | 'item' | undefined {
  if (arg.kind === 'paren') return concatPart(arg.inner, element, types)
  // An array literal is an array whatever its elements are, the empty one included.
  if (arg.kind === 'array') return 'items'
  if (arg.kind === 'ternary') {
    const then = concatPart(arg.then, element, types)

    return then === concatPart(arg.otherwise, element, types) ? then : undefined
  }
  const t = types.typeOf(arg)
  if (t.kind === 'array') return 'items'

  return mayBeArray(t, types) || (hasNil(t) && !hasNil(element)) ? undefined : 'item'
}

/** `xs.concat(x)` where nothing says whether `x` is an array or one element. */
export function concatUnknownArgWarning(): string {
  return (
    '`.concat(…)` on an array with an argument that may or may not be an array is not lowered to iOS or Android — JS ' +
    'appends an array element by element and any other value as one element, and the type does not say which. It is ' +
    'emitted VERBATIM and does not compile. Say which it is: `[...xs, ...more]` for an array, `[...xs, item]` for one element.'
  )
}

/**
 * Whether `s.concat(arg)` on a string is refused for `arg`'s type: a type KNOWN to have no text that both targets write
 * as the web does (an object, a function, a date). A type the compiler cannot name is emitted as `+` emits it.
 */
export function concatRefusesText(t: TypeIR, types: ConcatTypes): boolean {
  if (t.kind === 'string' || t.kind === 'unknown' || t.kind === 'boolean') return false
  if (t.kind === 'number') return t.date === true
  if (t.kind === 'array') return concatRefusesText(t.element, types)
  if (t.kind === 'typeRef') return types.isDeclared(t.name) && !types.isEnum(t.name)
  if (t.kind === 'union') return t.branches.some((b) => !isNil(b) && concatRefusesText(b, types))

  return true
}

/** `s.concat(x)` on a string with an argument that has no text of its own. */
export function concatNoTextWarning(): string {
  return (
    '`.concat(…)` on a string with an object, a function or a date is not lowered to iOS or Android. It is emitted ' +
    'VERBATIM and does not compile. Write the text yourself: `s.concat(row.name)`, `s.concat(date.toISOString())`.'
  )
}

/**
 * `a.concat(b, c)` on a string is `a + b + c`: the `+` chain, so each operand takes the binary operator's text rule.
 * A compound argument keeps its own parentheses: `a + (c ? b : d) + e`.
 */
export function concatAsPlus(receiver: ExprIR, args: readonly ExprIR[]): ExprIR {
  return args.reduce<ExprIR>(
    (left, arg) => ({ kind: 'binary', op: '+', left, right: isCompoundExpr(arg) ? { kind: 'paren', inner: arg } : arg }),
    receiver,
  )
}

/** The text a string `concat` appends, when its receiver is not an expression of the source (an unwrapped `?.` receiver). */
export function concatAppendedText(args: readonly ExprIR[]): ExprIR {
  return concatAsPlus({ kind: 'literal', value: '' }, args)
}

/** Whether `method` hands its callback what it has so far and an element. */
export const isFold = (method: string): boolean => method === 'reduce' || method === 'reduceRight'

/** `xs.reduce((sum, x, i) => …)`: a fold of both platforms hands on no index. */
export function foldIndexWarning(method: string, callback: ExprIR | undefined): string | undefined {
  if (!isFold(method) || callback?.kind !== 'arrow' || callback.params.length < 3) return undefined
  const loop = method === 'reduce' ? 'for (let i = 0; i < xs.length; i++)' : 'for (let i = xs.length - 1; i >= 0; i--)'

  return (
    `\`.${method}(…)\` with a callback that takes the index (\`${callback.params[2]!}\`) has no form on iOS or Android, where a fold gets what it has so far ` +
    `and the element. Write a loop: \`${loop} { … }\`.`
  )
}

export type MethodReceiver = 'array' | 'string' | 'number'

function receiverNoun(r: MethodReceiver): string {
  return r === 'array' ? 'an array' : r === 'string' ? 'a string' : 'a number'
}

function own<T>(table: Readonly<Record<string, T>>, key: string): T | undefined {
  return Object.hasOwn(table, key) ? table[key] : undefined
}

/** The receiver kind an Array/String method dispatches on, or undefined. */
export function methodReceiverKind(t: TypeIR): MethodReceiver | undefined {
  const base = t.kind === 'union' ? t.branches.find((b) => b.kind !== 'null' && b.kind !== 'undefined') : t
  if (base?.kind === 'array' || base?.kind === 'string' || base?.kind === 'number') return base.kind
  return undefined
}

/** Whether the type of the receiver declares `method` itself (`interface Tools { with: (n: number) => string }`). */
export function isOwnMethod(receiver: TypeIR, method: string, structs: InferenceCtx['structs']): boolean {
  const type = unwrapOptionalType(receiver)

  return type.kind === 'typeRef' && structs.get(type.name)?.has(method) === true
}

/** The methods that are written another way only on a receiver that is known to have them: elsewhere the name may be the app's own. */
const NEEDS_A_KNOWN_RECEIVER: Readonly<Record<string, MethodReceiver>> = {
  substr: 'string',
  codePointAt: 'string',
  normalize: 'string',
  toLocaleLowerCase: 'string',
  toLocaleUpperCase: 'string',
  toPrecision: 'number',
  toSpliced: 'array',
  with: 'array',
  toReversed: 'array',
  toSorted: 'array',
  findLastIndex: 'array',
  reduceRight: 'array',
}

/** Why `x.method(…)` stays as it is written: it has a native form for one kind of `x`, and `x` is not known to be of that kind. */
export function unknownReceiverWarning(method: string, receiver: MethodReceiver | undefined): string | undefined {
  const needed = Object.hasOwn(NEEDS_A_KNOWN_RECEIVER, method) ? NEEDS_A_KNOWN_RECEIVER[method] : undefined
  if (needed === undefined || needed === receiver) return undefined
  const example = { array: 'number[]', string: 'string', number: 'number' }[needed]

  return (
    `\`.${method}(…)\` is a method of ${needed === 'array' ? 'an array' : `a ${needed}`}, and the compiler does not see that it is called on one, so it writes the ` +
    `call as it stands, which builds on iOS and Android only if the method is your own. State the type of what it is called on: \`const x: ${example} = …\`.`
  )
}

/** JS parameter names per mapped method, by receiver — used to NAME an uncovered argument. */
const JS_METHOD_PARAMS: Readonly<Record<MethodReceiver, Readonly<Record<string, readonly string[]>>>> = {
  array: {
    at: ['index'],
    concat: ['...items'],
    every: ['predicate', 'thisArg'],
    fill: ['value', 'start', 'end'],
    filter: ['predicate', 'thisArg'],
    find: ['predicate', 'thisArg'],
    findIndex: ['predicate', 'thisArg'],
    findLast: ['predicate', 'thisArg'],
    flat: ['depth'],
    flatMap: ['callback', 'thisArg'],
    forEach: ['callback', 'thisArg'],
    includes: ['searchElement', 'fromIndex'],
    indexOf: ['searchElement', 'fromIndex'],
    join: ['separator'],
    lastIndexOf: ['searchElement', 'fromIndex'],
    map: ['callback', 'thisArg'],
    reduce: ['callback', 'initialValue'],
    reduceRight: ['callback', 'initialValue'],
    reverse: [],
    slice: ['start', 'end'],
    some: ['predicate', 'thisArg'],
    toSpliced: ['start', 'deleteCount', '...items'],
    toString: [],
    with: ['index', 'value'],
  },
  string: {
    at: ['index'],
    charAt: ['index'],
    charCodeAt: ['index'],
    codePointAt: ['index'],
    concat: ['...strings'],
    endsWith: ['searchString', 'endPosition'],
    includes: ['searchString', 'position'],
    indexOf: ['searchString', 'position'],
    lastIndexOf: ['searchString', 'position'],
    normalize: ['form'],
    padEnd: ['targetLength', 'padString'],
    padStart: ['targetLength', 'padString'],
    repeat: ['count'],
    replace: ['pattern', 'replacement'],
    replaceAll: ['pattern', 'replacement'],
    slice: ['start', 'end'],
    split: ['separator', 'limit'],
    startsWith: ['searchString', 'position'],
    substr: ['start', 'length'],
    substring: ['start', 'end'],
    toLocaleLowerCase: ['locales'],
    toLocaleUpperCase: ['locales'],
    toLowerCase: [],
    toString: [],
    toUpperCase: [],
    trim: [],
    trimEnd: [],
    trimStart: [],
  },
  number: {
    toFixed: ['digits'],
    toLocaleString: ['locales', 'options'],
    toPrecision: ['precision'],
    toString: ['radix'],
  },
}

/**
 * The `thisArg` methods: dropping the `thisArg` is faithful, because it only
 * binds `this` for a `function` callback and PMTC lowers no `this` — every
 * callback it accepts is an arrow or a helper reference. `core` is the arity
 * the lowering is re-run with. (Arguments past a method's declared parameter
 * list are handled generically in `ignoredTrailingArgs`.)
 */
const IGNORED_TRAILING: Readonly<Record<MethodReceiver, Readonly<Record<string, number>>>> = {
  array: {
    every: 1,
    filter: 1,
    find: 1,
    findIndex: 1,
    findLast: 1,
    flatMap: 1,
    forEach: 1,
    map: 1,
    some: 1,
  },
  string: {},
  number: {},
}

/**
 * When `method` on `receiver` was called with arguments JS ignores, the arity
 * to lower it at instead, plus the warning naming what was dropped. Two
 * sources: the table above, and — for every mapped method — any argument past
 * its declared parameter list, which a JS function never reads
 * (`s.charCodeAt(0, 1)` is `s.charCodeAt(0)`).
 */
export function ignoredTrailingArgs(
  method: string,
  argc: number,
  receiver: MethodReceiver | undefined,
): { core: number; warning: string } | undefined {
  if (receiver === undefined) return undefined
  // `Object.hasOwn`, not a bare index: `toString` / `constructor` are
  // inherited members of every plain object.
  const params = own(JS_METHOD_PARAMS[receiver], method)
  if (params === undefined) return undefined
  const variadic = params.some((p) => p.startsWith('...'))
  const core = own(IGNORED_TRAILING[receiver], method) ?? (variadic ? undefined : params.length)
  if (core === undefined || argc <= core) return undefined
  const dropped = params[core]
  const extra = argc - core === 1 ? 'argument' : 'arguments'
  const why =
    dropped === 'thisArg'
      ? 'a `thisArg` only binds `this` inside a `function` callback, and native closures have no `this` — use the value directly inside the callback'
      : `JS \`.${method}(${params.slice(0, core).join(', ')})\` takes ${core === 0 ? 'no arguments' : core === 1 ? '1 argument' : `${core} arguments`} and ignores the rest` +
        `${method === 'toUpperCase' || method === 'toLowerCase' ? ` (the locale-aware form is \`.toLocale${method.slice(2)}()\`)` : ''} — delete ${argc - core === 1 ? 'it' : 'them'}`
  return {
    core,
    warning:
      `\`.${method}(…)\` on ${receiverNoun(receiver)}: the extra ${dropped === 'thisArg' ? '`thisArg` argument' : extra} ` +
      `${argc - core === 1 ? 'is' : 'are'} dropped on iOS and Android and NOT evaluated — ${why}.`,
  }
}

/**
 * `method/argc` (or `receiver.method/argc`) shapes whose VERBATIM re-emit is valid native with JS
 * semantics — measured against swiftc / kotlinc. Everything else that reaches
 * the verbatim emit for a mapped method warns.
 */
const VERBATIM_OK: Readonly<Record<'swift' | 'kotlin', ReadonlySet<string>>> = {
  // Swift's Sequence spells these the same way with the same closure shape.
  swift: new Set(['map/1', 'forEach/1', 'filter/1', 'flatMap/1']),
  kotlin: new Set([
    'map/1',
    'forEach/1',
    'filter/1',
    'flatMap/1',
    'find/1',
    'findLast/1',
    // Kotlin `reduce { acc, x -> }` is JS's seedless reduce.
    'reduce/1',
    'indexOf/1',
    'lastIndexOf/1',
    'substring/1',
    'substring/2',
    'split/1',
    'startsWith/1',
    'endsWith/1',
    'repeat/1',
    'trim/0',
    'trimStart/0',
    'trimEnd/0',
    // Kotlin `List.toString()` is `[1, 2]` where JS gives `1,2` — not arrays.
    'string.toString/0',
    'number.toString/0',
  ]),
}

/** Per-method remedy for an uncovered shape — what to write instead. */
const SHAPE_REMEDY: Readonly<Record<string, string>> = {
  at: 'index with `xs[i]` (or `.at(i)` on an array)',
  charAt: 'pass exactly one index',
  charCodeAt: 'pass exactly one index',
  concat: 'concatenate one value at a time (`a.concat(b).concat(c)`)',
  codePointAt: 'pass exactly one index',
  fill: 'a ranged `fill` lowers on a local array or an array field of one — copy the array into a local first (`const ys = [...xs]`) and fill that',
  flat: 'call `.flat()` (depth 1) once per level',
  join: 'pass at most one separator',
  lastIndexOf: 'search a `.slice(…)` of the receiver rather than passing a `fromIndex`',
  padEnd: 'pad with a single-character string literal (or omit it for a space)',
  padStart: 'pad with a single-character string literal (or omit it for a space)',
  reduce: 'pass the reducer and an initial value (`.reduce(fn, seed)`)',
  reduceRight: 'pass the reducer and an initial value (`.reduceRight(fn, seed)`)',
  repeat: 'pass exactly one count',
  replace: 'pass a string pattern and a string replacement',
  replaceAll: 'pass a string pattern and a string replacement',
  slice: 'use non-negative indices, or a literal negative (`slice(-2)`, `slice(0, -1)`)',
  substr: 'pass a start and at most a length',
  substring: 'use non-negative indices',
  toLocaleLowerCase: 'pass no argument (the device locale) or one locale tag string',
  toLocaleUpperCase: 'pass no argument (the device locale) or one locale tag string',
  toSpliced: 'pass the inserted items one by one, not as a spread',
  with: 'pass an index and a value',
  toString: 'build the string explicitly (`xs.join(",")` for an array; a radix only lowers on an integer)',
  toLocaleString: 'pass at most (locales, options) — `n.toLocaleString(locale, options)` lowers through the built-in Intl plugin',
  toFixed: 'pass one digit count',
  toPrecision: 'pass one digit count',
}

/**
 * The warning for a MAPPED method reaching the verbatim emit with an argument
 * shape its arm does not cover; undefined when the verbatim form is valid on
 * `target`, or when `method` is not a mapped Array/String method.
 */
export function uncoveredMethodShapeWarning(
  method: string,
  argc: number,
  receiver: MethodReceiver | undefined,
  target: 'swift' | 'kotlin',
): string | undefined {
  if (receiver === undefined) return undefined
  const params = own(JS_METHOD_PARAMS[receiver], method)
  if (params === undefined) return undefined
  const ok = VERBATIM_OK[target]
  if (ok.has(`${method}/${argc}`) || ok.has(`${receiver}.${method}/${argc}`)) return undefined
  const shown = params.join(', ')
  const remedy = own(SHAPE_REMEDY, method) ?? `pass the arguments PMTC lowers (\`.${method}(${shown})\`)`
  return (
    `\`.${method}(…)\` on ${receiverNoun(receiver)} with ${argc} argument${argc === 1 ? '' : 's'} ` +
    `has no ${target === 'swift' ? 'Swift' : 'Kotlin'} ` +
    `lowering for this argument shape — it is emitted VERBATIM under its web name, which does not compile ` +
    `(or does not mean what JS means). Instead, ${remedy}.`
  )
}
