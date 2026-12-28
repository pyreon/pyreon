// `complete` answers 409 `{ missing }`: the chunked transport sends exactly those parts and asks once more. In a real queue,
// against the docs' reference handler (`reference-chunked.ts`) with a store that loses parts. And the list of parts that a saved
// upload starts from, for the two transports that ask for one.
import { effect } from '@pyreon/reactivity'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createUploader, type UploadFile } from '../index'
import { chunkedTransport } from '../transport-chunked'
import { s3Transport } from '../transport-s3'
import type { Transport } from '../types'
import { installFakeXhr } from './fake-xhr'
import { serve } from './fake-servers'
import { chunkedHandler } from './reference-chunked'

const handle = (req: Request): Promise<Response> => chunkedHandler(req, () => 'u1')

let xhr: ReturnType<typeof installFakeXhr>

beforeEach(() => {
  xhr = installFakeXhr()
})

afterEach(() => {
  xhr.restore()
  vi.unstubAllGlobals()
})

const SIZE = 450

interface Server {
  /** The parts to lose: answered 204 but not kept, by the number of times each part was sent before. */
  loses?: (part: number, before: number) => boolean
  /** Answer the n-th `complete` (from 0) with this 409 body instead. */
  conflict?: (n: number) => unknown
}

/** Upload a 450-byte file in five parts of 100 bytes; the last one has 50. */
function upload({ loses, conflict }: Server) {
  const parts: number[] = []
  let completes = 0
  const served = serve(async (req) => {
    const [, , , , kind, index] = new URL(req.url).pathname.split('/')

    if (kind === 'parts') {
      const part = Number(index)
      const before = parts.filter((p) => p === part).length

      parts.push(part)
      if (loses?.(part, before) === true) return new Response(null, { status: 204 })
    }
    if (kind === 'complete') {
      const body = conflict?.(completes++)

      if (body !== undefined) return Response.json(body, { status: 409 })
    }

    return handle(req)
  })
  const uploader = createUploader({ transport: chunkedTransport({ url: 'http://up.test/api/uploads', chunkSize: 100, parallel: 2 }), retry: { attempts: 3, backoff: () => 0 } })
  const [file] = uploader.add([new File([new Uint8Array(SIZE)], 'a.bin')])
  const loaded: number[] = []

  effect(() => void loaded.push(file!.progress().loaded))

  return { file: file!, uploader, parts, loaded, asked: () => served.log.filter((l) => l.endsWith('/complete')).length, started: () => served.log.filter((l) => l === 'POST /api/uploads').length }
}

const settles = (file: UploadFile, status: string) => vi.waitFor(() => expect(file.status()).toBe(status))
const rises = (values: number[]): boolean => values.every((v, i) => v <= SIZE && (i === 0 || v >= values[i - 1]!))

describe('chunkedTransport: complete answers 409 with the missing parts', () => {
  it('sends exactly those and asks again, in the same attempt; progress never goes back or over the size', async () => {
    const { asked, file, loaded, parts, started, uploader } = upload({ loses: (part, before) => (part === 1 || part === 4) && before === 0 })

    await settles(file, 'done')
    expect(file.attempt()).toBe(1)
    expect(file.result()).toEqual({ name: 'a.bin', size: SIZE })
    expect(parts.slice(0, 5).sort()).toEqual([0, 1, 2, 3, 4])
    expect(parts.slice(5).sort()).toEqual([1, 4])
    expect([asked(), started()]).toEqual([2, 1])
    expect(rises(loaded), loaded.join()).toBe(true)
    expect(loaded.at(-1)).toBe(SIZE)
    uploader.dispose()
  })

  it('what it reports itself is never more than the file, and what it saves is what the server has', async () => {
    let completes = 0
    const seen: number[] = []
    const saved: number[][] = []
    const file = new File([new Uint8Array(SIZE)], 'a.bin')

    serve((req) => (req.url.endsWith('/complete') && completes++ === 0 ? Response.json({ missing: [3, 1, 3] }, { status: 409 }) : handle(req)))
    await chunkedTransport({ url: 'http://up.test/api/uploads', chunkSize: 100, parallel: 1 }).upload(
      { id: 'u', file, name: file.name, size: SIZE, type: '', meta: {} },
      { signal: new AbortController().signal, onProgress: (n) => seen.push(n), saveResumeState: (s) => saved.push((s as { done: number[] }).done) },
    )
    expect(Math.max(...seen)).toBe(SIZE)
    expect(seen.at(-1)).toBe(SIZE)
    expect(saved.slice(-3)).toEqual([[0, 2, 4], [0, 2, 4, 3], [0, 2, 4, 3, 1]])
  })

  it('a second 409 in the attempt fails the file; retry() goes on with what is missing', async () => {
    const { asked, file, loaded, parts, started, uploader } = upload({ loses: (part, before) => part === 2 && before < 2 })

    await settles(file, 'failed')
    expect(file.error()).toMatchObject({ kind: 'server', status: 409, retryable: false, body: { missing: [2] } })
    expect(parts.filter((p) => p === 2)).toHaveLength(2)
    expect(asked()).toBe(2)
    uploader.retry(file.id)
    await settles(file, 'done')
    expect(parts).toHaveLength(7)
    expect([asked(), started()]).toEqual([3, 1])
    expect(rises(loaded), loaded.join()).toBe(true)
    uploader.dispose()
  })

  it.each([
    ['an empty list', { missing: [] }],
    ['no list', { error: 'conflict' }],
    ['something else than an array', { missing: 'all' }],
    ['a part after the last one', { missing: [1, 5] }],
    ['a negative part', { missing: [-1] }],
    ['a broken number', { missing: [1.5] }],
    ['a text', { missing: ['1'] }],
    ['a body that is null', null],
  ])('%s fails the file and sends nothing; retry() goes on', async (_name, body) => {
    const { asked, file, parts, started, uploader } = upload({ conflict: (n) => (n === 0 ? body : undefined) })

    await settles(file, 'failed')
    expect(file.error()).toMatchObject({ kind: 'server', status: 409, retryable: false })
    expect(parts).toHaveLength(5)
    expect(asked()).toBe(1)
    uploader.retry(file.id)
    await settles(file, 'done')
    expect(parts).toHaveLength(5)
    expect(started()).toBe(1)
    uploader.dispose()
  })
})

