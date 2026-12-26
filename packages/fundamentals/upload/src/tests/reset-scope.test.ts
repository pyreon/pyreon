// @vitest-environment happy-dom
/** `resetScope('user')`: the uploads stop, the files go, and no saved state is offered to the next user. */
import { resetScope } from '@pyreon/reactivity'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createResumeStore } from '../resume'
import type { Transport } from '../types'
import { createUploader } from '../uploader'

const file = (name: string): File => new File(['data'], name, { lastModified: 1 })
const viewOf = (f: File) => ({ name: f.name, size: f.size, type: f.type, file: f })

/** Uploads that answer when told to, whatever the signal says. */
function slow() {
  const sent: { name: string; signal: AbortSignal; answer: (value: unknown) => void }[] = []
  const transport: Transport = {
    upload: (item, ctx) => new Promise((answer) => sent.push({ name: item.name, signal: ctx.signal, answer })),
  }

  return { sent, transport }
}

afterEach(async () => {
  vi.restoreAllMocks()
  await resetScope('test')
  localStorage.clear()
})

describe('the queue', () => {
  it('stops what runs, starts nothing that waited, and runs no callback', async () => {
    const { sent, transport } = slow()
    const revoke = vi.spyOn(URL, 'revokeObjectURL')
    const called = vi.fn()
    const uploader = createUploader({ transport, concurrency: 1, preview: true, onDone: called, onError: called, onAllDone: called })
    uploader.add([new File(['x'], 'ada.png', { type: 'image/png' }), file('b'), file('c')])
    await resetScope('user')
    expect(uploader.files()).toEqual([])
    expect(sent.map((s) => [s.name, s.signal.aborted])).toEqual([['ada.png', true]])
    expect(revoke).toHaveBeenCalledTimes(1)
    sent[0]!.answer('late')
    await Promise.resolve()
    uploader.cancel()
    expect(called).not.toHaveBeenCalled()
    expect(uploader.status()).toBe('idle')

    uploader.add([file('bob')])
    sent[1]!.answer('ok')
    await vi.waitFor(() => expect(uploader.status()).toBe('done'))
    expect(called).toHaveBeenCalledTimes(2)
    uploader.dispose()
  })

  it('stops them when the app kept only a part of the uploader', async () => {
    const { sent, transport } = slow()
    const files = (() => {
      const uploader = createUploader({ transport })
      uploader.add([file('ada')])

      return uploader.files
    })()
    await new Promise((r) => setTimeout(r))
    globalThis.gc!()
    await resetScope('user')
    expect(files()).toEqual([])
    expect(sent[0]!.signal.aborted).toBe(true)
  })

  it('clear() starts nothing that waited either', () => {
    const { sent, transport } = slow()
    const uploader = createUploader({ transport, concurrency: 1 })
    uploader.add([file('a'), file('b')])
    uploader.clear()
    expect(sent.map((s) => s.name)).toEqual(['a'])
    uploader.dispose()
  })
})

describe('the resume state', () => {
  it('an earlier page saved is deleted at the sign-out', async () => {
    createResumeStore(localStorage).save(viewOf(file('ada.mp4')), { part: 3 })
    expect(createResumeStore(localStorage).load(viewOf(file('ada.mp4')))).toEqual({ part: 3 })
    await resetScope('user')
    expect(JSON.stringify(localStorage)).not.toContain('part')
  })

  it("in a storage of the app's own is not loaded for the next user", async () => {
    const map = new Map<string, string>()
    const store = createResumeStore({ getItem: (k) => map.get(k) ?? null, setItem: (k, v) => void map.set(k, v), removeItem: (k) => void map.delete(k) })
    store.save(viewOf(file('ada.mp4')), { part: 3 })
    await resetScope('user')
    expect(store.load(viewOf(file('ada.mp4')))).toBeUndefined()
    expect(map.size).toBe(0)
  })

  it('is not saved after another tab signed the user out', async () => {
    const store = createResumeStore(localStorage)
    await resetScope('user')
    localStorage.setItem('pyreon:reset', 'another tab')
    store.save(viewOf(file('ada.mp4')), { part: 3 })
    expect(JSON.stringify(localStorage)).not.toContain('part')
  })
})
