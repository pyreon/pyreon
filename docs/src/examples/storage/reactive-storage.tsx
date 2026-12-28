import { type Signal } from '@pyreon/reactivity'
import { useStorage } from '@pyreon/storage'

/**
 * Change both values and reload the page: they are still there, because `useStorage` keeps them in
 * `localStorage`. A second tab follows at once. Reset removes both keys.
 */
export default function ReactiveStorage(_props: { shared?: Signal<unknown> }) {
  const theme = useStorage('docs-rs-theme', 'light')
  const count = useStorage('docs-rs-count', 0)

  return (
    <div class="example-col" data-testid="reactive-storage">
      <div
        style={() =>
          `padding: 12px; border-radius: 8px; transition: background 0.3s, color 0.3s; background: ${
            theme() === 'dark' ? '#1a1a2e' : '#f8f9fa'
          }; color: ${theme() === 'dark' ? '#e2e8f0' : '#1a1a2e'};`
        }
      >
        <div>
          Theme:{' '}
          <strong data-testid="rs-theme" style="color: inherit">
            {() => theme()}
          </strong>
        </div>
        <div>
          Visits stored:{' '}
          <strong data-testid="rs-count" style="color: inherit">
            {() => count()}
          </strong>
        </div>
        <div style="margin-top: 10px; display: flex; gap: 8px; flex-wrap: wrap;">
          <button
            type="button"
            onClick={() => theme.set(theme() === 'light' ? 'dark' : 'light')}
          >
            Toggle theme
          </button>
          <button type="button" onClick={() => count.update((n) => n + 1)}>
            Increment
          </button>
          <button
            type="button"
            onClick={() => {
              theme.remove()
              count.remove()
            }}
          >
            Reset
          </button>
        </div>
      </div>
      <p class="example-muted">
        Backed by <code>localStorage</code> — reload the page and your choices
        persist; open a second tab and they sync live.
      </p>
    </div>
  )
}
