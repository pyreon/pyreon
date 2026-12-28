import { Show } from '@pyreon/core'
import { signal } from '@pyreon/reactivity'

/** What `vite-plugins/example-code.ts` makes of an example file. */
export type HighlightedCode = { html: string }

/**
 * The "Show code" button under a live example and the code it opens. The code
 * loads on the first click. The markup is the one of a normal code block, so
 * it looks the same and the page's own copy button works (`enhance.tsx`).
 */
export function ExampleCode(props: { name: string; load: () => Promise<HighlightedCode> }) {
  const open = signal(false)
  const code = signal<HighlightedCode | null>(null)
  const failed = signal(false)

  const toggle = () => {
    open.update((v) => !v)
    if (!open.peek() || code.peek()) return
    failed.set(false)
    props.load().then(
      (loaded) => code.set(loaded),
      () => failed.set(true),
    )
  }

  return (
    <div class="dx-example__source">
      <button type="button" class="dx-example__toggle" aria-expanded={open() ? 'true' : 'false'} onClick={toggle}>
        {open() ? 'Hide code' : 'Show code'}
      </button>
      <Show when={() => open() && failed()}>
        <p class="dx-example__failed" role="alert">
          The code could not be loaded. Check your connection and try again.
        </p>
      </Show>
      <Show when={() => open() && code()}>
        <div class="code-block" data-lang="tsx">
          <div class="code-block__header">
            <span class="code-block__filename">{props.name}</span>
          </div>
          <div class="code-block__body">
            <div class="code-block__pre dx-shiki" dangerouslySetInnerHTML={{ __html: code()?.html ?? '' }} />
            <button type="button" class="code-block__copy" aria-label="Copy code">
              Copy
            </button>
          </div>
        </div>
      </Show>
    </div>
  )
}
