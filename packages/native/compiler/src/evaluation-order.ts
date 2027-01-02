/**
 * The values of a runtime call, evaluated as the source evaluates them: each once, in the order written.
 *
 * `flow.addNode({ data: load(), id: next() })` runs `load()` first on the web. A native call takes its arguments in the
 * order the runtime declares them, and both targets evaluate arguments in the order written, so a call built field by
 * field would run `next()` first. A plugin that builds a call from an options object marks each value instead:
 *
 * ```ts
 * const values = inSourceOrder('swift', [{ key: 'data', value: data }, { key: 'id', value: id }])
 *
 * return values.call(`PyreonFlowNode(id: ${values.of('id', idText)}, data: ${values.of('data', dataText)})`)
 * ```
 *
 * When the call evaluates them as the source does, or when none has an effect, the text is what the plugin wrote.
 * Otherwise they are bound first: `({ let __arg0 = load(); let __arg1 = next(); return PyreonFlowNode(…) }())` in Swift
 * (in parentheses, because no Swift statement may begin with a closure), `run { val __arg0 = …; … }` in Kotlin.
 */
import { mayHaveEffect } from './expr-utils'
import type { ExprIR } from './types'

/** One value of the call, under a name of the plugin's choice. */
export interface SourceValue {
  readonly key: string
  readonly value: ExprIR
}

export interface OrderedValues {
  /**
   * Marks where the call writes the value; `text` is its emitted form. `type` is the parameter's native type, for a
   * value that takes its type from there: Swift reads `ready() ? 1 : 2` as a `Double` in the call, and as an `Int` alone.
   */
  of(key: string, text: string, type?: string): string
  /**
   * The finished call. Everything marked with `of` goes through it. `type` is what the call makes, for Swift: it cannot
   * tell the type of a closure with several statements where nothing else says it, as in `getBezierPath(…).path`.
   */
  call(text: string, type?: string): string
}

/**
 * Stands before and after the key of a value in the text of a call. An app cannot write one there: its values are kept
 * apart from that text, and `swiftStr` / `kotlinStr` escape the character.
 */
const MARK = '\u0001'

/** The conversions the emitters write around a value. They read what they are given and nothing else. */
const CONVERSION =
  /^(?:PyreonURL\.\w+|PyreonJ(?:SON|son)\.stringify|.*\.(?:to(?:String|Double|Long)|trim|trimmingCharacters|(?:upper|lower)cased?)|String|Double|Int|mapOf|listOf|PyreonMultipartBody|pyreon(?:Add|Sub|Mul|NumberString))$/

/** `Item(id: name)`, `Item(id = name)`: a plain value being made. Its first argument has a label, which a function's has not. */
const CONSTRUCTOR = /^_*[A-Z]\w*$/

/** What a parenthesis that only groups comes after: nothing, a space, an operator, another bracket, or the quote of a text. */
const GROUPING = /(?:^|[\s([{,:=+\-*/%<&|"\\])!*$/

/**
 * Whether a value only reads. The source cannot say: there a signal (`count()`) looks like a call of the app's own
 * function. In the text a signal is a bare name (`count`, `count.value`), so a value without a call has no effect, and
 * neither has one whose calls all convert or make a plain value (`String(count)`, `Item(id: name)`). Every other
 * parenthesis is taken for a call, whatever stands before it: `pick?()`, `(pick)!()`, `makers[0]()`, a name in backticks.
 * A closure may do anything.
 */
function onlyReads(text: string): boolean {
  if (/(?<!\$)\{/.test(text)) return false

  return [...text.matchAll(/\(/g)].every(({ index }) => {
    const before = text.slice(0, index)
    if (GROUPING.test(before)) return true
    const callee = /[\p{L}\p{N}_.]*$/u.exec(before)![0]

    return CONVERSION.test(callee) || (CONSTRUCTOR.test(callee) && /^\(\w+(?::| =) /.test(text.slice(index)))
  })
}

/** `source` lists the values in the order the source evaluates them. */
export function inSourceOrder(target: 'swift' | 'kotlin', source: readonly SourceValue[]): OrderedValues {
  const texts = new Map<string, string>()
  const types = new Map<string, string>()

  return {
    of(key, text, type) {
      texts.set(key, text)
      if (type !== undefined) types.set(key, `: ${type}`)

      return `${MARK}${key}${MARK}`
    },
    call(text, type) {
      // What another value's effect could change: calls, and reads of a signal among them.
      const observed = source.filter((s) => texts.has(s.key) && mayHaveEffect(s.value)).map((s) => s.key)
      // Every second part is a key.
      const parts = text.split(MARK)
      const written = parts.filter((part, i) => i % 2 === 1 && observed.includes(part))
      const keep = observed.every((key) => onlyReads(texts.get(key)!)) || observed.join(MARK) === written.join(MARK)
      const local = new Map(keep ? [] : observed.map((key, i) => [key, `__arg${i}`]))
      const call = parts.map((part, i) => (i % 2 === 0 ? part : (local.get(part) ?? texts.get(part)!))).join('')
      if (keep) return call
      const word = target === 'swift' ? 'let' : 'val'
      const binds = observed.map((key) => `${word} ${local.get(key)!}${types.get(key) ?? ''} = ${texts.get(key)!}`).join('; ')
      if (target === 'kotlin') return `run { ${binds}; ${call} }`
      // A closure that waits or throws inside says so where it is called.
      const marks = `${/\btry\b/.test(binds) ? 'try ' : ''}${/\bawait\b/.test(binds) ? 'await ' : ''}`

      const head = type === undefined ? '' : `() -> ${type} in `

      return `${marks}({ ${head}${binds}; return ${call} }())`
    },
  }
}
