// @ts-nocheck — `key` on a DOM element is typed by the JSX runtime, the rows are plain objects
/**
 * Compiled by the REAL Pyreon transform (see `../compiled-fixtures-plugin.ts`) for
 * `keyed-root-template.browser.test.tsx`: a keyed `.map()` whose row root is
 * templated with its key on the item.
 */
import type { VNodeChild } from '@pyreon/core'
import type { Signal } from '@pyreon/reactivity'

export interface KeyedRow {
  id: number
  label: Signal<string>
  done: Signal<boolean>
}

export function KeyedTable(props: { rows: () => KeyedRow[] }) {
  return (
    <table>
      <tbody>
        {props.rows().map((row) => (
          <tr key={row.id}>
            <td class="id">{row.id}</td>
            <td class="label">
              <input value={row.label()} />
            </td>
            <td class="status">{row.done() ? <span>done</span> : <em>todo</em>}</td>
          </tr>
        ))}
      </tbody>
    </table>
  )
}

/**
 * A MEMOISED keyed mapping (each row mapped once, the cached item handed out on
 * every later run) behind an open/close accessor. Closing disposes the rows;
 * reopening mounts the SAME items through the keyed reconciler, which must
 * rebuild them rather than re-insert the disposed build.
 */
export function MemoKeyedList(props: { open: () => boolean; rows: () => KeyedRow[] }) {
  const cache = new Map<KeyedRow, VNodeChild>()
  const mapped = () =>
    props.rows().map((row) => {
      let item = cache.get(row)
      if (item === undefined) {
        item = <li key={row.id}>{row.label()}</li>
        cache.set(row, item)
      }
      return item
    })
  return () => (props.open() ? mapped() : null)
}
