// The compiler's own name for an instance that the app shares (`shared-parts.ts`). No other file of the build has it, so
// every file of the build may read it.

const PREFIX = 'pyreonShared_'

/** Whether the compiler made `name`: the author's own can be the name of something else in another file. */
export const isMadeName = (name: string): boolean => name.startsWith(PREFIX)

/**
 * The name of the instance with the number `nth` of a file. Two folders of an app can hold the same text (an `i18n.tsx`
 * with its own `en.json` beside it), so the `place` of the file (`placeInBuild`) counts too.
 */
export function madeName(place: string, text: string, nth: number): string {
  return `${PREFIX}${hashOf(`${place}\0${text}`)}${nth === 0 ? '' : `_${nth + 1}`}`
}

function hashOf(text: string): string {
  let h = 0x811c9dc5
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193) >>> 0

  return h.toString(36)
}
