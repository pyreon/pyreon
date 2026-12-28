import { signal } from '@pyreon/reactivity'

/** Loaded with `lazy()` by the portal probe page, so it can hydrate late. */
export default function PortalLateProbe() {
  const count = signal(0)

  return (
    <button type="button" data-testid="late-count" onClick={() => count.update((n) => n + 1)}>
      late {() => count()}
    </button>
  )
}
