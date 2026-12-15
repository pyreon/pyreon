// @vitest-environment node
//
// #5070: `registerErrorHandler` (`@pyreon/core`) pushed onto one process-wide
// list. Called during a server request (a component that registers a reporter,
// middleware, a loader), every request added a handler that was never removed:
// the list grew for the life of the process, and every later error ran every
// visitor's handler. A registration made during a request is now removed when
// that request ends; one made outside any request (startup) stays.
import { h, registerErrorHandler, reportError } from '@pyreon/core'
import { afterEach, describe, expect, it } from 'vitest'
import { renderToString, runWithRequestContext } from '../index'

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))
const report = (tag: string) => reportError({ component: tag, phase: 'render', error: new Error(tag), timestamp: 0 })

const cleanups: (() => void)[] = []

afterEach(() => {
  for (const c of cleanups.splice(0)) c()
})

describe('registerErrorHandler during a server request (#5070)', () => {
  it('overlapping requests: each registration is live during its request and gone after it', async () => {
    const calls: string[] = []
    const startup = registerErrorHandler((ctx) => calls.push(`startup:${ctx.component}`))
    cleanups.push(startup)

    const Reporter = (props: { id: string }) => {
      registerErrorHandler((ctx) => calls.push(`${props.id}:${ctx.component}`))
      return h('p', null, props.id)
    }
    const during: Record<string, string[]> = {}
    await Promise.all(
      ['a', 'b', 'c'].map((id, i) =>
        runWithRequestContext(async () => {
          await renderToString(h(Reporter, { id }))
          await sleep(10 * (3 - i))
          calls.length = 0
          report(`in-${id}`)
          during[id] = [...calls]
        }),
      ),
    )
    // While a request was in flight its own handler (and the startup one) ran.
    for (const id of ['a', 'b', 'c']) expect(during[id]).toEqual(expect.arrayContaining([`startup:in-${id}`, `${id}:in-${id}`]))

    calls.length = 0
    report('after')
    // Every per-request handler is gone; the startup one stays.
    expect(calls).toEqual(['startup:after'])
  })

  it('100 requests registering a handler leave no handler behind', async () => {
    let perRequest = 0
    for (let i = 0; i < 100; i++) {
      await runWithRequestContext(async () => {
        registerErrorHandler(() => {
          perRequest++
        })
      })
    }
    report('after')
    expect(perRequest).toBe(0)
  })

  it('outside any request a registration stays until unregistered', () => {
    let n = 0
    const off = registerErrorHandler(() => {
      n++
    })
    report('x')
    report('y')
    off()
    report('z')
    expect(n).toBe(2)
  })
})
