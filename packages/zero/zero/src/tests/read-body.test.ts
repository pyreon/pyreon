import { describe, expect, it } from 'vitest'
import { readBodyWithin } from '../read-body'

const LIMIT = 16

/** A POST whose body is `source`, taken one chunk at a time. */
const post = (source: UnderlyingDefaultSource<Uint8Array>): Request =>
  new Request('https://x.test/', {
    method: 'POST',
    body: new ReadableStream(source, { highWaterMark: 0 }),
    duplex: 'half',
  } as RequestInit)

const chunk = (bytes: number): Uint8Array => new Uint8Array(bytes).fill(120)

describe('readBodyWithin', () => {
  it('joins the chunks of a body up to the limit', async () => {
    let sent = 0
    const req = post({ pull: (c) => (sent++ < 2 ? c.enqueue(chunk(8)) : c.close()) })
    expect(await readBodyWithin(req, LIMIT)).toEqual(chunk(16))
    expect(await readBodyWithin(new Request('https://x.test/'), LIMIT)).toEqual(new Uint8Array(0))
  })

  it.each([
    ['never settles', () => new Promise<void>(() => {})],
    ['rejects', () => Promise.reject(new Error('cancel failed'))],
    ['throws', () => {
      throw new Error('cancel failed')
    }],
  ])('answers for a body over the limit whose cancel %s', async (_name, onCancel) => {
    let cancelled = 0
    const req = post({
      pull: (c) => c.enqueue(chunk(LIMIT + 1)),
      cancel: () => {
        cancelled++

        return onCancel()
      },
    })
    const answer = await Promise.race([
      readBodyWithin(req, LIMIT),
      new Promise((resolve) => setTimeout(resolve, 1000, 'no answer')),
    ])
    expect(answer).toBeNull()
    expect(cancelled).toBe(1)
    // A rejection nobody handles would fail the run.
    await new Promise((resolve) => setTimeout(resolve, 0))
  })

  it('passes a read error on and leaves the body unlocked', async () => {
    const req = post({
      pull() {
        throw new Error('connection lost')
      },
    })
    await expect(readBodyWithin(req, LIMIT)).rejects.toThrow('connection lost')
    expect(req.body?.locked).toBe(false)
  })
})
