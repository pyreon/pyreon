import type { Props, VNode } from '@pyreon/core'
import { WRITTEN_CHECKED } from '@pyreon/core/compat'
import { batch } from '@pyreon/reactivity'
import type { ReactHandler } from './synthetic-event'

type Box = HTMLInputElement & { [WRITTEN_CHECKED]?: boolean | undefined }
type Handler = ((event: Event) => unknown) | undefined

const CLICKED = 1
const STOPPED = 2
/** Boxes with a click whose `onChange` is still to come, or whose `onChange` has stopped the event. */
const clicks = new WeakMap<Box, number>()

/**
 * A controlled box shows what the app wrote, whatever was clicked. With a radio
 * goes its group: the click took the choice from another one.
 */
function restore(el: Box): void {
  const boxes =
    el.type === 'radio' && el.name !== ''
      ? (el.getRootNode() as ParentNode).querySelectorAll<Box>('input[type=radio]')
      : [el]
  for (const box of boxes) {
    const written = box[WRITTEN_CHECKED]
    // A box without `checked` is the user's.
    if (box.name === el.name && box.form === el.form && written !== undefined) box.checked = written
  }
}

/**
 * Give a controlled checkbox or radio React's `onChange`: it comes from the
 * click, behind every `onClick` up the tree and in front of the render they
 * cause.
 *
 * The browser fires `input` and `change` too late for that. A handler that sets
 * state renders between the two events, and the render writes the old `checked`
 * back, so the change was lost.
 *
 * A microtask queued before the first `onClick` runs is where React's place is:
 * the handlers of the click have run then, their renders have not. A click from
 * a script has no such place, since microtasks wait for the script. Its `input`
 * event is in time, because the renders wait as well.
 */
export function mapCheckedChange(props: Props, onChange: ReactHandler | undefined): void {
  const onClick = props.onClick as Handler
  const onInput = props.onInput as Handler

  const change = (el: Box, event: Event): void => {
    // A click on the radio that is chosen already changes nothing.
    if (clicks.get(el) !== CLICKED || el.checked === el[WRITTEN_CHECKED]) return
    const before = event.cancelBubble
    clicks.delete(el)
    batch(() => onChange?.(event, el))
    if (event.cancelBubble && !before) clicks.set(el, STOPPED)
  }

  props.onClick = (event: Event) => {
    const el = event.currentTarget as Box
    clicks.set(el, CLICKED)
    queueMicrotask(() => change(el, event))
    onClick?.(event)
  }
  props.onInput = (event: Event) => {
    const el = event.currentTarget as Box
    change(el, event)
    // With this event comes an `onChange` further up.
    if (clicks.get(el) === STOPPED) event.stopPropagation()
    clicks.delete(el)
    onInput?.(event)
  }
  props.onChange = takeBack
}

/**
 * The `onChange` of a controlled box: the browser's `change` event is the last
 * one of a click. Until then the box shows what was clicked, for an `onChange`
 * further up. The render that follows writes only what it changes, so a refused
 * click is taken back here.
 */
const takeBack = (event: Event): void => {
  const el = event.currentTarget as Box
  queueMicrotask(() => restore(el))
}

/** React's test for a box whose `checked` the app controls. */
export const isControlledBox = ({ type, props }: VNode): boolean =>
  type === 'input' && props.checked != null && /^(?:checkbox|radio)$/.test(props.type as string)
