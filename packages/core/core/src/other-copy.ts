import { ForSymbol } from './for'

/** `<For>` and `<Portal>` are symbols. In development each says which file it is from (`for.ts`, `portal.ts`). */
const partsOf = (type: unknown): RegExpExecArray | null =>
  typeof type === 'symbol' ? /^pyreon\.(For|Portal)(?: (.*))?$/.exec(type.description ?? '') : null

/**
 * What to say in development about an element type that a renderer does not
 * know: `undefined`, unless it is the `<For>` or `<Portal>` of a second copy of
 * this package.
 */
export function _fromOtherCopy(type: unknown): string | undefined {
  const parts = partsOf(type)
  if (!parts) return undefined
  const [, name, file = 'a version that does not say where it is'] = parts
  const here = partsOf(ForSymbol)?.[2]

  return (
    `[Pyreon] Two copies of @pyreon/core are loaded: one made this <${name}>, and the other one renders the page. ` +
    'They do not share elements, signals or contexts.\n' +
    `  Renders the page: ${here}\n` +
    `  Made the <${name}>: ${file}${file === here ? ' (the same file, loaded a second time: by Vite and by Node)' : ''}\n` +
    'A package that uses Pyreon was loaded outside of your app. If this is a server, write the package under `dependencies` ' +
    "in your app's package.json, or into `ssr.noExternal` of the Vite config. `npm ls @pyreon/core` shows whether two versions are installed."
  )
}
