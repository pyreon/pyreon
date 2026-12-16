/**
 * A gate in front of a server action that redirects to a sign-in page on
 * ANOTHER origin (Auth0, Okta), in real Chromium (#5136 review). A browser
 * `fetch` cannot follow that redirect (CORS: "Failed to fetch"), so before
 * the gate phase translated it the call just failed and the visitor stayed
 * put. Now the server answers a document-load redirect envelope and the page
 * goes to the sign-in page, with `next=` naming the page the visitor was on
 * (never `/_zero/actions/…`), and the action never runs.
 */
import { commands } from 'vitest/browser'
import { describe, expect, it } from 'vitest'

declare module 'vitest/browser' {
  interface BrowserCommands {
    signInAcrossOrigins: () => Promise<{ direct: string; submission: string; ran: string; idp: string }>
  }
}

describe('a cross-origin sign-in gate in front of an action', () => {
  it('sends the direct call and useSubmission to the sign-in page, next= naming the page', async () => {
    const result = await commands.signInAcrossOrigins()
    const expected = `${result.idp}/authorize?next=%2Fdashboard`
    expect(result.direct).toBe(expected)
    expect(result.submission).toBe(expected)
    expect(result.ran).toBe('0')
  }, 30_000)
})