const MiB = 1024 * 1024
const content = (size: number): Uint8Array<ArrayBuffer> => new Uint8Array(size).map((_, i) => (i * 7 + Math.floor(i / 10)) % 251)
const join = (parts: (Uint8Array | undefined)[]): Uint8Array => Buffer.concat(parts.map((p) => p ?? new Uint8Array()))

/** A saved upload of a file the client cuts into four parts of `part` bytes, on a server that holds `stored` for it. */
interface Saved {
  transport: Transport
  part: number
  resumeState: object
  /** The bytes the server made of the parts when it was asked to finish. */
  made(): Uint8Array | undefined
}

/** What the server lists instead of the numbers it has. */
type Listed = (numbers: number[]) => unknown[]

const chunked = (stored: Map<number, Uint8Array>, listed: Listed): Saved => {
  let made: Uint8Array | undefined

  serve(async (req) => {
    const index = Number(req.url.split('/').at(-1))

    if (req.method === 'GET') return Response.json({ received: listed([...stored.keys()]) })
    if (req.method === 'POST') {
      const { parts } = (await req.json()) as { parts: number }

      made = join(Array.from({ length: parts }, (_, i) => stored.get(i)))

      return Response.json({ size: made.length })
    }
    stored.set(index, new Uint8Array(await req.arrayBuffer()))

    return new Response(null, { status: 204 })
  })

  return { transport: chunkedTransport({ url: 'http://up.test/api/uploads', parallel: 1 }), part: 10, resumeState: { uploadId: 'a', chunkSize: 10, done: [0] }, made: () => made }
}

const s3 = (stored: Map<number, Uint8Array>, listed: Listed): Saved => {
  let made: Uint8Array | undefined

  serve(async (req) => {
    const n = Number(new URL(req.url).searchParams.get('n'))

    stored.set(n - 1, new Uint8Array(await req.arrayBuffer()))

    return new Response(null, { status: 200, headers: { etag: `"${n}"` } })
  })
  const transport = s3Transport({
    presign: async () => ({ url: '/unused', key: 'unused' }),
    partSize: 5 * MiB,
    parallel: 1,
    multipart: {
      create: async () => ({ uploadId: 'new' }),
      signPart: async (_file, { partNumber }) => ({ url: `http://s3.test/key?n=${partNumber}` }),
      list: async () => listed([...stored.keys()].map((i) => i + 1)).map((partNumber) => ({ partNumber: partNumber as number, etag: `"${String(partNumber)}"` })),
      complete: async (_file, { parts }) => {
        made = join(parts.map((p) => stored.get(p.partNumber - 1)))

        return { key: 'k', size: made.length }
      },
    },
  })

  return { transport, part: 2 * MiB, resumeState: { uploadId: 'a', partSize: 2 * MiB, parts: [] }, made: () => made }
}

describe.each([
  ['chunkedTransport', chunked, 0],
  ['s3Transport', s3, 1],
] as const)('the parts the server lists for a saved upload: %s', (_name, make, first) => {
  /** Continue the upload with the server's first parts (`held` of them, `part * share` bytes each) in place. */
  async function resume(held: number, share: number, listed: Listed = (numbers) => numbers) {
    const stored = new Map<number, Uint8Array>()
    const saved = make(stored, listed)
    const size = saved.part * 4
    const bytes = content(size)
    const file = new File([bytes], 'a.bin')
    const cut = saved.part * share
    const seen: number[] = []

    for (let i = 0; i < held; i++) stored.set(i, bytes.slice(i * cut, (i + 1) * cut))
    await saved.transport.upload({ id: 'u', file, name: file.name, size, type: '', meta: {} }, { signal: new AbortController().signal, onProgress: (n) => seen.push(n), saveResumeState: () => {}, resumeState: saved.resumeState })

    return { same: Buffer.compare(saved.made()!, bytes) === 0, made: saved.made()!.length, size, seen, part: saved.part }
  }

  it('more parts than the file has: they were cut differently, so none is used and the file is whole', async () => {
    const { made, same, seen, size } = await resume(7, 0.5)

    expect([made, same]).toEqual([size, true])
    expect(seen[0]).toBe(0)
    expect(seen.at(-1)).toBe(size)
    expect(seen.every((v, i) => v <= size && (i === 0 || v >= seen[i - 1]!)), seen.join()).toBe(true)
  })

  it.each<[string, Listed]>([
    ['a number that is no part', (numbers) => [...numbers, first - 1]],
    ['a broken number', (numbers) => [...numbers, 2.5]],
    ['texts', (numbers) => numbers.map(String)],
  ])('%s in the list: every part is sent, and each is named once at the end', async (_what, listed) => {
    const { same, seen } = await resume(2, 1, listed)

    expect(same).toBe(true)
    expect(seen[0]).toBe(0)
  })

  it('a list that is right is used; a part named twice counts once', async () => {
    const { part, same, seen, size } = await resume(2, 1, (numbers) => [...numbers, ...numbers])

    expect(same).toBe(true)
    expect(seen[0]).toBe(2 * part)
    expect(Math.max(...seen)).toBe(size)
  })
})
