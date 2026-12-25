/**
 * What a page said while a check had it open. A wait that times out only names
 * the selector; the reason is in the errors of the page, in a request that
 * failed, or in a document that is no page at all.
 */
import type { Page, Response } from 'playwright'

/** As much of the document as shows whether it is one. */
const START = 200

export interface PageLog {
  /** Errors the page did not catch. */
  errors: string[]
  /** Everything it said, and how `document` starts, for the message of a failed check. */
  describe(document: Response | null): Promise<string>
}

export function watchPage(page: Pick<Page, 'on'>): PageLog {
  const errors: string[] = []
  const said: string[] = []
  page.on('pageerror', (error) => {
    errors.push(String(error))
    said.push(`page error: ${error}`)
  })
  page.on('console', (message) => {
    if (message.type() === 'error') said.push(`console error: ${message.text()}`)
  })
  page.on('requestfailed', (request) => said.push(`request failed: ${request.url()} ${request.failure()?.errorText ?? ''}`))
  page.on('response', (response) => {
    if (response.status() >= 400) said.push(`HTTP ${response.status()}: ${response.url()}`)
  })

  return {
    errors,
    async describe(document) {
      const text = (await document?.text().catch((error: unknown) => `cannot be read: ${error}`)) ?? 'no answer'

      return [...said, `the document starts with: ${JSON.stringify(text.slice(0, START))}`].join('\n')
    },
  }
}
