import type { ComponentFn, Props } from '@pyreon/core'
import { render } from '@pyreon/document'
import { extractDocNode } from '@pyreon/document-primitives'
import { Resend } from 'resend'

const FROM = process.env.EMAIL_FROM || 'noreply@example.com'

const NO_API_KEY =
  'RESEND_API_KEY is not set. In development, copy .env.example to .env.local, fill it in and ' +
  'restart the dev server. For a deployed app, set it on your host.'

/**
 * The app's public address, for links in emails. It comes from `APP_URL`, not
 * from the request being answered, so every email links to the same place.
 */
export function appUrl(): string {
  if (process.env.APP_URL) return process.env.APP_URL
  if (process.env.NODE_ENV !== 'production') return 'http://localhost:3000'

  throw new Error(
    'APP_URL is not set. Set it to the public address of the app, for example https://app.example.com.',
  )
}

/**
 * Send an email rendered from a Pyreon `@pyreon/document-primitives`
 * template. The same template renders in the browser preview AND exports
 * to email HTML — that is the headline Pyreon angle: one component tree,
 * many output formats.
 *
 * It does not throw when the email cannot be sent: look at `error`.
 */
export async function sendEmail<TProps extends Props>(opts: {
  to: string | string[]
  subject: string
  template: ComponentFn<TProps>
  data: TProps
}): Promise<{ id: string } | { error: string }> {
  const apiKey = process.env.RESEND_API_KEY
  if (!apiKey) return { error: NO_API_KEY }

  const node = extractDocNode(() => opts.template(opts.data))
  const html = (await render(node, 'email')) as string

  const { data, error } = await new Resend(apiKey).emails.send({
    from: FROM,
    to: opts.to,
    subject: opts.subject,
    html,
  })

  if (error) return { error: error.message }

  return { id: data?.id ?? 'unknown' }
}
