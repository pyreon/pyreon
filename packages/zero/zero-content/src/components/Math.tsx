// oxlint-disable-next-line typescript/triple-slash-reference -- docs/ compiles this file from source and finds the types only this way
/// <reference path="../optional-libraries.d.ts" />
import { isServer, signal } from '@pyreon/reactivity'
import { cx, onMount } from '@pyreon/core'
import type { VNodeChild } from '@pyreon/core'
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

export function Math(props: MathProps): VNodeChild {
  const source = typeof props.children === 'string' ? props.children : ''
  const html = signal<string | null>(null)

  onMount(() => {
    if (source.length === 0) return undefined
    if (isServer) return undefined
    // See <Mermaid>: the render is async and can still be in flight at unmount,
    // where writing keeps the whole closure alive for a signal nothing reads.
    let cancelled = false
    // Dynamic import — KaTeX ships in the user's bundle ONLY when this
    // component mounts on the client. SSR (or no-KaTeX builds)
    // gracefully fall back to a `<code>` element.
    void (async () => {
      const katex = await loadOptionalLibrary('Math', 'katex', () => import('katex'))
      if (!katex || cancelled) return
      try {
        const rendered = katex.renderToString(source, {
          displayMode: !props.inline,
          throwOnError: false,
          // KaTeX's own gate on the commands that can emit arbitrary markup or
          // URLs (`\htmlData`, `\href`). Pyreon's sanitized `innerHTML` prop
          // cannot stand in: KaTeX emits MathML, which the allowlist does not
          // cover at all, so routing this through it would strip the formula.
          // Explicit rather than relying on the library default.
          trust: false,
        })
        html.set(rendered)
      } catch (error) {
        if (process.env.NODE_ENV !== 'production') console.warn('[Pyreon] <Math> shows its source, because KaTeX failed:', error)
      }
    })()
    return () => {
      cancelled = true
    }
  })

  return (
    <span
      class={() =>
        cx(['pyreon-math', props.inline && 'pyreon-math--inline', props.class])}
    >
      {() => {
        const rendered = html()
        if (rendered !== null) {
          return (
            <span
              class="pyreon-math__rendered"
              dangerouslySetInnerHTML={{ __html: rendered }}
            />
          )
        }
        return <code class="pyreon-math__source">{source}</code>
      }}
    </span>
  )
}
