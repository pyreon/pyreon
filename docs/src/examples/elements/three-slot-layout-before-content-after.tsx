import { Element } from '@pyreon/elements'
import { signal } from '@pyreon/reactivity'

/**
 * `beforeContent` and `afterContent` keep their size; the label between them takes the rest.
 * Turn on the long label: it wraps, and the icon and the badge stay in place.
 */
export default function ThreeSlotLayoutBeforeContentAfter() {
  const count = signal(3)
  const long = signal(false)

  return (
    <div class="col">
      <label class="row">
        <input type="checkbox" checked={long()} onChange={() => long.update((value) => !value)} />
        Long label
      </label>
      <Element
        tag="button"
        block
        gap={12}
        style={{ maxWidth: '280px', textAlign: 'left' }}
        beforeContent={
          <svg
            width="20"
            height="20"
            viewBox="0 0 20 20"
            fill="none"
            stroke="currentColor"
            aria-hidden="true"
          >
            <path d="M2 5h16v11H2z M2 5l8 6 8-6" />
          </svg>
        }
        afterContent={<span class="badge">{count()}</span>}
        onClick={() => count.update((n) => n + 1)}
      >
        {long() ? 'Messages from everyone in your team' : 'Messages'}
      </Element>
      <div class="muted">Press the button to add a message.</div>
    </div>
  )
}
