/** Compiled by the real transform, for `update-errors-one-boundary.browser.test.tsx`: a part with two computeds that fail. */
import { ErrorBoundary } from '@pyreon/core'
import { computed, signal } from '@pyreon/reactivity'

export interface User {
  name: string
  age: number
}

export const user = signal<User | null>(null)
export const isOpen = signal(false)

function Profile() {
  const name = computed(() => user()!.name)
  const age = computed(() => user()!.age)

  return (
    <section>
      <h2 title={name()}>{name()}</h2>
      <p>{age()}</p>
    </section>
  )
}

export function Page() {
  return (
    <ErrorBoundary fallback={() => <strong>The page failed</strong>}>
      <nav>
        <button onClick={() => isOpen.set(!isOpen())}>Profile</button>
      </nav>
      <ErrorBoundary
        fallback={(_, reset) => (
          <p role="alert">
            No profile <button onClick={reset}>Try again</button>
          </p>
        )}
      >
        {() => (isOpen() ? <Profile /> : null)}
      </ErrorBoundary>
    </ErrorBoundary>
  )
}
