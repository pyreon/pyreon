import { announce, LiveRegion, VisuallyHidden } from '@pyreon/a11y'
import { onUnmount } from '@pyreon/core'
import { signal } from '@pyreon/reactivity'

/**
 * Press the icon button. The status line is a `<LiveRegion>`: you see it, and a screen reader
 * reads it out. `announce()` adds a sentence that only a screen reader gets.
 * `<VisuallyHidden>` gives the icon its name.
 */
export default function SaveButtonLiveRegion() {
  const status = signal('')
  let timer: ReturnType<typeof setTimeout> | undefined
  onUnmount(() => clearTimeout(timer))

  const save = () => {
    clearTimeout(timer)
    status.set('Saving…')
    timer = setTimeout(() => {
      status.set('Saved')
      announce('Your changes were saved', { clearAfterMs: 3000 })
    }, 600)
  }

  return (
    <div class="row">
      <button onClick={save}>
        <svg
          width="20"
          height="20"
          viewBox="0 0 20 20"
          fill="none"
          stroke="currentColor"
          aria-hidden="true"
        >
          <path d="M3 3h11l3 3v11H3z M6 3v5h7V3 M6 17v-6h8v6" />
        </svg>
        <VisuallyHidden>Save changes</VisuallyHidden>
      </button>
      <LiveRegion visible class="muted">
        {() => status()}
      </LiveRegion>
    </div>
  )
}
