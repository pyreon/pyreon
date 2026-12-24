import type { Rolldown } from 'vite'

/**
 * Did this build write its output? Vite calls `closeBundle` after a failed
 * build too. A step there would then work on missing or old files, and an error
 * from it would replace the one that says what failed.
 *
 * Call `written()` in `writeBundle`, which runs only after the files are there,
 * and leave `closeBundle` when `take()` is false. `take()` is true once per
 * build, so in watch mode a failed build does not use the answer of the one before.
 */
export function writtenOutput(): { written: () => void; take: () => boolean } {
  let isWritten = false

  return {
    written: () => {
      isWritten = true
    },
    take: () => {
      const result = isWritten
      isWritten = false

      return result
    },
  }
}

/**
 * Wraps a `closeBundle` that can fail. In watch mode the error is printed and
 * not thrown: not every version of Vite waits for this hook there, and an error
 * nobody waits for ends the process. The next change builds again.
 */
export function lastStep(step: (this: Rolldown.PluginContext) => Promise<void>): (this: Rolldown.PluginContext) => Promise<void> {
  return async function () {
    try {
      await step.call(this)
    } catch (error) {
      if (!this.meta?.watchMode) throw error
      const isOurs = error instanceof Error && error.message.startsWith('[Pyreon]')
      // oxlint-disable-next-line no-console
      console.error(isOurs ? error.message : error)
    }
  }
}
