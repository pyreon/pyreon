import { signal } from '@pyreon/reactivity'
import { For, nativeCompat } from '@pyreon/core'
import type { VNodeChild } from '@pyreon/core'

// ─── <CodeGroup> — tabbed code blocks ──────────────────────────────────────
//
// Emitted by the `pyreon-remark-codegroup` plugin as the wrapper around
// :::code-group containers. Each child is one code block; `labels`
// names the tab for the matching index.
//
// Children are rendered eagerly (zero hydration cost — the tabs are
// purely CSS class swaps once the page mounts). The active panel
// signal lives client-side; SSR ships tab 0 visible.

export interface CodeGroupProps {
  /** Tab labels — one per child code block. */
  labels: string[]
  /** Index of the initially-active tab. Defaults to `0`. */
  initial?: number
  /** Code blocks in order. */
  children?: VNodeChild
}

export const CodeGroup = /* @__PURE__ */ nativeCompat(function CodeGroup(props: CodeGroupProps): VNodeChild {
  const active = signal(props.initial ?? 0)

  return (
    <section class="code-group" aria-label="Code examples">
      <div class="code-group__tabs" role="tablist">
        {/* A tab keeps its button, and so the focus, when the labels change. */}
        <For each={() => props.labels.map((_, i) => i)} by={(i) => i}>
          {(i) => (
            <button
              type="button"
              role="tab"
              aria-selected={() => (active() === i ? 'true' : 'false')}
              tabIndex={() => (active() === i ? 0 : -1)}
              class={() =>
                active() === i
                  ? 'code-group__tab code-group__tab--active'
                  : 'code-group__tab'
              }
              onClick={() => active.set(i)}
            >
              {() => props.labels[i]}
            </button>
          )}
        </For>
      </div>
      {/* Reactive `data-active` indexes the active panel. CSS in the
          consumer's stylesheet uses `[data-active="N"] > :nth-child(N+1)`
          rules to gate panel visibility — keeps the component
          children-opaque (no per-child wrapping) while letting tab
          switches patch one attribute, never remount the panels. */}
      <div class="code-group__panels" data-active={() => active()}>
        {props.children}
      </div>
    </section>
  )
})
