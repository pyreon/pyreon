// An upload that is no longer on the server (404 or 410), for the three resumable transports: one rule (`resumable.ts`), so one
// table of tests. Each transport runs in a real queue with a resume store, against its in-memory server (`fake-servers.ts`).
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createResumeStore, createUploader, type UploadFile } from '../index'
import { errorFromStatus } from '../errors'
import { chunkedTransport } from '../transport-chunked'
import { s3Transport, type S3Result } from '../transport-s3'
import { tusTransport } from '../transport-tus'
import type { Transport, UploadError } from '../types'
import { installFakeXhr } from './fake-xhr'
import { type Handler, s3Server, type Served, serve, tusServer } from './fake-servers'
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

const MiB = 1024 * 1024

/** How a server treats the uploads it started, by their order. */
interface Fate {
  /** How many parts upload `n` (from 0) takes before the server loses it. Default: it keeps it. */
  parts?: (n: number) => number
  /** What the server answers for a lost upload. Default 404. */
  status?: number
  /** Refuse to start upload `n` with this status. */
  refuse?: (n: number) => number | undefined
  /** The first `complete` does its work but its answer is lost (504). Asked again, the server knows the result, answers 404, or this status. */
  lostAnswer?: 'result kept' | 'result forgotten' | number
  /** Whether there is no network for `complete`, asked each time. Only S3: its `complete` is a function of the app, with its own `fetch`. */
  offline?: () => boolean
}

/** One transport with its server, a file of three parts, and a saved state for an upload the server never had. */
interface Rig {
  transport: Transport
  size: number
  saved: object
  served: Served
  /** The ids of the uploads the server started. */
  started: string[]
  /** The upload each later request was about, in order. */
  asked: string[]
  /** The uploads that `complete` joined into a file. */
  joined: string[]
  /** The bytes of the parts the server took for an upload, joined. Not kept for tus. */
  bytes(id: string): Uint8Array
}

/** The server's book-keeping, the same for all three. */
function ledger(fate: Fate) {
  const started: string[] = []
  const asked: string[] = []
  const joined: string[] = []
  const results = new Map<string, unknown>()
  const taken = new Map<string, number>()
  const stored = new Map<string, Map<number, Uint8Array>>()
  const status = fate.status ?? 404

  return {
    started,
    asked,
    status,
    lost(id: string): boolean {
      asked.push(id)

      return !started.includes(id) || (taken.get(id) ?? 0) >= (fate.parts?.(started.indexOf(id)) ?? Infinity)
    },
    take: (id: string): void => void taken.set(id, (taken.get(id) ?? 0) + 1),
    async keep(id: string, part: number, req: Request): Promise<void> {
      stored.set(id, (stored.get(id) ?? new Map<number, Uint8Array>()).set(part, new Uint8Array(await req.clone().arrayBuffer())))
    },
    bytes: (id: string): Uint8Array => Buffer.concat([...(stored.get(id) ?? [])].sort(([a], [b]) => a - b).map(([, part]) => part)),
    refused: (): number | undefined => fate.refuse?.(started.length),
    joined,
    /** Join the parts of `id`, or answer what an earlier `complete` made. Rejects with the status to answer. */
    async complete(id: string, join: () => Promise<unknown>): Promise<unknown> {
      if (results.has(id)) return results.get(id)
      if (typeof fate.lostAnswer === 'number' && joined.includes(id)) throw errorFromStatus(fate.lostAnswer)
      const result = await join()

      joined.push(id)
      if (fate.lostAnswer === undefined || joined.length > 1) return result
      if (fate.lostAnswer === 'result kept') results.set(id, result)
      throw errorFromStatus(504)
    },
  }
}

const chunked = (fate: Fate): Rig => {
  const book = ledger(fate)
  const handler: Handler = async (req) => {
    const id = new URL(req.url).pathname.split('/')[3]

    if (id === undefined) {
      const refused = book.refused()

      if (refused !== undefined) return new Response(null, { status: refused })
      const answer = await handle(req)

      book.started.push(((await answer.clone().json()) as { uploadId: string }).uploadId)

      return answer
    }
    if (book.lost(id)) return new Response(null, { status: book.status })
    if (req.method === 'PUT') {
      book.take(id)
      await book.keep(id, Number(req.url.split('/').at(-1)), req)
    }
    if (!req.url.endsWith('/complete')) return handle(req)
    try {
      return Response.json(await book.complete(id, async () => {
        const answer = await handle(req)

        if (!answer.ok) throw errorFromStatus(answer.status)
        // The reference handler remembers a finished upload. This server does not: what it still knows is up to the ledger.
        await handle(new Request(`http://up.test/api/uploads/${id}`, { method: 'DELETE' }))

        return answer.json()
      }))
    } catch (error) {
      return new Response(null, { status: (error as UploadError).status! })
    }
  }

  return { transport: chunkedTransport({ url: 'http://up.test/api/uploads', chunkSize: 100, parallel: 1 }), size: 300, saved: { uploadId: 'gone', chunkSize: 100, done: [0] }, served: serve(handler), started: book.started, asked: book.asked, joined: book.joined, bytes: book.bytes }
}

