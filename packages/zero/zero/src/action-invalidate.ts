/**
 * `ctx.invalidate(...queryKeys)` of a server action: which queries the browser
 * that called the action must fetch again. Server half; the answer carries
 * the keys and `readActionAnswer` hands them to whoever consumes them in the
 * browser (`@pyreon/query`). Zero imports no query package.
 *
 * It never throws: the action calls it after its write, and an error there
 * would report a saved row as failed, so a retry would save it twice.
 *
 * @internal
 */
const HELP =
  "Pass one array per key: ctx.invalidate(['posts'], ['post', id]). A key matches every query that starts with it, " +
  'and [] matches all of them.'

/**
 * `key` as JSON. An object field that is `undefined` is absent, as in the
 * query's own key hash. Throws where the browser would receive another key
 * than the one written, which would match no query (a `Date`) or the wrong
 * ones (`undefined` in an array becomes `null`).
 */
function keyJson(key: unknown): string {
  // pyreon-lint-disable-next-line pyreon/no-error-without-prefix -- caught by `invalidate`, which reports it behind the prefix
  if (!Array.isArray(key)) throw new Error(`${describe(key)} is not a query key. ${HELP}`)

  return JSON.stringify(key, function (this: Record<string, unknown>, name, value: unknown) {
    // The value before `toJSON` (a Date is already a string in `value`).
    const raw = this[name]
    const proto: unknown = typeof raw === 'object' && raw !== null && !Array.isArray(raw) ? Object.getPrototypeOf(raw) : null
    const same =
      raw === null ||
      (raw === undefined && !Array.isArray(this)) ||
      typeof raw === 'string' ||
      typeof raw === 'boolean' ||
      (typeof raw === 'number' && Number.isFinite(raw)) ||
      // A plain object, from any realm: `Object.prototype` is the one prototype without its own.
      (typeof raw === 'object' && (proto === null || Object.getPrototypeOf(proto) === null))
    if (!same) {
      throw new Error(
        `it holds ${describe(raw)}, which JSON cannot carry to the browser unchanged. Build the key from strings, ` +
          'numbers, booleans, null, arrays and plain objects.',
      )
    }

    return value
  })
}

function describe(value: unknown): string {
  if (typeof value === 'object' && value !== null) {
    const name = value.constructor?.name

    return name === undefined || name === 'Object' ? 'an object' : `a ${name}`
  }
  if (typeof value === 'string') return JSON.stringify(value)

  return typeof value === 'number' || value === undefined || value === null ? String(value) : `a ${typeof value}`
}

function report(problem: string): void {
  console.error(`[Pyreon] ctx.invalidate() ${problem}`)
}

/** The keys one run of an action names. */
export interface ActionInvalidations {
  /** `ctx.invalidate`. */
  invalidate: (...queryKeys: (readonly unknown[])[]) => void
  /** The keys for the answer, or `undefined` for none. The run is over: a later `invalidate` is too late. */
  finish: () => unknown[][] | undefined
}

export function collectInvalidations(): ActionInvalidations {
  // As JSON: a key named twice travels once, and what was checked is what is sent.
  const keys = new Set<string>()
  let answered = false

  return {
    invalidate(...queryKeys) {
      if (answered) {
        return report(
          'was called after the action had answered, so the browser is not told. ' +
            'Await the work before the handler returns.',
        )
      }
      if (queryKeys.length === 0) report(`was called without a query key. ${HELP}`)
      for (const key of queryKeys) {
        try {
          keys.add(keyJson(key))
        } catch (err) {
          const why = err instanceof Error ? err.message : String(err)
          report(`skipped a key, so the browser does not fetch its queries again: ${why}`)
        }
      }
    },
    finish() {
      answered = true

      return keys.size === 0 ? undefined : [...keys].map((json) => JSON.parse(json) as unknown[])
    },
  }
}
