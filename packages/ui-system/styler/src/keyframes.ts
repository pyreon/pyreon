/**
 * keyframes() tagged template function. Creates a CSS @keyframes rule,
 * injects it into the stylesheet, and returns the generated animation name.
 *
 * Usage:
 *   const fadeIn = keyframes`
 *     from { opacity: 0; }
 *     to { opacity: 1; }
 *   `
 *   // fadeIn === "pyr-kf-abc123" (deterministic, hash-based)
 */
import { hash } from './hash'
import { type Interpolation, normalizeCSS, resolve } from './resolve'
import { KEYFRAMES, sheet } from './sheet'

/** What `keyframes` returns. Write it into the `animation` of a component. */
export class KeyframesResult {
  readonly name: string
  // Only for TypeScript: every function has a `name` too, and is no animation.
  declare protected readonly animation: true

  constructor(strings: TemplateStringsArray, values: Interpolation[]) {
    const body = normalizeCSS(resolve(strings, values, {}))
    const h = hash(body)
    this.name = KEYFRAMES + h

    sheet.insertKeyframes(this.name, body)
  }

  /** Returns the animation name when used in string context. */
  toString(): string {
    return this.name
  }
}

export const keyframes = (
  strings: TemplateStringsArray,
  ...values: Interpolation[]
): KeyframesResult => new KeyframesResult(strings, values)
