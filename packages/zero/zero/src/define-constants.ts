interface Defines {
  define?: Record<string, unknown> | undefined
}

/** The part of Vite's resolved config that holds the constants of a build. */
export interface DefinesByEnvironment extends Defines {
  environments?: Record<string, Defines>
}

/**
 * Set compile-time constants from a `configResolved` hook, where their final
 * value is known (the base path, the server's config). Vite compiles each
 * environment with the `define` of that environment, which can be an object of
 * its own: `pyreon()` gives one to every browser environment. So a constant
 * goes into each of them, and into the one of the config, which plugins read.
 */
export function defineConstants(resolved: DefinesByEnvironment, constants: Record<string, unknown>): void {
  for (const holder of [resolved, ...Object.values(resolved.environments ?? {})]) {
    holder.define ??= {}
    for (const [name, value] of Object.entries(constants)) holder.define[name] = JSON.stringify(value)
  }
}
