import { isClient, signal } from '@pyreon/reactivity'
import { _browserSignal, _lasting } from '@pyreon/reactivity/internal'
import { onHookCleanup } from './lifecycle'

/**
 * Reactive online/offline status.
 * Tracks `navigator.onLine` and updates on connectivity changes.
 *
 * @example
 * ```tsx
 * const online = useOnline()
 * <Show when={!online()} fallback={<App />}>
 *   <OfflineBanner />
 * </Show>
 * ```
 */
export function useOnline(): () => boolean {
  return _lasting(useOnline, null, makeOnline)
}

function makeOnline(): () => boolean {
  const online = _browserSignal(signal(isClient ? navigator.onLine : true), true)

  if (isClient) {
    const setOnline = () => online.set(true)
    const setOffline = () => online.set(false)
    window.addEventListener('online', setOnline)
    window.addEventListener('offline', setOffline)
    onHookCleanup(() => {
      window.removeEventListener('online', setOnline)
      window.removeEventListener('offline', setOffline)
    })
  }

  return online
}
