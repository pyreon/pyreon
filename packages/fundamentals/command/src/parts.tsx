/* oxlint-disable jsx-a11y/prefer-tag-over-role -- the rows are ARIA options inside the combobox's listbox */
import { createContext, h, mergeProps, nativeCompat, Show, splitProps, useContext } from '@pyreon/core'
import type { VNodeChild } from '@pyreon/core'
import type { MatchRange } from './match'
import type { Palette, ResultGroup, ResultItem } from './palette-types'

export const PaletteContext = createContext<Palette | null>(null)

/** The palette of the nearest `<CommandPalette>`, for custom parts. */
export function usePalette(): Palette {
  const palette = useContext(PaletteContext)
  if (palette === null) throw new Error('[Pyreon] usePalette(): call it inside a <CommandPalette>, or pass the palette to the part you render')

  return palette
}

// ---------------------------------------------------------------- small parts

export interface HighlightProps {
  text: string
  ranges: readonly MatchRange[]
  /** Class of the `<mark>` around a matched run. Default `pcmd-mark`. */
  markClass?: string
}

/** A text with its matched runs in `<mark>`: the ranges of a result row. */
export const Highlight = /* @__PURE__ */ nativeCompat(function Highlight(props: HighlightProps): VNodeChild {
  return () => {
    const { ranges, text } = props
    const out: VNodeChild[] = []
    let at = 0
    for (const [start, end] of ranges) {
      if (start > at) out.push(text.slice(at, start))
      out.push(<mark class={props.markClass ?? 'pcmd-mark'}>{text.slice(start, end)}</mark>)
      at = end
    }
    if (at < text.length) out.push(text.slice(at))

    return out
  }
})

/** The shortcut of a row, as keys. */
export const CommandShortcut = /* @__PURE__ */ nativeCompat(function CommandShortcut(props: { shortcut?: string; class?: string; children?: VNodeChild }): VNodeChild {
  return <kbd class={props.class ?? 'pcmd-kbd'}>{props.children ?? props.shortcut}</kbd>
})

export const CommandEmpty = /* @__PURE__ */ nativeCompat(function CommandEmpty(props: { class?: string; children?: VNodeChild }): VNodeChild {
  const palette = usePalette()

  const shown = (): boolean => palette.results().length === 0 && palette.status() !== 'loading' && palette.status() !== 'error' && (palette.query().trim() !== '' || palette.page().length > 0)

  return (
    <Show when={shown}>
      <div class={props.class ?? 'pcmd-empty'}>{props.children ?? (() => palette.messages.noResults)}</div>
    </Show>
  )
})

export const CommandLoading = /* @__PURE__ */ nativeCompat(function CommandLoading(props: { class?: string; children?: VNodeChild }): VNodeChild {
  const palette = usePalette()

  return (
    <Show when={() => palette.status() === 'loading'}>
      <div class={props.class ?? 'pcmd-loading'} aria-hidden="true">
        {props.children ?? (() => palette.messages.loading)}
      </div>
    </Show>
  )
})

export interface CommandErrorProps {
  class?: string
  /** Replace the message. Default `messages.failed(error)`. */
  children?: VNodeChild
  /**
   * Add a button that asks the failed async sources again (`palette.retry()`), labelled with `messages.retry`. Shown only
   * while the failure on show is a source's (`palette.canRetry()`), never next to a failed run's message. Reactive. Default
   * `false`; the default dialog turns it on.
   */
  retry?: boolean
  /** Class of the retry button. Default `pcmd-retry`. */
  retryClass?: string
}

/**
 * Why the rows are missing: the async source or the run failed. The message is hidden from assistive technology, because
 * the live region already says it. With `retry`, a button asks the failed sources again.
 */
/** Ids of error messages, for the `aria-describedby` of their retry buttons. A counter, not a registry: nothing to evict. */
let errorIds = 0

