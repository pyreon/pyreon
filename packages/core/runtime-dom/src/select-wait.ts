import { WRITTEN_CHECKED } from '@pyreon/core/internal'
import { _setSelectWaitHook, DEFAULT_VALUE_INIT } from './props'
import { _isHydrationActive } from './hydration-seam'
import { setValueWait, WAIT } from './value-wait'

/**
 * The option of the first value gets `selected`, as in the markup of a server
 * and as `checked` does it for a box: `form.reset()` brings it back. Later
 * values only change what is selected. An option with a `selected` of its own
 * keeps that.
 */
function markDefault(sel: HTMLSelectElement): void {
  // None: an empty value is also what a select without a choice has.
  const option = sel.options[sel.selectedIndex]
  if (option && !(WRITTEN_CHECKED in option)) option.toggleAttribute('selected', true)
}

/**
 * `<select value>` whose matching option does not exist yet (#4820).
 * Assigning `select.value` selects an option only if it EXISTS at that moment,
 * so a `<For>` over a list that loads after mount left the first option
 * selected while the signal held a valid value. Such a select watches its own
 * children until the option arrives, applies the value once and stops. After
 * that, or once the user picks an option before (`value-wait.ts`), the selection
 * is the user's: a pick, an `onChange` that declines the change, a removed
 * option and an unmatched value (the browser default) behave as without a
 * framework; set the signal to select something else. A `multiple` select, a
 * nullish value and a value that matched at once cost a property read. The
 * observer lives only while the value is unmatched.
 */
function waitForOption(sel: HTMLSelectElement, value: unknown): void {
  const seen = sel as unknown as Record<symbol, unknown>
  const waits = seen[WAIT]
  setValueWait(sel)
  if (value == null) return
  value = String(value)
  // The first value once more, while it still waits for its option, is still the first.
  const isFirst = !(DEFAULT_VALUE_INIT in sel) || (waits !== undefined && seen[DEFAULT_VALUE_INIT] === value)
  seen[DEFAULT_VALUE_INIT] = isFirst ? value : true
  if (sel.value === value) {
    // The server marked the options of an adopted select.
    if (isFirst && !(_isHydrationActive() && sel.querySelector('[selected]'))) markDefault(sel)
    return
  }
  if (sel.multiple) return
  const observer = new MutationObserver(() => {
    const prev = sel.selectedIndex
    sel.value = value as string
    // Still no such option: keep what the browser selected.
    if (sel.value !== value) sel.selectedIndex = prev
    else {
      setValueWait(sel)
      if (isFirst) markDefault(sel)
    }
  })
  observer.observe(sel, { childList: true, subtree: true })
  setValueWait(sel, observer)
}

/**
 * Turn on late-option handling for `<select value>` (#4820). The compiler
 * emits a call in every client module that renders `<select value>` or makes a
 * select from its name, like `styled('select')`, so apps without one never ship
 * it. Idempotent. Call it yourself only in an app that is not compiled.
 */
export function trackSelectOptions(): void {
  _setSelectWaitHook(waitForOption)
}
