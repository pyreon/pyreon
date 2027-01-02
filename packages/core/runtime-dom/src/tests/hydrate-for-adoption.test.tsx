/**
 * Regression lock — keyed `<For>` hydration ADOPTION.
 *
 * Pre-fix, a hydrating `<For>` did a correctness-first SWAP: mount fresh rows,
 * remove the SSR block ("True keyed ADOPTION via the <!--k:KEY--> markers is a
 * perf follow-up" — this is that follow-up). Now each SSR row whose key is in
 * the client's first items hydrates IN PLACE against its DOM range, and the
 * list is then brought up to date like any other: moved, new and removed rows.
 * Only a list without any row of the server is swapped. The load-bearing
 * assertion is NODE IDENTITY: a pre-hydration element must be the SAME object
 * post-hydration. A keyed `.map()` follows the same rule:
 * `hydrate-keyed-map.test.tsx`.
 */
import { For, h } from '@pyreon/core'
import { createSelector, signal } from '@pyreon/reactivity'
import { renderToString } from '@pyreon/runtime-server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { _bindText, _tpl, hydrateRoot } from '../index'

// ─── Local counter sink ──────────────────────────────────────────────────────
const g = globalThis as { __pyreon_count__?: ((name: string, n?: number) => void) | undefined }
let counts: Record<string, number>
let prevSink: typeof g.__pyreon_count__
beforeEach(() => {
  counts = {}
  prevSink = g.__pyreon_count__
  g.__pyreon_count__ = (name, n = 1) => {
    counts[name] = (counts[name] ?? 0) + n
  }
})
afterEach(() => {
  g.__pyreon_count__ = prevSink
})
const adopted = () => counts['runtime.mountFor.hydrateAdopt'] ?? 0
const replayed = () => counts['runtime.hydrate.rowReplay'] ?? 0

interface RowData {
  id: number
  label: ReturnType<typeof signal<string>>
}

const makeApp = (
  rows: () => RowData[],
  isSelected: (id: number) => boolean = () => false,
  onSelect: (id: number) => void = () => {},
) =>
  h(
    'div',
    null,
    h(For, {
      each: () => rows(),
      by: (r: RowData) => r.id,
      children: (r: RowData) =>
        h(
          'b',
          { class: () => (isSelected(r.id) ? 'sel' : ''), onClick: () => onSelect(r.id) },
          () => r.label(),
        ),
    }),
  )

const mk = (ids: number[]): RowData[] => ids.map((id) => ({ id, label: signal(`L${id}`) }))

/** SSR the app, inject into a container, return it. */
async function ssrInto(rows: RowData[]): Promise<HTMLElement> {
  const html = await renderToString(
    makeApp(
      () => rows,
      () => false,
    ),
  )
  const host = document.createElement('div')
  host.innerHTML = html
  document.body.appendChild(host)
  return host
}

afterEach(() => {
  document.body.innerHTML = ''
})

