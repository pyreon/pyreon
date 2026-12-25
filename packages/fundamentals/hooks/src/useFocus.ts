import { signal } from '@pyreon/reactivity'
import { _lasting } from '@pyreon/reactivity/internal'

export interface UseFocusResult {
  focused: () => boolean
  props: {
    onFocus: () => void
    onBlur: () => void
  }
}

/**
 * Track focus state reactively.
 */
export function useFocus(): UseFocusResult {
  return _lasting(useFocus, null, makeFocus)
}

function makeFocus(): UseFocusResult {
  const focused = signal(false)

  return {
    focused,
    props: {
      onFocus: () => focused.set(true),
      onBlur: () => focused.set(false),
    },
  }
}
