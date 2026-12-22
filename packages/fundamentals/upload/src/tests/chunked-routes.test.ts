// The rules of the docs' reference handler (`reference-chunked.ts`) that a well-behaved client never meets: who may touch an
// upload, how big it may be, which parts it takes and how long it lives. The transport itself is in `transport-chunked.test.ts`.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { chunkedHandler, openUploads } from './reference-chunked'

const MB = 1024 * 1024

const call = (user: string | undefined, method: string, path: string, body?: BodyInit, headers: Record<string, string> = {}): Promise<Response> =>
  chunkedHandler(new Request(`http://up.test/api/uploads${path}`, { method, headers, ...(body === undefined ? {} : { body }), ...(body instanceof ReadableStream ? { duplex: 'half' } : {}) } as RequestInit), async () => user)

const start = async (user: string, size: number, chunkSize: number): Promise<string> => {
  const response = await call(user, 'POST', '', JSON.stringify({ name: 'a.bin', size, chunkSize }))

  expect(response.status).toBe(201)

  return ((await response.json()) as { uploadId: string }).uploadId
}

afterEach(() => {
  vi.useRealTimers()
})

describe('the reference chunked handler', () => {
  it('only the user who started an upload can read, fill, complete or delete it; anybody else gets the answer of an unknown upload', async () => {
    const id = await start('ada', 4, 2)
    const unknown = await (await call('ada', 'GET', '/nope')).text()

    for (const [method, path, body] of [['GET', ''], ['PUT', '/parts/0', 'xx'], ['POST', '/complete', '{}'], ['DELETE', '']] as const) {
      const response = await call('eve', method, `/${id}${path}`, body)

      expect(response.status, method).toBe(404)
      expect(await response.text(), method).toBe(unknown)
    }
    expect(await (await call('ada', 'GET', `/${id}`)).json()).toEqual({ received: [] })
    for (const n of [0, 1]) expect((await call('ada', 'PUT', `/${id}/parts/${n}`, 'xx')).status).toBe(204)
    expect(await (await call('ada', 'POST', `/${id}/complete`, '{}')).json()).toEqual({ name: 'a.bin', size: 4 })
  })

  it('answers 401 without a signed-in user, on every route', async () => {
    const id = await start('ada', 4, 2)

    for (const [method, path] of [['POST', ''], ['GET', `/${id}`], ['PUT', `/${id}/parts/0`], ['POST', `/${id}/complete`], ['DELETE', `/${id}`]] as const) expect((await call(undefined, method, path)).status, `${method} ${path}`).toBe(401)
    expect((await call('ada', 'DELETE', `/${id}`)).status).toBe(204)
  })

  it('checks the declared size, the chunk size and the number of parts before it stores anything', async () => {
    const before = openUploads()
    const create = async (info: unknown): Promise<number> => (await call('ada', 'POST', '', typeof info === 'string' ? info : JSON.stringify(info))).status

    expect(await create({ name: 'a', size: 100 * MB + 1, chunkSize: MB })).toBe(413)
    for (const size of [-1, 1.5, '4', null, undefined]) expect(await create({ name: 'a', size, chunkSize: 2 }), `size ${size}`).toBe(400)
    for (const chunkSize of [0, -1, 1.5, '2', null, undefined]) expect(await create({ name: 'a', size: 4, chunkSize }), `chunkSize ${chunkSize}`).toBe(400)
    expect(await create({ name: 'a', size: 10_001, chunkSize: 1 })).toBe(400)
    for (const body of ['', 'null', '[]', '{', '"x"', `{"name":"${'a'.repeat(64 * 1024)}","size":1,"chunkSize":1}`]) expect(await create(body), body.slice(0, 20)).toBe(400)
    expect(openUploads()).toBe(before)
    const id = await start('ada', 100 * MB, MB)

    await call('ada', 'DELETE', `/${id}`)
  })

  it('takes a part only with a whole number of this upload, and never more bytes than that part has', async () => {
    const id = await start('ada', 5, 2)

    for (const n of ['3', '-1', '1.5', '1e0', '0x1', 'x', '%20', '']) expect((await call('ada', 'PUT', `/${id}/parts/${n}`, 'x')).status, `part ${n}`).toBe(400)
    expect((await call('ada', 'PUT', `/${id}/parts/0`, 'xxx')).status).toBe(413)
    expect((await call('ada', 'PUT', `/${id}/parts/2`, 'xx')).status).toBe(413)
    expect(await (await call('ada', 'GET', `/${id}`)).json()).toEqual({ received: [] })
    for (const [n, body] of [[0, 'xx'], [1, 'xx'], [2, 'x']] as const) expect((await call('ada', 'PUT', `/${id}/parts/${n}`, body)).status).toBe(204)
    expect(await (await call('ada', 'POST', `/${id}/complete`, '{}')).json()).toEqual({ name: 'a.bin', size: 5 })
  })

  it('stops reading a body that is too long instead of keeping it all in memory', async () => {
    const id = await start('ada', 4, 2)
    let sent = 0
    const endless = new ReadableStream<Uint8Array>({ pull: (c) => { sent++; c.enqueue(new Uint8Array(1024)) } })

    expect((await call('ada', 'PUT', `/${id}/parts/0`, endless)).status).toBe(413)
    expect(sent).toBeLessThan(5)
    await call('ada', 'DELETE', `/${id}`)
  })

  it('drops an upload that receives nothing for an hour; a part keeps it for another hour', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    const id = await start('ada', 4, 2)
    const idle = await start('ada', 4, 2)

    vi.setSystemTime(Date.now() + 59 * 60 * 1000)
    expect((await call('ada', 'PUT', `/${id}/parts/0`, 'xx')).status).toBe(204)
    vi.setSystemTime(Date.now() + 2 * 60 * 1000)
    expect((await call('ada', 'GET', `/${idle}`)).status).toBe(404)
    expect(await (await call('ada', 'GET', `/${id}`)).json()).toEqual({ received: [0] })
    vi.setSystemTime(Date.now() + 60 * 60 * 1000)
    await call('ada', 'GET', '/nope')
    expect(openUploads()).toBe(0)
  })
})
