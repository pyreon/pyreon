import { computed, signal } from '@pyreon/reactivity'

/**
 * Type a name. `fullName` follows both signals, and `greeting` follows `fullName`.
 * You never set a computed value yourself.
 */
export default function ComputedDerivedValues() {
  const firstName = signal('Ada')
  const lastName = signal('Lovelace')
  const fullName = computed(() => `${firstName()} ${lastName()}`.trim())
  const greeting = computed(() => `Hello, ${fullName() || 'stranger'}!`)

  return (
    <div class="col">
      <div class="row">
        <label class="col" style={{ gap: '4px' }}>
          First name
          <input value={firstName()} onInput={(e) => firstName.set(e.currentTarget.value)} />
        </label>
        <label class="col" style={{ gap: '4px' }}>
          Last name
          <input value={lastName()} onInput={(e) => lastName.set(e.currentTarget.value)} />
        </label>
      </div>
      <div class="card">
        <div>Full name: {fullName()}</div>
        <strong>{greeting()}</strong>
      </div>
    </div>
  )
}
