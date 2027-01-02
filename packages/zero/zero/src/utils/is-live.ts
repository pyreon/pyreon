/**
 * Whether a prop can still change after mount: one that reads a signal arrives as a
 * getter. Most props are fixed, and need nothing that waits for a change.
 */
export const isLive = (props: object, name: string): boolean =>
  !!Object.getOwnPropertyDescriptor(props, name)?.get

/**
 * An object with one prop, `name`, made from the prop `from`. When `from` can still
 * change, the prop can too: it is a getter, for `mergeProps`.
 */
export const madeFrom = (props: object, from: string, name: string, make: () => unknown): Record<string, unknown> =>
  isLive(props, from)
    ? Object.defineProperty({}, name, { get: make, enumerable: true, configurable: true })
    : { [name]: make() }