const tus = (fate: Fate): Rig => {
  const book = ledger(fate)
  const server = tusServer()
  const handler: Handler = async (req) => {
    const id = new URL(req.url).pathname.split('/')[2]

    if (id === undefined) {
      const refused = book.refused()

      if (refused !== undefined) return new Response(null, { status: refused })
      const answer = await server.handler(req)

      book.started.push(answer.headers.get('location')!.split('/')[2]!)

      return answer
    }
    if (book.lost(id)) return new Response(null, { status: book.status })
    if (req.method === 'PATCH') book.take(id)

    return server.handler(req)
  }

  return { transport: tusTransport({ endpoint: 'http://up.test/files', chunkSize: 100 }), size: 300, saved: { url: 'http://up.test/files/gone' }, served: serve(handler), started: book.started, asked: book.asked, joined: book.joined, bytes: book.bytes }
}

const s3 = (fate: Fate, without: 'list' | undefined = undefined): Rig => {
  const book = ledger(fate)
  const server = s3Server()
  const { multipart } = server
  const known = <A extends { uploadId: string }, R>(route: (file: unknown, a: A) => Promise<R>) => async (file: unknown, a: A): Promise<R> => {
    if (book.lost(a.uploadId)) throw errorFromStatus(book.status)

    return route(file, a)
  }
  const handler: Handler = async (req) => {
    const query = new URL(req.url).searchParams
    const id = query.get('uploadId')!

    if (book.lost(id)) return new Response(null, { status: book.status })
    book.take(id)
    await book.keep(id, Number(query.get('partNumber')), req)

    return server.handler(req)
  }
  const transport = s3Transport({
    presign: async () => ({ url: 'http://s3.test/unused', key: 'unused' }),
    partSize: 5 * MiB,
    parallel: 1,
    multipart: {
      async create() {
        const refused = book.refused()

        if (refused !== undefined) throw errorFromStatus(refused)
        const answer = await multipart.create()

        book.started.push(answer.uploadId)

        return answer
      },
      signPart: multipart.signPart,
      complete: known(async (file, upload) => {
        if (fate.offline?.() === true) throw new TypeError('Failed to fetch')

        return (await book.complete(upload.uploadId, () => multipart.complete(file, upload))) as S3Result
      }),
      abort: async (_file, { uploadId }) => void served.log.push(`DELETE /bucket/${uploadId}`),
      ...(without === 'list' ? {} : { list: known(multipart.list) }),
    },
  })
  const served = serve(handler)

  return { transport, size: 12 * MiB, saved: { uploadId: 'gone', partSize: 5 * MiB, parts: [{ partNumber: 1, etag: '"x"' }] }, served, started: book.started, asked: book.asked, joined: book.joined, bytes: book.bytes }
}

const RIGS: [name: string, rig: (fate: Fate) => Rig][] = [
  ['chunkedTransport', chunked],
  ['tusTransport', tus],
  ['s3Transport', s3],
  ['s3Transport without list', (fate) => s3(fate, 'list')],
]

/** The content of a rig's file: every part is different, so a missing or misplaced one shows. */
const contents = new Map<number, Uint8Array<ArrayBuffer>>()

const content = (size: number): Uint8Array<ArrayBuffer> => {
  if (!contents.has(size)) contents.set(size, new Uint8Array(size).map((_, i) => (i * 7 + Math.floor(i / 100)) % 251))

  return contents.get(size)!
}

