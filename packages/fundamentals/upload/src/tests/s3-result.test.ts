// What `file.result()` is after `s3Transport`: the key and the size, whether the file was one `PUT` or many parts. In a real
// queue, against the in-memory store of `fake-servers.ts`.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createUploader } from '../index'
import { s3Transport, type S3MultipartOptions, type S3Result, type S3TransportOptions } from '../transport-s3'
import { installFakeXhr } from './fake-xhr'
import { s3Server, serve } from './fake-servers'

const MiB = 1024 * 1024
const SMALL = 1000
const BIG = 11 * MiB
let xhr: ReturnType<typeof installFakeXhr>
let warn: ReturnType<typeof vi.spyOn>

beforeEach(() => {
  xhr = installFakeXhr()
  warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
})

afterEach(() => {
  xhr.restore()
  warn.mockRestore()
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
})

const presign: S3TransportOptions['presign'] = async () => ({ url: 'http://s3.test/bucket/uploads/u1/a.mp4?sig=ok', key: 'uploads/u1/a.mp4' })

/** Upload one file of `size` bytes; `presign` and `complete` are the app's own functions. */
async function store(size: number, app: { presign?: unknown; complete?: () => unknown } = {}) {
  const server = s3Server()
  const served = serve(server.handler)
  const complete = (app.complete === undefined ? server.multipart.complete : async () => app.complete!()) as S3MultipartOptions['complete']
  const transport = s3Transport({ presign: (app.presign ?? presign) as S3TransportOptions['presign'], partSize: 5 * MiB, multipart: { ...server.multipart, complete } })
  const uploader = createUploader({ transport, retry: { backoff: () => 0 } })
  const [file] = uploader.add([new File([new Uint8Array(size)], 'a.mp4', { type: 'video/mp4' })])

  await vi.waitFor(() => expect(['done', 'failed']).toContain(file!.status()))
  uploader.dispose()

  return { file: file!, log: served.log }
}

describe('s3Transport: the result is the key and the size', () => {
  it('for a small file and for a big one', async () => {
    const small = await store(SMALL)
    const big = await store(BIG, { complete: () => ({ key: 'uploads/u1/a.mp4', size: BIG }) })

    expect(small.log).toHaveLength(1)
    expect(big.log).toHaveLength(3)
    expect(small.file.result()).toEqual({ key: 'uploads/u1/a.mp4', size: SMALL })
    expect(big.file.result()).toEqual({ key: 'uploads/u1/a.mp4', size: BIG })
    expect(warn).not.toHaveBeenCalled()
  })

  it('complete may add fields of its own', async () => {
    const { file } = await store(BIG, { complete: () => ({ key: 'k', size: BIG, id: 7 }) })

    expect(file.result()).toEqual({ key: 'k', size: BIG, id: 7 })
  })
})

describe('s3Transport: presign answers without a key', () => {
  it.each([
    ['only a url', { url: 'http://s3.test/bucket/a?sig=secret' }],
    ['an empty key', { url: 'http://s3.test/bucket/a?sig=secret', key: '' }],
    ['a null key', { url: 'http://s3.test/bucket/a?sig=secret', key: null }],
    ['a number as the key', { url: 'http://s3.test/bucket/a?sig=secret', key: 42 }],
    ['an object as the key', { url: 'http://s3.test/bucket/a?sig=secret', key: { name: 'a' } }],
    ['nothing', undefined],
    ['null', null],
  ])('%s: the file fails before anything is sent, and the error has no signed URL', async (_name, answer) => {
    const { file, log } = await store(SMALL, { presign: async () => answer })

    expect(file.status()).toBe('failed')
    expect(file.attempt()).toBe(1)
    expect(file.error()).toMatchObject({ kind: 'server', retryable: false, message: expect.stringContaining('[Pyreon] s3Transport: presign must answer { url, key }') })
    expect(JSON.stringify(file.error())).not.toContain('secret')
    expect(log).toEqual([])
  })
})

describe('s3Transport: complete answers without a key', () => {
  it.each([{ size: BIG }, { key: '', size: BIG }, { location: 'x' }, 'stored', undefined, null])('%j: the file is stored, so it is done; development warns once', async (answer) => {
    const { file } = await store(BIG, { complete: () => answer })

    expect(file.status()).toBe('done')
    expect(file.result()).toEqual(answer)
    expect(warn).toHaveBeenCalledTimes(1)
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('[Pyreon] s3Transport: complete answered without a key'))
  })

  it('production says nothing', async () => {
    vi.stubEnv('NODE_ENV', 'production')
    const { file } = await store(BIG, { complete: () => ({ size: BIG }) })

    expect(file.status()).toBe('done')
    expect(warn).not.toHaveBeenCalled()
  })
})

describe('s3Transport: the types ask for the key', () => {
  it('in presign and in complete; more fields are fine', () => {
    // @ts-expect-error -- presign answers no key
    const noKey: S3TransportOptions['presign'] = async () => ({ url: '/x' })
    // @ts-expect-error -- complete answers no key
    const noKeyAtTheEnd: S3MultipartOptions['complete'] = async () => ({ size: 1 })
    const more: S3MultipartOptions['complete'] = async () => ({ key: 'k', size: 1, id: 7 })
    const result: S3Result = { key: 'k', size: 1 }

    expect([noKey, noKeyAtTheEnd, more].map((f) => typeof f)).toEqual(['function', 'function', 'function'])
    expect(result.key).toBe('k')
  })
})
