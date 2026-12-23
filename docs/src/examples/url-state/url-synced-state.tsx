import { batchUrlUpdates, useUrlState } from '@pyreon/url-state'

/**
 * Change the page or the order and look at the address bar: `?page=2&sort=date`.
 * Reload, and the values are still there. A value that equals its default is left out.
 */
export default function URLSyncedState() {
  const page = useUrlState('page', 1)
  const sort = useUrlState('sort', 'name')

  const reset = () =>
    batchUrlUpdates(() => {
      page.reset()
      sort.reset()
    })

  return (
    <div class="col">
      <div class="row">
        <button disabled={page() <= 1} onClick={() => page.set(page() - 1)}>
          Previous
        </button>
        <span>Page {page()}</span>
        <button onClick={() => page.set(page() + 1)}>Next</button>
        <label class="row">
          Sort by
          <select value={sort()} onChange={(e) => sort.set(e.currentTarget.value)}>
            <option value="name">Name</option>
            <option value="date">Date</option>
          </select>
        </label>
      </div>
      <div>
        <button onClick={reset}>Reset and clean the address bar</button>
      </div>
    </div>
  )
}
