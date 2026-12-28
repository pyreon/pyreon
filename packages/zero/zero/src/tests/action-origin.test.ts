/**
 * Which posts an action answers (#5349): only those the browser, or the
 * request itself, says came from the app's own pages. One rule
 * (`checkActionOrigin`) for both ways to reach an action.
 */
import { h } from '@pyreon/core'
import type { RouteRecord } from '@pyreon/router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { CreateActionMiddlewareOptions } from '../actions'
import { createServer } from '../entry-server'
import { _defineActionWithId, _resetActions } from '../internal'

const OWN = 'https://app.example'
const PARTNER = 'https://partner.example'
const ID = 'action_origin'
const FORM = 'application/x-www-form-urlencoded'

const routes: RouteRecord[] = [{ path: '/', component: () => h('p', null, 'page') }]

let ran = 0
let warn: ReturnType<typeof vi.spyOn>

beforeEach(() => {
  ran = 0
  warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
  _defineActionWithId(ID, async () => {
    ran++

    return 'ran'
  })
})

afterEach(() => {
  warn.mockRestore()
  vi.unstubAllEnvs()
  _resetActions()
})

/** The two ways to reach an action: its own endpoint and a post to a page. */
const TARGETS = [
  ['the action endpoint', `/_zero/actions/${ID}`],
  ['a page', `/?_action=${ID}`],
] as const

async function post(target: string, headers: Record<string, string>, actions?: CreateActionMiddlewareOptions, body = 'a=1') {
  // Bytes: a string body would give the request a content type of its own.
  const init = { method: 'POST', headers, body: new TextEncoder().encode(body) }
  const res = await createServer({ routes, ...(actions && { actions }) })(new Request(`${OWN}${target}`, init))

  return { status: res.status, text: await res.text(), ran }
}

describe.each(TARGETS)('a form post to %s', (_name, target) => {
  const accepted: Array<[string, Record<string, string>]> = [
    ['Sec-Fetch-Site: same-origin', { 'sec-fetch-site': 'same-origin' }],
    // Behind a proxy that ends TLS the server sees another scheme than the browser.
    ['Sec-Fetch-Site: same-origin, whatever Origin the server compares', { 'sec-fetch-site': 'same-origin', origin: 'http://app.example' }],
    ['Sec-Fetch-Site: none', { 'sec-fetch-site': 'none' }],
    ['the app’s own Origin', { origin: OWN }],
    ['the app’s own Referer', { referer: `${OWN}/new` }],
    ['cross-site from an origin in corsOrigins', { 'sec-fetch-site': 'cross-site', origin: PARTNER }],
    ['same-site from an origin in corsOrigins', { 'sec-fetch-site': 'same-site', origin: PARTNER }],
    ['a value of Sec-Fetch-Site nobody knows, with the app’s own Origin', { 'sec-fetch-site': 'later', origin: OWN }],
  ]
  it.each(accepted)('is accepted with %s', async (_label, headers) => {
    expect(await post(target, { 'content-type': FORM, ...headers }, { corsOrigins: [PARTNER] })).toMatchObject({ status: 200, ran: 1 })
    expect(warn).not.toHaveBeenCalled()
  })

  const refused: Array<[string, Record<string, string>]> = [
    ['cross-site', { 'sec-fetch-site': 'cross-site' }],
    ['cross-site from an origin that is not listed', { 'sec-fetch-site': 'cross-site', origin: 'https://other.example' }],
    ['same-site from an origin that is not listed', { 'sec-fetch-site': 'same-site', origin: 'https://blog.app.example' }],
    ['another Origin and no Sec-Fetch-Site', { origin: 'https://other.example' }],
    ['the Origin of a sandboxed frame', { origin: 'null' }],
    ['a value of Sec-Fetch-Site nobody knows, and no Origin', { 'sec-fetch-site': 'later' }],
  ]
  it.each(refused)('is refused: %s', async (_label, headers) => {
    expect(await post(target, { 'content-type': FORM, ...headers }, { corsOrigins: [PARTNER] })).toMatchObject({ status: 403, ran: 0 })
  })

  it.each([
    ['urlencoded', FORM],
    ['multipart', 'multipart/form-data; boundary=x'],
    ['plain text', 'text/plain;charset=UTF-8'],
    ['text that claims to be JSON', 'text/plain; application/json'],
    ['another letter case', 'Text/Plain'],
    ['no content type', undefined],
  ])('is refused when it names no origin at all: %s', async (_label, type) => {
    const answer = await post(target, type === undefined ? {} : { 'content-type': type })
    expect(answer).toMatchObject({ status: 403, ran: 0 })
    expect(answer.text).toContain('names no origin')
  })

  it('is accepted without an origin when the app says so', async () => {
    expect(await post(target, { 'content-type': FORM }, { allowMissingOrigin: true })).toMatchObject({ status: 200, ran: 1 })
    expect(warn).not.toHaveBeenCalled()
  })

  it('allowMissingOrigin accepts nothing that names another origin', async () => {
    const options = { allowMissingOrigin: true }
    expect(await post(target, { 'content-type': FORM, origin: 'https://other.example' }, options)).toMatchObject({ status: 403, ran: 0 })
    expect(await post(target, { 'content-type': FORM, 'sec-fetch-site': 'cross-site' }, options)).toMatchObject({ status: 403, ran: 0 })
  })

  it('says in development which headers are missing and what to do; not in production', async () => {
    await post(target, { 'content-type': FORM })
    expect(warn).toHaveBeenCalledTimes(1)
    expect(warn.mock.calls[0]![0]).toMatch(/^\[Pyreon\] refused a form post to .*`Sec-Fetch-Site`, `Origin` or `Referer`.*allowMissingOrigin: true/)
    vi.stubEnv('NODE_ENV', 'production')
    await post(target, { 'content-type': FORM })
    expect(warn).toHaveBeenCalledTimes(1)
  })
})

describe('a JSON call that names no origin', () => {
  it('is accepted: a page elsewhere cannot send one without asking first', async () => {
    const headers = { 'content-type': 'application/json' }
    expect(await post(TARGETS[0][1], headers, undefined, '{}')).toMatchObject({ status: 200, ran: 1 })
    expect(await post(TARGETS[0][1], { ...headers, 'sec-fetch-site': 'cross-site' }, undefined, '{}')).toMatchObject({ status: 403 })
  })
})