/** Add the rig's file to a queue whose resume store holds `saved` for it. */
function upload(rig: Rig, options: { saved?: boolean } = {}) {
  const storage = new Map<string, string>()
  const resume = createResumeStore({ getItem: (k) => storage.get(k) ?? null, setItem: (k, v) => void storage.set(k, v), removeItem: (k) => void storage.delete(k) })
  const file = new File([content(rig.size)], 'a.mp4', { type: 'video/mp4', lastModified: 1 })

  if (options.saved === true) resume.save({ name: file.name, size: file.size, type: file.type, file }, rig.saved)
  const uploader = createUploader({ transport: rig.transport, resume, retry: { attempts: 2, backoff: () => 0 } })
  const [added] = uploader.add([file])

  return { uploader, storage, file: added! }
}

const settles = (file: UploadFile, status: string) => vi.waitFor(() => expect(file.status()).toBe(status))
const deletes = (rig: Rig): string[] => rig.served.log.filter((l) => l.startsWith('DELETE'))

describe.each(RIGS)('an upload the server no longer has: %s', (_name, make) => {
  it.each([404, 410])('a saved one (%i) is replaced by a new one in the same attempt', async (status) => {
    const rig = make({ status })
    const { file, storage, uploader } = upload(rig, { saved: true })

    await settles(file, 'done')
    expect(file.attempt()).toBe(1)
    expect(rig.started).toHaveLength(1)
    expect(storage.size).toBe(0)
    uploader.dispose()
  })

  it('its saved entry is dropped at that point: when the new one cannot start, the next try does not ask for it again', async () => {
    // What was saved, and what was asked, each time a new upload is to start.
    const saved: number[] = []
    const asked: string[][] = []
    const rig = make({ refuse: () => {
      saved.push(storage.size)
      asked.push([...rig.asked])

      return saved.length === 1 ? 503 : undefined
    } })
    const { file, storage, uploader } = upload(rig, { saved: true })

    await settles(file, 'done')
    expect(file.attempt()).toBe(2)
    expect(saved).toEqual([0, 0])
    expect(asked).toEqual([['gone'], ['gone']])
    uploader.dispose()
  })

  it('one that vanishes after its first parts fails the file, and retry() starts a new one', async () => {
    const rig = make({ parts: (n) => (n === 0 ? 1 : Infinity) })
    const { file, storage, uploader } = upload(rig)

    await settles(file, 'failed')
    expect(file.error()).toMatchObject({ kind: 'server', status: 404, retryable: false })
    expect(rig.started).toHaveLength(1)
    expect(storage.size).toBe(0)
    uploader.retry(file.id)
    await settles(file, 'done')
    expect(rig.started).toHaveLength(2)
    uploader.dispose()
  })

  it('a server that loses every upload is asked for one new upload per attempt, not for ever', async () => {
    const rig = make({ parts: () => 1 })
    const { file, uploader } = upload(rig, { saved: true })

    await settles(file, 'failed')
    expect(rig.started).toHaveLength(1)
    uploader.retry(file.id)
    await vi.waitFor(() => expect(rig.started).toHaveLength(2))
    await settles(file, 'failed')
    expect(rig.started).toHaveLength(2)
    uploader.dispose()
  })

  it('a 404 for starting an upload is not about an upload: the file fails and one request was made', async () => {
    let tries = 0
    const rig = make({ refuse: () => (tries++, 404) })
    const { file, uploader } = upload(rig)

    await settles(file, 'failed')
    expect(tries).toBe(1)
    uploader.dispose()
  })

  it('cancelling after the replacement throws the new upload away, not the old one', async () => {
    const rig = make({})
    const hold = vi.fn((x: { method: string; url: string }) => (x.method === 'PUT' || x.method === 'PATCH') && !x.url.includes('gone'))

    rig.served.hold(hold)
    const { file, uploader } = upload(rig, { saved: true })

    await vi.waitFor(() => expect(rig.served.held).toHaveLength(1))
    uploader.cancel(file.id)
    await vi.waitFor(() => expect(deletes(rig)).toHaveLength(1))
    expect(deletes(rig)[0]).toMatch(new RegExp(`/${rig.started[0]}$`))
    uploader.dispose()
  })
})

