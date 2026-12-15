// @vitest-environment node
//
// The request seams the renderer publishes for client-safe packages and for
// server entries (#5068, #5069, #5070): the current request (and its
// per-visitor mark), the request identity shared by all frames of one
// request, and loading a module outside the request.
import { h } from '@pyreon/core'
import { describe, expect, it, vi } from 'vitest'
import { renderToString, runWithRequestContext } from '../index'
import {
  _currentRequest,
  _loadOutsideRequest,
  _openHandlerScope,
  _requestPerVisitor,
} from '../internal'

type Group = { onEnd(fn: () => void): void }

const g = globalThis as {
  __PYREON_CURRENT_REQUEST__?: () => Request | undefined
  __PYREON_REQUEST_GROUP__?: () => Group | undefined
  __PYREON_LOAD_OUTSIDE_REQUEST__?: <T>(load: () => Promise<T>) => Promise<T>
}

const req = (id: string) => new Request(`http://x/${id}`)

describe('current request', () => {
  it('is undefined outside a request and the request inside one', async () => {
    expect(_currentRequest()).toBeUndefined()
    expect(g.__PYREON_CURRENT_REQUEST__!()).toBeUndefined()
    const r = req('a')
    const seen = await runWithRequestContext(async () => _currentRequest(), { request: r })
    expect(seen).toBe(r)
  })

  it('a render frame with no request has none, and reading it does not mark', async () => {
    const out = await runWithRequestContext(async () => [_currentRequest(), _requestPerVisitor()])
    expect(out).toEqual([undefined, false])
  })

  it('read in a render frame marks the request per-visitor; read in a handler frame does not', async () => {
    const r = req('b')
    const scope = _openHandlerScope(r)
    const inHandler = scope.run(() => [_currentRequest() === r, _requestPerVisitor()])
    expect(inHandler).toEqual([true, false])
    const inRender = await scope.run(() => runWithRequestContext(async () => [_currentRequest() === r, _requestPerVisitor()]))
    expect(inRender).toEqual([true, true])
    expect(scope.perVisitor).toBe(true)
    scope.release()
  })
})

describe('request identity across frames', () => {
  it('is undefined outside a request, and the same object in the handler frame and every render inside it', async () => {
    expect(g.__PYREON_REQUEST_GROUP__!()).toBeUndefined()
    const scope = _openHandlerScope(req('c'))
    const fromHandler = scope.run(() => g.__PYREON_REQUEST_GROUP__!())
    const fromRender = await scope.run(() => runWithRequestContext(async () => g.__PYREON_REQUEST_GROUP__!()))
    const nested = await scope.run(() =>
      runWithRequestContext(async () => {
        let inner: Group | undefined
        await renderToString(
          h(() => {
            inner = g.__PYREON_REQUEST_GROUP__!()
            return null
          }, null),
        )

        return inner
      }),
    )
    expect(fromHandler).toBeDefined()
    expect(fromRender).toBe(fromHandler)
    expect(nested).toBe(fromHandler)
    // Another request has another identity.
    const other = await runWithRequestContext(async () => g.__PYREON_REQUEST_GROUP__!())
    expect(other).not.toBe(fromHandler)
    scope.release()
  })

  it('onEnd runs when the LAST frame ends, and at once after that', async () => {
    const ended: string[] = []
    const scope = _openHandlerScope(req('d'))
    const group = scope.run(() => g.__PYREON_REQUEST_GROUP__!())!
    group.onEnd(() => ended.push('first'))
    // A render still running holds the request after the handler released it.
    let finishRender!: () => void
    const rendering = scope.run(() =>
      runWithRequestContext(
        () =>
          new Promise<void>((r) => {
            finishRender = r
          }),
      ),
    )
    scope.release()
    expect(ended).toEqual([])
    finishRender()
    await rendering
    expect(ended).toEqual(['first'])
    group.onEnd(() => ended.push('late'))
    expect(ended).toEqual(['first', 'late'])
  })

  it('a throwing end callback is reported and does not stop the others', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    const ran: string[] = []
    await runWithRequestContext(async () => {
      const group = g.__PYREON_REQUEST_GROUP__!()!
      group.onEnd(() => {
        throw new Error('boom')
      })
      group.onEnd(() => ran.push('second'))
    })
    expect(ran).toEqual(['second'])
    expect(String(error.mock.calls[0]?.[0])).toContain('[Pyreon SSR] A request-end callback threw')
    error.mockRestore()
  })
})

describe('loading outside the request', () => {
  it('runs the load with no request active and resumes the caller in its request', async () => {
    const r = req('e')
    const out = await runWithRequestContext(async () => {
      const during = await _loadOutsideRequest(async () => _currentRequest())
      const viaGlobal = await g.__PYREON_LOAD_OUTSIDE_REQUEST__!(async () => g.__PYREON_REQUEST_GROUP__!())
      return [during, viaGlobal, _currentRequest() === r]
    }, { request: r })
    expect(out).toEqual([undefined, undefined, true])
  })
})
