import { For, type VNodeChild } from '@pyreon/core'
import { signal, type Signal } from '@pyreon/reactivity'
import { createYjsDoc, syncedList } from '@pyreon/sync/yjs'

/**
 * Add and remove items. `syncedList` is a signal over a shared Yjs document, so `<For>` renders it
 * like any other list. This document stays in the page: no transport is connected.
 */
export default function SyncedListCrdt(_props: {
  shared?: Signal<unknown>
}): VNodeChild {
  const doc = createYjsDoc()
  const items = syncedList<{ id: number; text: string }>(doc, 'docs-sync-items')
  const draft = signal('')
  let nextId = 0

  const add = () => {
    const text = draft().trim()
    if (text === '') return
    items.push({ id: nextId++, text })
    draft.set('')
  }

  return (
    <div class="example-col" data-testid="synced-list">
      <div style="display: flex; flex-wrap: wrap; gap: 8px;">
        <input
          data-testid="sl-input"
          aria-label="New item"
          value={() => draft()}
          placeholder="Add an item…"
          onInput={(e) => draft.set(e.currentTarget.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') add()
          }}
        />
        <button type="button" data-testid="sl-add" onClick={add}>
          Add
        </button>
        <button
          type="button"
          data-testid="sl-clear"
          onClick={() => items.delete(0, items().length)}
        >
          Clear
        </button>
      </div>
      <ul data-testid="sl-items" style="margin: 10px 0 0; padding-left: 18px;">
        <For each={() => items()} by={(it) => it.id}>
          {(it) => (
            <li class="sl-item">
              {it.text}{' '}
              <button
                type="button"
                class="sl-remove"
                aria-label={`Remove ${it.text}`}
                onClick={() => {
                  const idx = items().findIndex((x) => x.id === it.id)
                  if (idx >= 0) items.delete(idx, 1)
                }}
              >
                Remove
              </button>
            </li>
          )}
        </For>
      </ul>
      <p class="example-muted">
        A local CRDT list — add a transport (WebSocket / BroadcastChannel) or
        IndexedDB persistence and this exact code is collaborative + durable.
      </p>
    </div>
  )
}
