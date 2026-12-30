import { mergeProps } from '@pyreon/core'

/**
 * The props that a component reads once, on purpose: `const { calendar } = once(props)`. That is the calendar itself, and
 * what one element of a keyed list is made for. The compiler repeats `const calendar = props.calendar` at every place in the
 * JSX, with an effect for each: a week of half hours has 336 cells.
 */
export const once = <P extends object>(props: P): P => props

/**
 * The props of a view: all of them follow, except its calendar. That is the first one, here and in every part inside, also in
 * a row that is made later: a page with the days of one calendar and the events of another would be worse than an old one.
 */
export function useOneCalendar<P extends { calendar: unknown }>(props: P): P {
  const view: object = mergeProps(props, { calendar: props.calendar })

  return view as P
}
