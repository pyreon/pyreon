/**
 * What the canonical primitives call their handlers with: `<Field onChangeText>` with a string, `<Toggle onChange>` with
 * a boolean. The types are those `@pyreon/primitives` declares; the compiler does not read that package. The payload of a
 * `<Gesture>` is in `gesture-events.ts`.
 */
import { unwrapOptionalType } from './infer-type'
import type { TypeIR } from './types'
import { WEBVIEW_DOWNLOAD_ERROR_PARAM_TYPE, WEBVIEW_DOWNLOAD_PARAM_TYPE, WEBVIEW_ERROR_TYPE } from './webview-options'

const STRING: TypeIR = { kind: 'string' }
const BOOLEAN: TypeIR = { kind: 'boolean' }

/** `<tag> event` in the spelling of an event attribute: without `on`, in lower case. */
const VALUES: ReadonlyMap<string, TypeIR> = new Map([
  ['Audio statuschange', STRING],
  ['Field change', STRING],
  ['Field changetext', STRING],
  ['Select change', STRING],
  ['Toggle change', BOOLEAN],
  ['Video statuschange', STRING],
  ['WebView download', WEBVIEW_DOWNLOAD_PARAM_TYPE],
  ['WebView downloaderror', WEBVIEW_DOWNLOAD_ERROR_PARAM_TYPE],
  ['WebView error', WEBVIEW_ERROR_TYPE],
  ['WebView message', STRING],
])

/**
 * The type of the value the primitive `tag` hands to the handler of `event`; undefined when it hands none.
 * `selected` is the type of its `value`: `<Tabs>` hands out what it selects from, which a union of texts makes an enum.
 */
export function primitiveHandlerValue(tag: string, event: string, selected: () => TypeIR): TypeIR | undefined {
  const handler = `${tag} ${event}`
  if (handler !== 'Tabs change') return VALUES.get(handler)
  const type = unwrapOptionalType(selected())

  return type.kind === 'typeRef' ? type : STRING
}
