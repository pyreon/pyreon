import { computed } from '@pyreon/reactivity'
import { _lasting } from '@pyreon/reactivity/internal'
import { useMediaQuery } from './useMediaQuery'

/**
 * Returns the OS color scheme preference as 'light' or 'dark'.
 */
export function useColorScheme(): () => 'light' | 'dark' {
  return _lasting(useColorScheme, null, makeColorScheme)
}

function makeColorScheme(): () => 'light' | 'dark' {
  const prefersDark = useMediaQuery('(prefers-color-scheme: dark)')
  return computed(() => (prefersDark() ? 'dark' : 'light'))
}
