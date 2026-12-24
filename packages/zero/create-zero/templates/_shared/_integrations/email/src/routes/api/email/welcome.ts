import type { ApiContext } from '@pyreon/zero/api-routes'

/**
 * GET /api/email/welcome?to=you@example.com: sends yourself the welcome email.
 *
 * DEVELOPMENT ONLY. A production build answers 404 and compiles the rest away.
 * In production, send the email from the server code that needs it (after
 * sign-up, for example), to the address of the account it belongs to:
 *
 *   await sendEmail({ to: user.email, subject: 'Welcome', template: WelcomeEmail,
 *     data: { name: user.name, appUrl: appUrl() } })
 */
export async function GET(ctx: ApiContext) {
  if (process.env.NODE_ENV === 'production') return new Response('Not found', { status: 404 })

  const to = ctx.url.searchParams.get('to')
  if (!to) return Response.json({ error: 'Missing ?to=' }, { status: 400 })

  const { default: WelcomeEmail } = await import('../../../emails/welcome')
  const { appUrl, sendEmail } = await import('../../../lib/email.server')
  const result = await sendEmail({
    to,
    subject: 'Welcome',
    template: WelcomeEmail,
    data: { name: 'friend', appUrl: appUrl() },
  })

  return Response.json(result, { status: 'error' in result ? 502 : 200 })
}
