// The cases of `stream-bytes.test.ts`: the test runs them in Node, and in a
// `bun` child process, where this file is the script.
import { h, Suspense, type ComponentFn } from '@pyreon/core'
import { renderToStream, renderToString } from '../../index'

const later = async (): Promise<unknown> => {
  await new Promise((resolve) => setTimeout(resolve, 5))

  return h('b', null, 'pozdě 🐟')
}

/** Text children that split 🐟 in two, with a flush due between the halves. */
const split = (): ReturnType<typeof h> => h('p', null, `${'x'.repeat(5000)}\uD83D`, '\uDC1F!')

/** A flush is due behind a text that ends in U+FFFD. */
const replaced = (): ReturnType<typeof h> => h('p', null, `${'x'.repeat(5000)}\uFFFD`, 'y')

export async function streamBytesCases(): Promise<Record<string, unknown>> {
  const chunks: Uint8Array[] = []
  const reader = renderToStream(split()).getReader()
  for (let r = await reader.read(); !r.done; r = await reader.read()) chunks.push(r.value)
  // Every chunk is whole characters: decoded one by one, none is damaged.
  const eachAlone = chunks.map((chunk) => new TextDecoder().decode(chunk)).join('')

  let piped = ''
  const text = renderToStream(h('p', null, 'žluťoučký 🐎')).pipeThrough(new TextDecoderStream()).getReader()
  for (let r = await text.read(); !r.done; r = await text.read()) piped += r.value

  const suspended = h(Suspense, { fallback: h('i', null, '…') }, h(later as unknown as ComponentFn, null))
  const suspense = await new Response(renderToStream(suspended)).text()

  const replacedChunks: string[] = []
  const each = renderToStream(replaced()).getReader()
  for (let r = await each.read(); !r.done; r = await each.read()) replacedChunks.push(new TextDecoder().decode(r.value))

  return {
    replaced: [replacedChunks.join('') === (await renderToString(replaced())), replacedChunks[0]?.endsWith('x\uFFFD')],
    response: await new Response(renderToStream(h('p', null, 'Hello 🐎'))).text(),
    bytes: chunks.every((chunk) => chunk instanceof Uint8Array),
    chunks: chunks.length,
    split: eachAlone === (await renderToString(split())) && eachAlone.endsWith('🐟!</p>'),
    halfAtTheEnd: await new Response(renderToStream(h('p', null, 'a\uD83D'))).text(),
    onlyHalf: await new Response(renderToStream('\uD83D' as never)).text(),
    piped,
    suspense: suspense.includes('<i>…</i>') && suspense.includes('<b>pozdě 🐟</b>'),
    empty: (await new Response(renderToStream(null)).arrayBuffer()).byteLength,
  }
}

if (process.argv[1]?.endsWith('stream-bytes.ts')) process.stdout.write(`${JSON.stringify(await streamBytesCases())}\n`)
