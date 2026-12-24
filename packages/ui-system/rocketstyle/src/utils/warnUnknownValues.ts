/** Reports kept per definition: enough to see every mistake, too few to grow with data. */
const MAX_REPORTS = 100

type Names = Record<string, Record<string, unknown>>

const report = (name: string, id: string, problem: string, known: Record<string, unknown>, reported: Set<string>): void => {
  if (reported.has(id) || reported.size >= MAX_REPORTS) return
  reported.add(id)
  if (process.env.NODE_ENV !== 'production') {
    console.warn(`[Pyreon] ${name}: ${id} ${problem}. Use one of: ${Object.keys(known).join(', ')}.`)
  }
}

/**
 * Development only: a dimension value the definition does not have applies no
 * style, and TypeScript cannot see one that arrives in data. Warns once per
 * component and value. `themes` has the names of each dimension prop in the
 * CURRENT theme: a definition can build its names from the theme. `allNames`
 * has those without styles (`{ plain: null }`) as well, and is asked last.
 */
export const warnUnknownValues = (
  name: string,
  state: Record<string, unknown>,
  themes: Names,
  allNames: () => Names,
  reported: Set<string>,
): void => {
  for (const prop in themes) {
    const value = state[prop]
    for (const item of Array.isArray(value) ? value : [value]) {
      if (item == null || Object.hasOwn(themes[prop]!, item) || Object.hasOwn(allNames()[prop]!, item)) continue
      report(name, `${prop}="${String(item)}"`, 'does not exist', themes[prop]!, reported)
    }
  }
}

/**
 * Development only: a list or an object on a dimension that takes one name
 * resolves to nothing, the same as no value. So this runs before the memo is
 * read, where the two are still different.
 */
export const warnWrongShape = (
  name: string,
  state: Record<string, unknown>,
  props: Record<string, unknown>,
  dimensions: Names,
  reported: Set<string>,
): void => {
  for (const prop in dimensions) {
    if (state[prop] !== undefined) continue
    const passed = typeof props[prop] === 'function' ? (props[prop] as () => unknown)() : props[prop]
    if (!passed || typeof passed !== 'object') continue
    report(name, `${Array.isArray(passed) ? 'a list' : 'an object'} for ${prop}`, 'applies nothing', dimensions[prop]!, reported)
  }
}
