import { signal } from '@pyreon/reactivity'
import { _lasting } from '@pyreon/reactivity/internal'

export interface UseToggleResult {
  value: () => boolean
  toggle: () => void
  setTrue: () => void
  setFalse: () => void
}

/**
 * Simple boolean toggle.
 */
export function useToggle(initial = false): UseToggleResult {
  return _lasting(useToggle, null, () => makeToggle(initial))
}

function makeToggle(initial: boolean): UseToggleResult {
  const value = signal(initial)

  return {
    value,
    toggle: () => value.update((v) => !v),
    setTrue: () => value.set(true),
    setFalse: () => value.set(false),
  }
}
