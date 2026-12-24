/**
 * What a reader of `renderToStream` gets per piece of HTML: UTF-8 bytes, which
 * every runtime takes as the body of a `Response`, or the string itself for
 * `@pyreon/server`, whose handler writes markup of its own around the chunks
 * and encodes the document once.
 *
 * Lives in its own module so `@pyreon/runtime-server/internal` can export it
 * without the renderer; the caller passes `renderToStream` in.
 */
import type { renderToStream, RenderToStreamOptions } from './index'

/** From the registry, like the state in `request-scope.ts`: a server can hold this module twice. */
const TEXT: unique symbol = Symbol.for('pyreon.stream.text') as never

interface ChunkOptions extends RenderToStreamOptions {
  [TEXT]?: true
}

/**
 * Hands a stream's reader a piece of HTML, and returns what waits for the next
 * one: the first half of a surrogate pair, because each chunk is encoded on its
 * own and text children may split a character. With `end` nothing comes behind
 * it, so a half goes out too.
 */
export type ChunkWriter = (html: string, end: boolean) => string

const endsInHalf = (html: string): boolean => (html.charCodeAt(html.length - 1) & 0xfc00) === 0xd800

export function chunkWriter(
  controller: ReadableStreamDefaultController<Uint8Array<ArrayBuffer>>,
  options: ChunkOptions,
): ChunkWriter {
  if (options[TEXT] === true) {
    // `_renderToTextStream` alone sets the mark, and types the stream by it.
    const text: ReadableStreamDefaultController<unknown> = controller

    return (html, end) => {
      const cut = !end && endsInHalf(html) ? html.length - 1 : html.length
      if (cut > 0) text.enqueue(html.slice(0, cut))

      return html.slice(cut)
    }
  }
  const encoder = new TextEncoder()

  return (html, end) => {
    const bytes = encoder.encode(html)
    const cut = bytes.length - 3
    // A half is encoded as U+FFFD, so only a text that ends in one is looked at:
    // reading a character joins all the pieces of `html`, for every chunk.
    const isReplaced = bytes[cut] === 0xef && bytes[cut + 1] === 0xbf && bytes[cut + 2] === 0xbd
    const waits = !end && isReplaced && endsInHalf(html)
    const out = waits ? bytes.slice(0, cut) : bytes
    if (out.length > 0) controller.enqueue(out)

    return waits ? html.slice(-1) : ''
  }
}

/** `renderToStream`, with strings for chunks. */
export function _renderToTextStream(
  render: typeof renderToStream,
  root: Parameters<typeof renderToStream>[0],
  options: RenderToStreamOptions,
): ReadableStream<string> {
  const marked: ChunkOptions = { ...options, [TEXT]: true }

  const stream: ReadableStream<unknown> = render(root, marked)

  return stream as ReadableStream<string>
}
