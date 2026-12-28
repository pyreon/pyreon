/**
 * Whether a prop can still change after mount: one that reads a signal arrives as a
 * getter. Most props are fixed, and need nothing that waits for a change.
 */
export const isLive = (props: object, name: string): boolean =>
  !!Object.getOwnPropertyDescriptor(props, name)?.get
