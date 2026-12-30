/**
 * The props that a component reads once, on purpose: `const { calendar } = once(props)`. That is the calendar itself, and
 * what one element of a keyed list is made for. The compiler repeats `const calendar = props.calendar` at every place in the
 * JSX, with an effect for each: a week of half hours has 336 cells.
 */
export const once = <P extends object>(props: P): P => props
