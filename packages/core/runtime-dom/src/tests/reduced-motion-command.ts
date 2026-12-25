import type {} from '@vitest/browser-playwright'
import type { BrowserCommand } from 'vitest/node'

/** A `vitest/browser` command, so it works in every engine: a DevTools session exists in Chromium only. */
export const setReducedMotion: BrowserCommand<[isOn: boolean]> = ({ page }, isOn) =>
  page.emulateMedia({ reducedMotion: isOn ? 'reduce' : null })

declare module 'vitest/browser' {
  interface BrowserCommands {
    /** Turns `prefers-reduced-motion: reduce` on or off. */
    setReducedMotion: (isOn: boolean) => Promise<void>
  }
}
