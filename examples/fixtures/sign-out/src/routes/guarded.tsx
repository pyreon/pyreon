import { onMount } from '@pyreon/core'
import { resetScope, signal } from '@pyreon/reactivity'

const who = signal('')
let asked = false

/** Asks once per document who is there, and signs out when the server says nobody is. */
async function ask(): Promise<void> {
  if (asked) return
  asked = true
  const answer = await fetch('/api/me?part=guard')
  if (answer.status === 401) await resetScope('user')
  who.set(answer.ok ? await answer.text() : 'nobody')
}

export default function GuardedPage() {
  onMount(() => void ask())

  return <main data-testid="guarded-page">{who()}</main>
}
