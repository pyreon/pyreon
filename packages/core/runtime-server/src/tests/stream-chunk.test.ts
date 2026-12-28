// @vitest-environment node
//
// Each chunk of a stream is encoded on its own, so no chunk may end in half a
// character. `stream-bytes.test.ts` has the same for whole pages, in Node and Bun.
import { describe, expect, it } from 'vitest'
import { _renderToTextStream, chunkWriter } from '../stream-chunk'

type Chunk = string | Uint8Array<ArrayBuffer>
type Options = Parameters<typeof chunkWriter>[1]

/** The options that make a stream of strings, as `@pyreon/server` asks for one. */
const TEXT = ((): Options => {
  let options: Options = {}
  _renderToTextStream((_, given) => {
    options = given ?? {}

    return new ReadableStream()
  }, null, {})

  return options
})()

/** What a reader gets when each of `pieces` is due as soon as it is written. */
function written(options: Options, pieces: string[]): Chunk[] {
  const chunks: Chunk[] = []
  const controller = { enqueue: (chunk: Chunk) => void chunks.push(chunk) }
  const write = chunkWriter(controller as ReadableStreamDefaultController<Uint8Array<ArrayBuffer>>, options)
  let waiting = ''
  for (const [i, piece] of pieces.entries()) waiting = write(waiting + piece, i === pieces.length - 1)
  expect(waiting, 'nothing waits behind the end').toBe('')

  return chunks
}

const alone = (chunk: Chunk): string => (typeof chunk === 'string' ? chunk : new TextDecoder().decode(chunk))

const CASES: [string, string[], string[]][] = [
  ['a pair in one chunk', ['a🐟', 'b'], ['a🐟', 'b']],
  ['a pair split between two chunks', ['a\uD83D', '\uDC1Fb'], ['a', '🐟b']],
  ['a chunk that is only the first half', ['a', '\uD83D', '\uDC1F', 'b'], ['a', '🐟', 'b']],
  ['two pairs, both split', ['\uD83D', '\uDC1F\uD83D', '\uDC0E'], ['🐟', '🐎']],
  ['a first half that no second one follows', ['a\uD83D', 'b'], ['a', '\uFFFDb']],
  ['a lone half at the end', ['a', 'b\uD83D'], ['a', 'b\uFFFD']],
  ['nothing but a half', ['\uD83D'], ['\uFFFD']],
  ['a second half alone does not wait', ['a\uDC1F', 'b'], ['a\uFFFD', 'b']],
  ['a text that ends in U+FFFD', ['a\uFFFD', 'b\uFFFD'], ['a\uFFFD', 'b\uFFFD']],
  ['nothing but U+FFFD', ['\uFFFD', '\uFFFD'], ['\uFFFD', '\uFFFD']],
  ['U+FFFD in front of a split pair', ['\uFFFD\uD83D', '\uDC1F'], ['\uFFFD', '🐟']],
  ['a character whose bytes are nearly those of U+FFFD', ['a\uFFBD', 'b'], ['a\uFFBD', 'b']],
  ['an empty chunk', ['', 'a', '', ''], ['a']],
  ['nothing at all', [''], []],
]

describe('a chunk is whole characters', () => {
  it.each(CASES)('bytes: %s', (_, pieces, chunks) => {
    const got = written({}, pieces)
    expect(got.every((chunk) => chunk instanceof Uint8Array)).toBe(true)
    expect(got.map(alone)).toEqual(chunks)
  })

  it.each(CASES)('strings: %s', (_, pieces, chunks) => {
    const got = written(TEXT, pieces)
    expect(got.every((chunk) => typeof chunk === 'string')).toBe(true)
    // The reader encodes them one by one.
    expect(got.map((chunk) => alone(new TextEncoder().encode(chunk as string)))).toEqual(chunks)
  })

  it('a chunk owns its bytes, also behind a cut', () => {
    for (const chunk of written({}, ['a\uD83D', '\uDC1F'])) {
      expect((chunk as Uint8Array).buffer.byteLength).toBe(chunk.length)
    }
  })
})
