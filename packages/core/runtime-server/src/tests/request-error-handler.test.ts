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
const reportX = (tag: string) => reportError({ component: tag, phase: 'render', error: new Error(tag), timestamp: 0 })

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
          reportX(`in-${id}`)
          during[id] = [...calls]
        }),
      ),
    )
    // While a request was in flight its own handler (and the startup one) ran.
    // While a request was in flight its own handler (and the startup one) ran,
    // and no other request's handler did.
    for (const id of ['a', 'b', 'c']) expect(during[id]!.sort()).toEqual([`${id}:in-${id}`, `startup:in-${id}`])

    calls.length = 0
    reportX('after')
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
    reportX('after')
    expect(perRequest).toBe(0)
  })

  it('the same function registered at startup and during a request: the request ending removes only its own registration', async () => {
    const calls: string[] = []
    const report = (ctx: { component: string }) => calls.push(ctx.component)
    cleanups.push(registerErrorHandler(report))
    await runWithRequestContext(async () => {
      registerErrorHandler(report)
    })
    reportX('after')
    expect(calls).toEqual(['after'])
  })

  it('a registration made after its request ended is removed at once', async () => {
    let n = 0
    let late: Promise<void> | undefined
    await runWithRequestContext(async () => {
      late = sleep(5).then(() => {
        registerErrorHandler(() => {
          n++
        })
      })
    })
    await late
    reportX('late')
    expect(n).toBe(0)
  })

  it('outside any request a registration stays until unregistered', () => {
    let n = 0
    const off = registerErrorHandler(() => {
      n++
    })
    reportX('x')
    reportX('y')
    off()
    reportX('z')
    expect(n).toBe(2)
  })
})
