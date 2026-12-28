const told = { katex: false, mermaid: false }

/**
 * Loads a library that the project may not have installed. The component then shows its source, and in development says
 * once what to install: a page can have many formulas.
 */
export async function loadOptionalLibrary<T extends object>(
  component: string,
  name: keyof typeof told,
  load: () => Promise<T | { default: T }>,
): Promise<T | undefined> {
  try {
    const loaded = await load()

    return 'default' in loaded ? loaded.default : loaded
  } catch (error) {
    if (process.env.NODE_ENV !== 'production' && !told[name]) {
      told[name] = true
      console.warn(`[Pyreon] <${component}> shows its source, because "${name}" could not be loaded. Install it: bun add ${name} (or npm/pnpm/yarn)`, error)
    }

    return undefined
  }
}