describe.each(RIGS.filter(([name]) => name !== 'tusTransport'))('the answer to complete is lost: %s', (_name, make) => {
  it('it is asked again with the parts that were sent: a server that kept the result makes one file', async () => {
    const rig = make({ lostAnswer: 'result kept' })
    const { file, uploader } = upload(rig)

    await settles(file, 'done')
    expect(file.attempt()).toBe(2)
    expect(rig.joined).toEqual(rig.started)
    expect(rig.started).toHaveLength(1)
    expect(rig.served.log.filter((l) => l.startsWith('PUT'))).toHaveLength(3)
    expect(file.result()).toMatchObject({ size: rig.size })
    uploader.dispose()
  })

  it('a server that answers 404 the second time gets the file again, as a new upload', async () => {
    const rig = make({ lostAnswer: 'result forgotten' })
    const { file, uploader } = upload(rig)

    await settles(file, 'done')
    expect(file.attempt()).toBe(2)
    expect(rig.joined).toEqual(rig.started)
    expect(rig.started).toHaveLength(2)
    uploader.dispose()
  })
})

describe.each([
  ['chunkedTransport', chunked],
  ['s3Transport', s3],
] as const)('the answer to complete is lost, and the server lists the upload as gone: %s', (_name, make) => {
  it.each([400, 409, 422])('a complete that answers %i the second time starts a new upload in the same attempt', async (status) => {
    const rig = make({ lostAnswer: status })
    const { file, storage, uploader } = upload(rig)

    await settles(file, 'done')
    expect(file.attempt()).toBe(2)
    expect(rig.started).toHaveLength(2)
    expect(rig.joined).toEqual(rig.started)
    expect(Buffer.compare(rig.bytes(rig.started[1]!), content(rig.size))).toBe(0)
    expect(file.result()).toMatchObject({ size: rig.size })
    expect(storage.size).toBe(0)
    uploader.dispose()
  })

  it('a complete that is only busy (503) is asked again, and nothing is sent a second time', async () => {
    const rig = make({ lostAnswer: 503 })
    const { file, storage, uploader } = upload(rig)

    await settles(file, 'failed')
    expect(file.error()).toMatchObject({ status: 503, retryable: true })
    uploader.retry(file.id)
    await vi.waitFor(() => expect(file.status()).toBe('uploading'))
    await settles(file, 'failed')
    expect(rig.started).toHaveLength(1)
    expect(rig.served.log.filter((l) => l.startsWith('PUT'))).toHaveLength(3)
    expect(storage.size).toBe(1)
    uploader.dispose()
  })
})

describe('s3Transport: the answer to complete is lost, and there is no network when it is asked again', () => {
  it('the file is not sent a second time: retry() gets the result the server kept', async () => {
    let asked = 0
    const rig = s3({ lostAnswer: 'result kept', offline: () => ++asked === 2 })
    const { file, uploader } = upload(rig)

    await settles(file, 'failed')
    expect(asked).toBe(2)
    uploader.retry(file.id)
    await settles(file, 'done')
    expect(rig.served.log.filter((l) => l.startsWith('PUT'))).toHaveLength(3)
    expect(rig.joined).toEqual(rig.started)
    expect(rig.started).toHaveLength(1)
    expect(Buffer.compare(rig.bytes(rig.started[0]!), content(rig.size))).toBe(0)
    expect(file.result()).toMatchObject({ size: rig.size })
    uploader.dispose()
  })
})

describe('s3Transport: list says gone, and complete fails with an error of the app', () => {
  const every = { parts: [1, 2, 3].map((partNumber) => ({ partNumber, etag: '"x"' })) }

  /** Continue an upload the server does not know, with every part sent; the first `complete` rejects with `error`. */
  const run = (error: () => unknown) => {
    const rig = Object.assign(s3({}), { saved: { uploadId: 'gone', partSize: 5 * MiB, ...every } })
    const server = s3Server()
    const served = serve(server.handler)

    const complete = vi.fn(server.multipart.complete).mockImplementationOnce(async () => {
      throw error()
    })

    return { ...upload({ ...rig, served, transport: s3Transport({ presign: async () => ({ url: '/unused', key: 'unused' }), partSize: 5 * MiB, multipart: { ...server.multipart, complete } }) }, { saved: true }), server }
  }

  it('a refusal with a status of its own (400): a new upload starts in the same attempt', async () => {
    const { file, server, uploader } = run(() => Object.assign(new Error('unknown key'), { status: 400 }))

    await settles(file, 'done')
    expect(file.attempt()).toBe(1)
    expect(server.calls).toEqual(['create up-1', 'complete up-1 1,2,3'])
    uploader.dispose()
  })

  it.each([
    ['a fetch without a network', () => new TypeError('Failed to fetch')],
    ['an error with no status', () => new Error('nope')],
  ])('%s is no answer: the file fails and keeps its upload, and retry() asks the same one', async (_name, error) => {
    const { file, server, uploader } = run(error)

    await settles(file, 'failed')
    expect(server.calls).toEqual([])
    uploader.retry(file.id)
    await settles(file, 'done')
    expect(server.calls).toEqual(['complete gone 1,2,3', 'create up-1', 'complete up-1 1,2,3'])
    uploader.dispose()
  })

  it.each([
    ['a status that is worth another try', () => Object.assign(new Error('busy'), { status: 503 })],
    ['a timeout', () => new DOMException('slow', 'TimeoutError')],
  ])('%s: the same upload is asked again, and only its 404 starts a new one', async (_name, error) => {
    const { file, server, uploader } = run(error)

    await settles(file, 'done')
    expect(file.attempt()).toBe(2)
    expect(server.calls).toEqual(['complete gone 1,2,3', 'create up-1', 'complete up-1 1,2,3'])
    uploader.dispose()
  })

  it.each([
    ['stops it', () => new DOMException('stopped', 'AbortError')],
    ['comes before its answer 400', () => errorFromStatus(400)],
  ])('a pause while complete is asked %s: the upload is kept and nothing new is started', async (_name, error) => {
    const { server, uploader, file, storage } = run(() => {
      uploader.pause(file.id)

      return error()
    })

    await settles(file, 'paused')
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(server.calls).toEqual([])
    expect(storage.size).toBe(1)
    uploader.dispose()
  })
})

