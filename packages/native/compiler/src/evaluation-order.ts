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
  /** The finished call. Everything marked with `of` goes through it. */
  call(text: string): string
}

/**
 * Stands before and after the key of a value in the text of a call. An app cannot write one there: its values are kept
 * apart from that text, and `swiftStr` / `kotlinStr` escape the character.
 */
const MARK = '\u0001'

/** A signal or a variable reads as a bare name (`count`, `row.title`, `count.value`): reading it has no effect. */
const isPlainRead = (text: string): boolean => /^[\w.]+$/.test(text)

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
    call(text) {
      // What another value's effect could change: calls, and reads of a signal among them.
      const observed = source.filter((s) => texts.has(s.key) && mayHaveEffect(s.value)).map((s) => s.key)
      // Every second part is a key.
      const parts = text.split(MARK)
      const written = parts.filter((part, i) => i % 2 === 1 && observed.includes(part))
      const keep = observed.every((key) => isPlainRead(texts.get(key)!)) || observed.join(MARK) === written.join(MARK)
      const local = new Map(keep ? [] : observed.map((key, i) => [key, `__arg${i}`]))
      const call = parts.map((part, i) => (i % 2 === 0 ? part : (local.get(part) ?? texts.get(part)!))).join('')
      if (keep) return call
      const word = target === 'swift' ? 'let' : 'val'
      const binds = observed.map((key) => `${word} ${local.get(key)!}${types.get(key) ?? ''} = ${texts.get(key)!}`).join('; ')
      if (target === 'kotlin') return `run { ${binds}; ${call} }`
      // A closure that waits or throws inside says so where it is called.
      const marks = `${/\btry\b/.test(binds) ? 'try ' : ''}${/\bawait\b/.test(binds) ? 'await ' : ''}`

      return `${marks}({ ${binds}; return ${call} }())`
    },
  }
}