describe('For hydration — keyed adoption', () => {
  it('ADOPTS the SSR rows: pre-hydration nodes keep their identity', async () => {
    const ssrRows = mk([1, 2, 3])
    const host = await ssrInto(ssrRows)
    const before = Array.from(host.querySelectorAll('b'))
    expect(before).toHaveLength(3)

    const clientRows = signal(mk([1, 2, 3]))
    const dispose = hydrateRoot(host, makeApp(() => clientRows()))
    const after = Array.from(host.querySelectorAll('b'))
    expect(after).toHaveLength(3)
    for (let i = 0; i < 3; i++) expect(after[i]).toBe(before[i]) // same node objects
    expect(adopted()).toBe(1)
    // The dispatch-free row-plan replay handled every row (this row shape —
    // element root + reactive class/text + delegated onClick — is in the
    // supported set). Bisect-load-bearing: forcing buildRowPlan to return
    // null keeps ALL specs green (interpretive fallback is the old path) but
    // fails THIS assertion.
    expect(replayed()).toBe(3)
    // Single-element rows ship WITHOUT per-row markers — their keys ride on
    // the closing marker, which hydration reads once and normalizes. Each row
    // element is its own anchor, so removing a row removes exactly it.
    expect(host.innerHTML).not.toContain('k:')
    expect(host.innerHTML).toContain('<!--/pyreon-for-->')
    const shrunk = [...clientRows()]
    shrunk.splice(0, 1) // drop id 1
    clientRows.set(shrunk)
    expect(Array.from(host.querySelectorAll('b'))).toEqual(before.slice(1))
    dispose()
  })

  it('adopted rows are REACTIVE: label flip + selector class patch in place', async () => {
    const host = await ssrInto(mk([1, 2]))
    const clientRows = signal(mk([1, 2]))
    const selectedId = signal<number | null>(null)
    const isSelected = createSelector(selectedId)
    const dispose = hydrateRoot(
      host,
      makeApp(
        () => clientRows(),
        isSelected,
        (id) => selectedId.set(id),
      ),
    )
    const bs = host.querySelectorAll('b')
    clientRows()[0]!.label.set('CHANGED')
    expect(bs[0]!.textContent).toBe('CHANGED')
    selectedId.set(2)
    expect(bs[1]!.className).toBe('sel')
    expect(adopted()).toBe(1)
    dispose()
  })

  it('adopted entries feed the normal reconciler: append, remove, reorder after hydration', async () => {
    const host = await ssrInto(mk([1, 2, 3]))
    const clientRows = signal(mk([1, 2, 3]))
    const dispose = hydrateRoot(host, makeApp(() => clientRows()))
    const texts = () => Array.from(host.querySelectorAll('b')).map((b) => b.textContent)
    expect(adopted()).toBe(1)

    clientRows.set([...clientRows(), ...mk([4])]) // append (insertFast territory)
    expect(texts()).toEqual(['L1', 'L2', 'L3', 'L4'])
    const shrunk = [...clientRows()]
    shrunk.splice(1, 1) // remove id 2
    clientRows.set(shrunk)
    expect(texts()).toEqual(['L1', 'L3', 'L4'])
    clientRows.set([...clientRows()].reverse()) // reorder
    expect(texts()).toEqual(['L4', 'L3', 'L1'])
    dispose()
  })

  it.each([
    ['h()', (row: RowData) => h('b', null, () => row.label())],
    ['a template', (row: RowData) => _tpl('<b> </b>', (b) => _bindText(row.label, b.firstChild as Text))],
  ])('1,000 rows as the server sent them, from %s: `by` is asked once for each, and no update of the list follows', async (_, children) => {
    const ids = Array.from({ length: 1000 }, (_row, i) => i)
    const host = await ssrInto(mk(ids))
    const sent = [...host.querySelectorAll('b')]
    const rows = signal(mk(ids))
    let asked = 0
    const by = (row: RowData): number => {
      asked++

      return row.id
    }
    const end = hydrateRoot(host, h('div', null, h(For, { each: rows, by, children: children as never })))
    expect(asked).toBe(1000)
    expect(adopted()).toBe(1)

    // The next run is an ordinary update of the same rows.
    rows.set([...rows()].reverse())
    expect(asked).toBe(2000)
    expect([...host.querySelectorAll('b')].map((b) => sent.indexOf(b))).toEqual(ids.reverse())
    rows.set([])
    expect(host.querySelectorAll('b').length).toBe(0)
    end()
  })

  it.each([null, undefined])('one row has the key %s: that is told when the page hydrates, and the rows stay', async (none) => {
    const by = (row: RowData): number => (row.id === 2 ? none : row.id) as number
    const app = (rows: RowData[]) =>
      h('div', null, h(For, { each: () => rows, by, children: (row: RowData) => h('b', null, () => row.label()) }))
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const host = document.createElement('div')
    host.innerHTML = await renderToString(app(mk([1, 2, 3])))
    const sent = [...host.querySelectorAll('b')]
    warn.mockClear()
    const end = hydrateRoot(host, app(mk([1, 2, 3])))
    const told = warn.mock.calls.map(([text]) => text)
    warn.mockRestore()
    expect(told).toEqual([expect.stringContaining('`by` function returned null/undefined')])
    expect([...host.querySelectorAll('b')].map((b) => sent.indexOf(b))).toEqual([0, 1, 2])
    end()
  })

  // Each row as its key and its text.
  it.each([
    ['no row has a key', [[undefined, 'a'], [undefined, 'b'], [undefined, 'c']], [[undefined, 'a'], [undefined, 'b'], [undefined, 'c']], ['a'], [0]],
    ['the browser has a key twice', [[1, 'a'], [2, 'c']], [[1, 'a'], [1, 'b'], [2, 'c']], ['a', 'c'], [0, 1]],
  ])('%s: the first row with a key stays, as in any other update', async (_, server, browser, texts, kept) => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const rows = (all: unknown[][]): RowData[] => all.map(([id, text]) => ({ id: id as number, label: signal(text as string) }))
    const host = await ssrInto(rows(server))
    const sent = [...host.querySelectorAll('b')]
    const end = hydrateRoot(host, makeApp(() => rows(browser)))
    warn.mockRestore()
    const shown = [...host.querySelectorAll('b')]
    expect(shown.map((b) => b.textContent)).toEqual(texts)
    expect(shown.map((b) => sent.indexOf(b))).toEqual(kept)
    end()
  })

  it('one other row: that one is new, the rows beside it stay', async () => {
    const host = await ssrInto(mk([1, 2, 3]))
    const before = Array.from(host.querySelectorAll('b'))
    const clientRows = signal(mk([1, 99, 3])) // middle key differs
    const dispose = hydrateRoot(host, makeApp(() => clientRows()))
    expect(Array.from(host.querySelectorAll('b')).map((b) => b.textContent)).toEqual([
      'L1',
      'L99',
      'L3',
    ])
    expect(Array.from(host.querySelectorAll('b')).map((b) => before.indexOf(b))).toEqual([0, -1, 2])
    expect(adopted()).toBe(1)
    dispose()
  })

  it('one row less (SSR 3 rows, client 2): the others stay, no leftovers', async () => {
    const host = await ssrInto(mk([1, 2, 3]))
    const before = Array.from(host.querySelectorAll('b'))
    const clientRows = signal(mk([1, 2]))
    const dispose = hydrateRoot(host, makeApp(() => clientRows()))
    expect(Array.from(host.querySelectorAll('b')).map((b) => before.indexOf(b))).toEqual([0, 1])
    expect(adopted()).toBe(1)
    dispose()
  })

  it('another order: the same rows, in the order of the client', async () => {
    const host = await ssrInto(mk([1, 2, 3]))
    const before = Array.from(host.querySelectorAll('b'))
    const clientRows = signal(mk([3, 2, 1]))
    const dispose = hydrateRoot(host, makeApp(() => clientRows()))
    expect(Array.from(host.querySelectorAll('b')).map((b) => b.textContent)).toEqual([
      'L3',
      'L2',
      'L1',
    ])
    expect(Array.from(host.querySelectorAll('b')).map((b) => before.indexOf(b))).toEqual([2, 1, 0])
    expect(adopted()).toBe(1)
    dispose()
  })

  it('no row of the server is there: the list is swapped', async () => {
    const host = await ssrInto(mk([1, 2, 3]))
    const clientRows = signal(mk([8, 9]))
    const dispose = hydrateRoot(host, makeApp(() => clientRows()))
    expect(Array.from(host.querySelectorAll('b')).map((b) => b.textContent)).toEqual(['L8', 'L9'])
    expect(adopted()).toBe(0)
    dispose()
  })

  it('adopts STRING keys with characters the marker encoding escapes', async () => {
    interface SRow {
      id: string
      label: ReturnType<typeof signal<string>>
    }
    const mkS = (ids: string[]): SRow[] => ids.map((id) => ({ id, label: signal(`v-${id}`) }))
    const app = (rows: () => SRow[]) =>
      h(
        'div',
        null,
        h(For, {
          each: () => rows(),
          by: (r: SRow) => r.id,
          children: (r: SRow) => h('b', null, () => r.label()),
        }),
      )
    const ssrRows = mkS(['a-b', 'c d', 'x--><y'])
    const html = await renderToString(app(() => ssrRows))
    const host = document.createElement('div')
    host.innerHTML = html
    document.body.appendChild(host)
    const before = Array.from(host.querySelectorAll('b'))

    const clientRows = signal(mkS(['a-b', 'c d', 'x--><y']))
    const dispose = hydrateRoot(host, app(() => clientRows()))
    const after = Array.from(host.querySelectorAll('b'))
    expect(after).toHaveLength(3)
    for (let i = 0; i < 3; i++) expect(after[i]).toBe(before[i])
    expect(adopted()).toBe(1)
    dispose()
  })

  it('nested <For> — outer AND inner blocks adopt', async () => {
    interface Group {
      id: number
      items: ReturnType<typeof signal<RowData[]>>
    }
    const mkG = (): Group[] => [
      { id: 1, items: signal(mk([11, 12])) },
      { id: 2, items: signal(mk([21])) },
    ]
    const app = (groups: () => Group[]) =>
      h(
        'div',
        null,
        h(For, {
          each: () => groups(),
          by: (gr: Group) => gr.id,
          children: (gr: Group) =>
            h(
              'section',
              null,
              h(For, {
                each: () => gr.items(),
                by: (r: RowData) => r.id,
                children: (r: RowData) => h('b', null, () => r.label()),
              }),
            ),
        }),
      )
    const html = await renderToString(app(mkG))
    const host = document.createElement('div')
    host.innerHTML = html
    document.body.appendChild(host)
    const before = Array.from(host.querySelectorAll('b'))
    expect(before).toHaveLength(3)

    const clientGroups = signal(mkG())
    const dispose = hydrateRoot(host, app(() => clientGroups()))
    const after = Array.from(host.querySelectorAll('b'))
    expect(after).toHaveLength(3)
    for (let i = 0; i < 3; i++) expect(after[i]).toBe(before[i])
    expect(adopted()).toBe(3) // outer + 2 inner blocks
    dispose()
  })
})
