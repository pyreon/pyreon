// oxlint-disable-next-line typescript/triple-slash-reference -- docs/ compiles this file from source and finds the types only this way
/// <reference path="../optional-libraries.d.ts" />
import { isServer } from '@pyreon/reactivity'
import { cx, nativeCompat } from '@pyreon/core'
import type { VNodeChild } from '@pyreon/core'
import { textOf, useDrawn } from '../_shared/drawn'
import { loadOptionalLibrary } from '../_shared/optional-library'

// ─── <Math> — KaTeX-rendered formula (PR-M audit M6) ──────────────────────
//
// Renders a LaTeX expression as math. KaTeX is an OPTIONAL peer
// dependency — when absent the component falls back to a `<code>`
// element so SSR / no-KaTeX builds still surface the source.
//
// Use via the `:::math` block directive in markdown:
//
//     :::math
//     E = mc^2
//     :::
//
// Or directly in MDX / .tsx:
//
//     <Math>E = mc^2</Math>
//
// `inline={true}` renders in display:inline mode (`renderToString`
// with `displayMode: false`).

export interface MathProps {
  /** The LaTeX source. */
  children?: string | VNodeChild
  /** Render inline (default `false` = display block). */
  inline?: boolean
  /** Optional class name on the outer wrapper. */
  class?: string
}

export const Math = /* @__PURE__ */ nativeCompat(function Math(props: MathProps): VNodeChild {
  const source = (): string => textOf(props.children)

  const html = useDrawn(async () => {
    const formula = source()
    const displayMode = !props.inline
    if (isServer || formula === '') return undefined

    // KaTeX is in the user's bundle ONLY when this component mounts on the client. Without it the page shows the source.
    const katex = await loadOptionalLibrary('Math', 'katex', () => import('katex'))

    try {
      // `trust: false` is KaTeX's own gate on the commands that can emit arbitrary markup or URLs (`\htmlData`, `\href`).
      // Pyreon's sanitized `innerHTML` prop cannot stand in: KaTeX emits MathML, which the allowlist does not cover at all,
      // so routing this through it would strip the formula. Explicit rather than relying on the library default.
      return katex?.renderToString(formula, { displayMode, throwOnError: false, trust: false })
    } catch (error) {
      if (process.env.NODE_ENV !== 'production') console.warn('[Pyreon] <Math> shows its source, because KaTeX failed:', error)

      return undefined
    }
  })

  return (
    <span class={cx(['pyreon-math', props.inline && 'pyreon-math--inline', props.class])}>
      {() => {
        const rendered = html()

        return rendered === undefined ? (
          <code class="pyreon-math__source">{() => source()}</code>
        ) : (
          <span class="pyreon-math__rendered" dangerouslySetInnerHTML={{ __html: rendered }} />
        )
      }}
    </span>
  )
})
