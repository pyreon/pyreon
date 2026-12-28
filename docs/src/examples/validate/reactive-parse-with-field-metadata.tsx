import { signal } from '@pyreon/reactivity'
import { getMeta, parseReactive, withField } from '@pyreon/validate'
import { z } from 'zod'

const emailSchema = withField(z.email('This is not an email address.'), {
  label: 'Email address',
  placeholder: 'you@example.com',
  hint: 'We send you one message.',
})

/**
 * The label, the placeholder and the hint come from the schema: `withField` stores them and
 * `getMeta` reads them. `parseReactive` checks the text again each time it changes.
 */
export default function ReactiveParseWithFieldMetadata() {
  const email = signal('')
  const result = parseReactive(emailSchema, email)
  const field = getMeta(emailSchema)

  const message = () => {
    if (!email()) return field?.hint
    return result().issues?.[0]?.message ?? 'This address is fine.'
  }

  return (
    <div class="col">
      <label class="col" style={{ gap: '4px', maxWidth: '320px' }}>
        {field?.label}
        <input
          type="email"
          placeholder={field?.placeholder}
          aria-describedby="docs-email-message"
          value={email()}
          onInput={(e) => email.set(e.currentTarget.value)}
        />
      </label>
      <div id="docs-email-message" class="muted">
        {message()}
      </div>
    </div>
  )
}
