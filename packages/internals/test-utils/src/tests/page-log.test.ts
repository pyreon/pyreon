/** `scripts/page-log.ts`: a check that waited in vain says what the page said. */
import { EventEmitter } from 'node:events'
import { describe, expect, it } from 'vitest'
import { watchPage } from '../../../../../scripts/page-log'

const answer = (text: string) => ({ text: async () => text }) as never

describe('watchPage', () => {
  it('tells the errors, the failed requests and how the document starts', async () => {
    const page = new EventEmitter()
    const log = watchPage(page as never)
    page.emit('pageerror', new TypeError('x is not a function'))
    page.emit('console', { type: () => 'error', text: () => 'no route' })
    page.emit('console', { type: () => 'info', text: () => 'hello' })
    page.emit('requestfailed', { url: () => '/a.js', failure: () => ({ errorText: 'net::ERR_ABORTED' }) })
    page.emit('response', { status: () => 404, url: () => '/b.js' })
    page.emit('response', { status: () => 200, url: () => '/c.js' })
    expect(log.errors).toEqual(['TypeError: x is not a function'])
    expect((await log.describe(answer(`60,33,${'1,'.repeat(300)}`))).split('\n')).toEqual([
      'page error: TypeError: x is not a function',
      'console error: no route',
      'request failed: /a.js net::ERR_ABORTED',
      'HTTP 404: /b.js',
      `the document starts with: ${JSON.stringify(`60,33,${'1,'.repeat(97)}`)}`,
    ])
  })

  it('a page without an answer says so', async () => {
    expect(await watchPage(new EventEmitter() as never).describe(null)).toBe('the document starts with: "no answer"')
  })
})
