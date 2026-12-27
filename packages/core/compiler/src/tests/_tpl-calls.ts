import { expect } from 'vitest'

/** The flags that only `_tplNs` takes: an SVG or MathML root, something mounted into such content, a placed root. */
const NS_FLAGS = 2 | 4 | 16 | 64

/**
 * The flag arguments of every `_tpl(…)` and `_tplNs(…)` call in `out`, in order
 * (null: no flag). Checks for each that it is the right one of the two: `_tplNs`
 * exactly when it has a flag of its own.
 */
export function tplFlags(out: string): (string | null)[] {
  return Array.from(out.matchAll(/\b_tpl(Ns)?\(/g), (call) => {
    // Walk to the call's closing paren, skipping string literals.
    let depth = 0
    let end = -1
    for (let i = call.index + call[0].length - 1; i < out.length && end < 0; i++) {
      const c = out[i]
      if (c === '"') {
        for (i++; out[i] !== '"'; i++) if (out[i] === '\\') i++
      } else if (c === '(') depth++
      else if (c === ')' && --depth === 0) end = i
    }
    const flag = /, (\d+)(?:, [^,]+)?$/.exec(out.slice(call.index, end))?.[1] ?? null
    expect(call[1] === 'Ns', out).toBe((Number(flag) & NS_FLAGS) !== 0)

    return flag
  })
}