export const CommandError = /* @__PURE__ */ nativeCompat(function CommandError(props: CommandErrorProps): VNodeChild {
  const palette = usePalette()
  const messageId = `pcmd-error-${++errorIds}`
  const message: VNodeChild = props.children ?? (() => palette.messages.failed(palette.error()))

  // The button is about to leave (the error clears as the retry starts): focus goes back to the input, which owns the keyboard.
  const retry = (event: MouseEvent): void => {
    const button = event.currentTarget as HTMLElement
    button.ownerDocument.getElementById(palette.ids.input)?.focus({ preventScroll: true })
    palette.retry()
  }

  return (
    <Show when={() => palette.status() === 'error'}>
      <Show
        when={() => props.retry === true}
        fallback={
          <div class={props.class ?? 'pcmd-error'} aria-hidden="true">
            {message}
          </div>
        }
      >
        {/* Not aria-hidden as a whole: a focusable button must not sit inside a hidden subtree. The hidden message still
            describes the button (aria-describedby reads hidden content). */}
        <div class={props.class ?? 'pcmd-error'}>
          <span id={messageId} aria-hidden="true">
            {message}
          </span>
          <Show when={() => palette.canRetry()}>
            <button type="button" class={props.retryClass ?? 'pcmd-retry'} aria-describedby={messageId} onClick={retry}>
              {() => palette.messages.retry}
            </button>
          </Show>
        </div>
      </Show>
    </Show>
  )
})

// ---------------------------------------------------------------- rows

export interface CommandItemProps {
  /** Read once: a row is of one item. In a list of your own, a key of everything that you show makes a new row for a changed item. */
  item: ResultItem
  class?: string
  style?: string
  /** Replace the content of the row (the highlighted title, the subtitle, the shortcuts). */
  children?: VNodeChild
}

/** One row (`role="option"`), with the ARIA wiring and the pointer and click handling of the palette. */
export const CommandItem = /* @__PURE__ */ nativeCompat(function CommandItem(props: CommandItemProps): VNodeChild {
  const palette = usePalette()
  // `let` on purpose: the compiler repeats what a `const` takes from props where it is used. The title would follow another
  // item while the id, the state and the click stay with this one.
  // oxlint-disable-next-line prefer-const
  let item = props.item
  const icon = item.command.icon as VNodeChild

  // Not `class={() => …}` in the markup: a list has many rows, and most have nothing to follow.
  const row = mergeProps({ class: 'pcmd-item' }, splitProps(props, ['class', 'style'])[0], palette.itemProps(item))

  return h(
    'div',
    row,
    props.children ?? (
      <>
        {icon === undefined ? null : <span class="pcmd-icon">{icon}</span>}
        <span class="pcmd-text">
          <span class="pcmd-title">
            <Highlight text={item.title} ranges={item.ranges} />
          </span>
          {item.subtitle === undefined ? null : (
            <span class="pcmd-subtitle">
              <Highlight text={item.subtitle} ranges={item.subtitleRanges} />
            </span>
          )}
          {item.enabled || item.disabledReason === undefined ? null : <span class="pcmd-reason">{item.disabledReason}</span>}
        </span>
        {item.shortcuts.map((s) => (
          <CommandShortcut shortcut={s} />
        ))}
        {item.hasPage ? (
          <span class="pcmd-chevron" aria-hidden="true">
            ›
          </span>
        ) : null}
      </>
    ),
  )
})

export interface CommandGroupProps {
  /** Read once, like the `item` of a row. */
  group: ResultGroup
  class?: string
  headingClass?: string
  children?: VNodeChild
}

/** A group (`role="group"`) with its heading and its rows. */
export const CommandGroup = /* @__PURE__ */ nativeCompat(function CommandGroup(props: CommandGroupProps): VNodeChild {
  const palette = usePalette()
  // `let` on purpose, as in `CommandItem`.
  // oxlint-disable-next-line prefer-const
  let group = props.group
  const wiring = palette.groupProps(group)

  return (
    <div class={props.class ?? 'pcmd-group'} {...wiring.group}>
      {group.title === undefined ? null : (
        <div class={props.headingClass ?? 'pcmd-heading'} {...wiring.heading}>
          {group.title}
        </div>
      )}
      {props.children ?? group.items.map((item) => <CommandItem item={item} />)}
    </div>
  )
})

/** The key of a group or a row: everything that decides how it renders, so a changed one is drawn again. */
export const itemKey = (item: ResultItem): string => `${item.id}|${item.index}|${item.title}|${item.subtitle ?? ''}|${item.ranges.join(',')}|${item.subtitleRanges.join(',')}|${item.enabled}|${item.shortcuts.join('+')}`
export const groupKey = (group: ResultGroup): string => `${group.id ?? ''}|${group.title ?? ''}|${group.items.map(itemKey).join(';')}`
