// oxlint-disable-next-line typescript/triple-slash-reference -- docs/ compiles this file from source and finds the types only this way
/// <reference path="../optional-libraries.d.ts" />
import { isServer } from '@pyreon/reactivity'
import { createUniqueId, cx, nativeCompat } from '@pyreon/core'
import type { VNodeChild } from '@pyreon/core'
import { textOf, useDrawn } from '../_shared/drawn'
import { loadOptionalLibrary } from '../_shared/optional-library'

// ─── <Mermaid> — mermaid-rendered diagram (PR-M audit M7) ─────────────────
//
// Renders a mermaid diagram source string as an SVG. mermaid is an
// OPTIONAL peer dependency — when absent the component falls back
// to a `<pre>` block so SSR / no-mermaid builds still surface the
// diagram source.
//
// Use via the `:::mermaid` block directive in markdown:
//
//     :::mermaid
//     graph TD
//       A --> B
//     :::
//
// Or directly in MDX / .tsx:
//
//     <Mermaid>{`graph TD\n  A --> B`}</Mermaid>

export interface MermaidProps {
  /** The mermaid source. */
  children?: string | VNodeChild
  /** Optional class name on the outer wrapper. */
  class?: string
  /** Optional id for the rendered SVG — defaults to a stable hash. */
  id?: string
}

export const Mermaid = /* @__PURE__ */ nativeCompat(function Mermaid(props: MermaidProps): VNodeChild {
  const source = (): string => textOf(props.children)

  const svg = useDrawn(async (isLate) => {
    const diagram = source()
    const { id } = props
    if (isServer || diagram === '') return undefined

    const mermaid = await loadOptionalLibrary('Mermaid', 'mermaid', () => import('mermaid'))
    if (!mermaid || isLate()) return undefined

    const name = id ?? `pyreon-mermaid-${createUniqueId()}`
    try {
      // `securityLevel: 'strict'` is mermaid's OWN sanitizer: it escapes label text and refuses the `foreignObject` HTML
      // injection path. Pyreon's sanitized `innerHTML` prop is not an option here: it deliberately excludes `foreignObject`
      // and `<style>` as XSS-capable, and mermaid emits both for labels and theming, so routing this through it would strip
      // working diagrams. Set explicitly rather than relying on the library default, which is a version-dependent promise.
      mermaid.initialize({ startOnLoad: false, securityLevel: 'strict' })

      return (await mermaid.render(name, diagram)).svg
    } catch (error) {
      // Mermaid draws in an element at the end of the page and leaves it there, with a picture of the error, when a text is
      // wrong. That would be one more for each step of somebody who types.
      document.getElementById(`d${name}`)?.remove()
      if (process.env.NODE_ENV !== 'production') console.warn('[Pyreon] <Mermaid> shows its source, because Mermaid could not draw it:', error)

      return undefined
    }
  })

  return (
    <div class={cx(['pyreon-mermaid', props.class])}>
      {() => {
        const rendered = svg()

        return rendered === undefined ? (
          <pre class="pyreon-mermaid__source"><code>{() => source()}</code></pre>
        ) : (
          <div class="pyreon-mermaid__rendered" dangerouslySetInnerHTML={{ __html: rendered }} />
        )
      }}
    </div>
  )
})
