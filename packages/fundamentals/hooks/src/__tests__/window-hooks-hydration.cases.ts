/**
 * One small page per hook that takes its first value from the browser.
 * `html` is what the server sends for it: `window-hooks-hydration.node.test.ts`
 * renders each page on a real server and compares, and
 * `window-hooks-hydration.browser.test.ts` hydrates that HTML in Chromium.
 */
import { type ComponentFn, h } from '@pyreon/core'
import { useAppState } from '../useAppState'
import { useAudioRecorder } from '../useAudioRecorder'
import { useBiometrics } from '../useBiometrics'
import { useBluetooth } from '../useBluetooth'
import { useBreakpoint } from '../useBreakpoint'
import { useCamera } from '../useCamera'
import { useDeviceInfo } from '../useDeviceInfo'
import { useDeviceMotion } from '../useDeviceMotion'
import { useDocumentVisibility } from '../useDocumentVisibility'
import { useFilePicker } from '../useFilePicker'
import { useImagePicker } from '../useImagePicker'
import { useOnline } from '../useOnline'
import { useSafeArea } from '../useSafeArea'
import { useScreenOrientation } from '../useScreenOrientation'
import { useShare } from '../useShare'
import { useSpeech } from '../useSpeech'
import { useWakeLock } from '../useWakeLock'
import { useWindowResize } from '../useWindowResize'
import { useWindowScroll } from '../useWindowScroll'

export interface HookPage {
  /** What the page shows, read once: call it in the component's setup. */
  use: () => () => string
  /** The text the server sends. */
  server: string
}

const yesOrNo = (ask: () => boolean) => () => (ask() ? 'yes' : 'no')

export const PAGES: Record<string, HookPage> = {
  useWindowResize: {
    use: () => {
      const size = useWindowResize()

      return () => `${size().width} x ${size().height}`
    },
    server: '0 x 0',
  },
  useBreakpoint: { use: () => useBreakpoint({ small: 0, large: 200 }), server: 'small' },
  useWindowScroll: {
    use: () => {
      const { position } = useWindowScroll()

      return () => `scrolled ${position().y}`
    },
    server: 'scrolled 0',
  },
  useOnline: {
    use: () => {
      const online = useOnline()

      return () => (online() ? 'online' : 'offline')
    },
    server: 'online',
  },
  useDocumentVisibility: { use: () => useDocumentVisibility(), server: 'visible' },
  useAppState: { use: () => useAppState(), server: 'active' },
  useScreenOrientation: { use: () => useScreenOrientation().type, server: 'portrait' },
  useSafeArea: {
    use: () => {
      const insets = useSafeArea()

      return () => `top ${insets().top}`
    },
    server: 'top 0',
  },
  useDeviceInfo: {
    use: () => {
      const { screen } = useDeviceInfo()

      return () => `${screen().width} at ${screen().scale}`
    },
    server: '0 at 1',
  },
  // What the browser can do. A server can do none of it.
  'useAudioRecorder().supported': { use: () => yesOrNo(useAudioRecorder().supported), server: 'no' },
  'useBiometrics().supported': { use: () => yesOrNo(useBiometrics().supported), server: 'no' },
  'useBluetooth().supported': { use: () => yesOrNo(useBluetooth().supported), server: 'no' },
  'useCamera().supported': { use: () => yesOrNo(useCamera().supported), server: 'no' },
  'useDeviceMotion().supported': { use: () => yesOrNo(useDeviceMotion().supported), server: 'no' },
  'useFilePicker().supported': { use: () => yesOrNo(useFilePicker().supported), server: 'no' },
  'useImagePicker().supported': { use: () => yesOrNo(useImagePicker().supported), server: 'no' },
  'useShare().canShare': { use: () => yesOrNo(useShare().canShare), server: 'no' },
  'useSpeech().supported': { use: () => yesOrNo(useSpeech().supported), server: 'no' },
  'useWakeLock().supported': { use: () => yesOrNo(useWakeLock().supported), server: 'no' },
}

/** The page of one hook. `first` gets what the very first read of the hook gave. */
export function pageOf(page: HookPage, first?: (text: string) => void): ComponentFn {
  return () => {
    const text = page.use()
    first?.(text())

    return h('p', null, text)
  }
}

export const htmlOf = (page: HookPage): string => `<p>${page.server}</p>`
