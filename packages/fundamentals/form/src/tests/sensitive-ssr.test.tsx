// @vitest-environment node
/**
 * `registerSensitive` (`@pyreon/form/sensitive`) never renders its value on the
 * server: whatever the field holds (a password typed before a failed post, a
 * value set by the app), the server HTML carries no `value` for it. A plain
 * field still renders its value, so the omission is the binding's doing, not
 * SSR's.
 *
 * Bisect: return `{ ...bound, type, value }` on the server too (drop the
 * `isServer ?` branch in sensitive.ts) and the assertions fail with the secret
 * in the HTML.
 */
import { h } from '@pyreon/core'
import { renderToString } from '@pyreon/runtime-server'
import { describe, expect, it } from 'vitest'
import { useForm } from '../index'
import { registerSensitive } from '../sensitive'

const SECRET = 'hunter2-<script>'

function Login() {
  const form = useForm({
    initialValues: { email: 'ada@example.com', password: SECRET, apiKey: SECRET },
    onSubmit: () => {},
  })

  return (
    <form>
      <input {...form.register('email')} />
      <input {...registerSensitive(form, 'password')} />
      <input {...registerSensitive(form, 'apiKey', { type: 'text' })} />
    </form>
  )
}

describe('registerSensitive on the server', () => {
  it('renders no value for password or sensitive fields, and keeps the plain one', async () => {
    const html = await renderToString(h(Login, null))
    expect(html).toContain('value="ada@example.com"')
    expect(html).not.toContain('hunter2')
    expect(html).toMatch(/<input[^>]*name="password"[^>]*>/)
    expect(html).toMatch(/<input[^>]*type="password"[^>]*name="password"|<input[^>]*name="password"[^>]*type="password"/)
    expect(html).toMatch(/<input[^>]*name="apiKey"[^>]*>/)
    expect(html).toMatch(/<input[^>]*type="text"[^>]*name="apiKey"|<input[^>]*name="apiKey"[^>]*type="text"/)
  })
})
