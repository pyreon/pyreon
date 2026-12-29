// ─── sharp.ts ───────────────────────────────────────────────────────────────
//
// Internal: the one place that loads `sharp`, the optional peer that resizes
// images and draws favicons and OG images. Without it a build goes on with
// less, so what is missing has to be said, and with the true reason: sharp is
// not installed, sharp does not load (its binary is for another platform), or
// it cannot draw this file. A drawing with an SVG in it takes its turn (draw-svg.ts).

import { isPackageMissing } from '@pyreon/ansi/missing-package'

export type Sharp = (typeof import('sharp'))['default']

const messageOf = (error: unknown): string => (error instanceof Error ? error.message : String(error))

/** Why sharp did not load, with what to do about it. */
export const whyNoSharp = (error: unknown): string =>
  isPackageMissing(error, 'sharp')
    ? '`sharp` is not installed. Install it: bun add -D sharp (or npm/pnpm/yarn)'
    : `\`sharp\` is installed and does not load: ${messageOf(error)}`

/** The consequences that were told already. Each caller has one, so this stays as small as their number. */
const told = new Set<string>()

/** Loads sharp, or gives `null` and says once that `without` it something does not happen, and why. */
export async function loadSharp(without: string): Promise<Sharp | null> {
  try {
    const loaded = await import('sharp')

    return (loaded.default ?? loaded) as Sharp
  } catch (error) {
    if (!told.has(without)) {
      told.add(without)
      // oxlint-disable-next-line no-console
      console.warn(`\n[Pyreon] ${without}: ${whyNoSharp(error)}\n`)
    }

    return null
  }
}

/**
 * What `draw` returns, or `null` and a warning with the reason. `what` names
 * the drawing. One that fails is told each time: the file it reads changes
 * while its author works on it.
 */
export async function drawWithSharp<T>(without: string, what: string, draw: (sharp: Sharp) => Promise<T>): Promise<T | null> {
  const sharp = await loadSharp(without)
  if (!sharp) return null
  try {
    return await draw(sharp)
  } catch (error) {
    // oxlint-disable-next-line no-console
    console.warn(`[Pyreon] sharp could not draw ${what}: ${messageOf(error)}`)

    return null
  }
}
