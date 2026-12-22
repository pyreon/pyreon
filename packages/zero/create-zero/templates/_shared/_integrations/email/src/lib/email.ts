import type { ComponentFn, Props } from '@pyreon/core'
import { render } from '@pyreon/document'
import { extractDocNode } from '@pyreon/document-primitives'
import { Resend } from 'resend'

const resend = new Resend(process.env.RESEND_API_KEY)
const FROM = process.env.EMAIL_FROM || 'noreply@example.com'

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
 */
export async function sendEmail<TProps extends Props>(opts: {
  to: string | string[]
  subject: string
  template: ComponentFn<TProps>
  data: TProps
}): Promise<{ id: string } | { error: string }> {
  const node = extractDocNode(() => opts.template(opts.data))
  const html = (await render(node, 'email')) as string

  const { data, error } = await resend.emails.send({
    from: FROM,
    to: opts.to,
    subject: opts.subject,
    html,
  })

  if (error) return { error: error.message }

  return { id: data?.id ?? 'unknown' }
}