describe.each([
  ['chunkedTransport', chunked, { done: [0, 1, 2] }],
  ['s3Transport', s3, { parts: [1, 2, 3].map((partNumber) => ({ partNumber, etag: '"x"' })) }],
] as const)('a saved upload with every part sent: %s', (_name, make, every) => {
  it('a server that is only busy (503) is asked again; the upload is not finished without its list', async () => {
    const rig = make({ status: 503 })

    Object.assign(rig.saved, every)
    const { file, storage, uploader } = upload(rig, { saved: true })

    await settles(file, 'failed')
    expect(file.error()).toMatchObject({ status: 503, retryable: true })
    // One question in each of the two attempts, and nothing else.
    expect(rig.asked).toEqual(['gone', 'gone'])
    expect(storage.size).toBe(1)
    uploader.dispose()
  })
})

describe('s3Transport: complete answers 404', () => {
  it('to an upload this attempt started: the file fails, and retry() sends it again as a new upload', async () => {
    // Every part is taken, then the upload is lost: only `complete` notices.
    const rig = s3({ parts: (n) => (n === 0 ? 3 : Infinity) }, 'list')
    const { file, uploader } = upload(rig)

    await settles(file, 'failed')
    expect(file.error()).toMatchObject({ status: 404 })
    uploader.retry(file.id)
    await settles(file, 'done')
    expect(rig.started).toHaveLength(2)
    expect(file.result()).toMatchObject({ parts: 3, size: 12 * MiB })
    uploader.dispose()
  })

  it('to a saved upload whose parts are all sent, without list: it is replaced in the same attempt', async () => {
    const rig = s3({}, 'list')

    Object.assign(rig.saved, { parts: [1, 2, 3].map((partNumber) => ({ partNumber, etag: '"x"' })) })
    const { file, uploader } = upload(rig, { saved: true })

    await settles(file, 'done')
    expect(file.attempt()).toBe(1)
    expect(rig.started).toHaveLength(1)
    expect(rig.served.log.filter((l) => l.startsWith('PUT'))).toHaveLength(3)
    uploader.dispose()
  })
})

describe('s3Transport: cancelled while the app asks about a saved upload', () => {
  it('starts nothing, even when the late answer is that the upload is gone', async () => {
    const rig = s3({})
    let answer: (error: unknown) => void = () => {}
    const list = vi.fn(() => new Promise<never>((_, reject) => {
      answer = reject
    }))
    const create = vi.fn(async () => ({ uploadId: 'new' }))
    const transport = s3Transport({ presign: async () => ({ url: '/unused', key: 'unused' }), partSize: 5 * MiB, multipart: { create, list, signPart: async () => ({ url: '/part' }), complete: async () => ({ key: 'k', size: 1 }) } })
    const { file, uploader } = upload({ ...rig, transport }, { saved: true })

    await vi.waitFor(() => expect(list).toHaveBeenCalledTimes(1))
    uploader.cancel(file.id)
    answer(errorFromStatus(404))
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(create).not.toHaveBeenCalled()
    uploader.dispose()
  })
})

