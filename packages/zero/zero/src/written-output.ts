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
