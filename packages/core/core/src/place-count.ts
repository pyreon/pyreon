/**
 * What entering a component does to the count of components at its place.
 *
 * The server writes into the start marker of an async range how many components
 * it entered at that place before the async one, and the browser counts the
 * same ones to find it (`Place` in runtime-server, `ownsAsyncRange` in
 * runtime-dom). A component of ours that one side has alone, since it only
 * provides something, must not change that count.
 *
 * The rule is a property of the component, as the protocol of `lazy()` is: a
 * bundle without such a component carries only the read of it.
 */
type Count = (entered: number) => number

/** Give `component` the rule `count`. For a component of ours that one side may have alone. */
export function _placeCount<T extends object>(component: T, count: Count): T {
  ;(component as { __place?: Count }).__place = count

  return component
}

/** The count behind a component of `type`, which `entered` components were entered before. */
export const _entered = (type: unknown, entered: number): number =>
  (type as { __place?: Count }).__place?.(entered) ?? entered + 1

/** The rule of a component that is as if it was not there. */
export const _notCounted: Count = (entered) => entered