describe('s3Transport: stopped while the app starts the upload', () => {
  it.each(['pause', 'cancel'] as const)('%s: the upload that starts late is thrown away once', async (stop) => {
    const rig = s3({})
    const server = s3Server()
    const served = serve(server.handler)
    const { create } = server.multipart
    let start: () => void = () => {}
    const slow = vi.fn(() => new Promise<{ uploadId: string }>((resolve) => {
      start = () => resolve(create())
    })).mockName('create')
    const multipart = { ...server.multipart, create: vi.fn(async () => (slow.mock.calls.length === 0 ? slow() : create())) }
    const { file, uploader } = upload({ ...rig, served, transport: s3Transport({ presign: async () => ({ url: '/unused', key: 'unused' }), partSize: 5 * MiB, multipart }) })

    await vi.waitFor(() => expect(slow).toHaveBeenCalledTimes(1))
    uploader[stop](file.id)
    start()
    await vi.waitFor(() => expect(server.calls).toEqual(['create up-1', 'abort up-1']))
    if (stop === 'pause') uploader.resume(file.id)
    else uploader.retry(file.id)
    await settles(file, 'done')
    expect(server.calls).toEqual(['create up-1', 'abort up-1', 'create up-2', 'complete up-2 1,2,3'])
    uploader.dispose()
  })
})

describe('s3Transport: list answers something else than an array', () => {
  it.each([{ error: 'unknown upload' }, null, undefined, 'x'])('%j fails the file and says what to return', async (answer) => {
    const server = s3Server()

    serve(server.handler)
    const list = async () => answer as never
    const { file, uploader } = upload({ ...s3({}), transport: s3Transport({ presign: async () => ({ url: '/unused', key: 'unused' }), partSize: 5 * MiB, multipart: { ...server.multipart, list } }) }, { saved: true })

    await settles(file, 'failed')
    expect(file.error()).toMatchObject({ kind: 'server', retryable: false, message: expect.stringContaining('[Pyreon] s3Transport: list must return an array') })
    expect(server.calls).toEqual([])
    uploader.dispose()
  })
})

describe('s3Transport: a part URL that expired (403)', () => {
  /** `signPart` answers an expired URL (which the store refuses with 403) while `expired` says so. */
  const signing = (expired: (partNumber: number, call: number) => boolean) => {
    const server = s3Server()
    const calls = new Map<number, number>()

    server.multipart.signPart.mockImplementation(async (_file, { uploadId, partNumber }) => {
      const call = (calls.get(partNumber) ?? 0) + 1

      calls.set(partNumber, call)

      return { url: `http://s3.test/bucket/key?uploadId=${uploadId}&partNumber=${partNumber}&sig=${expired(partNumber, call) ? 'old' : 'ok'}`, headers: { 'x-amz-test': 'signed' } }
    })
    const served = serve(server.handler)
    const transport = s3Transport({ presign: async () => ({ url: 'http://s3.test/unused', key: 'unused' }), multipart: server.multipart, partSize: 5 * MiB, parallel: 1 })

    return { calls, server, rig: { transport, size: 12 * MiB, saved: {}, served, started: [], asked: [], joined: [], bytes: () => new Uint8Array() } satisfies Rig }
  }

  it('is signed again and the upload goes on: same upload, same attempt', async () => {
    const { calls, rig, server } = signing((partNumber, call) => partNumber === 2 && call === 1)
    const { file, uploader } = upload(rig)

    await settles(file, 'done')
    expect(file.attempt()).toBe(1)
    expect(Object.fromEntries(calls)).toEqual({ 1: 1, 2: 2, 3: 1 })
    expect(server.calls).toEqual(['create up-1', 'complete up-1 1,2,3'])
    uploader.dispose()
  })

  it('is signed again once: a store that keeps refusing fails the file, and retry() goes on with the parts it has', async () => {
    let refuse = true
    const { calls, rig, server } = signing((partNumber) => partNumber === 2 && refuse)
    const { file, uploader } = upload(rig)

    await settles(file, 'failed')
    expect(file.error()).toMatchObject({ kind: 'server', status: 403, retryable: false })
    expect(calls.get(2)).toBe(2)
    refuse = false
    uploader.retry(file.id)
    await settles(file, 'done')
    expect(Object.fromEntries(calls)).toEqual({ 1: 1, 2: 3, 3: 1 })
    expect(server.multipart.create).toHaveBeenCalledTimes(1)
    uploader.dispose()
  })
})
