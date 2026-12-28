/** Counts how often a component body or a fetcher runs, and ends a loop that never would. */
export interface RenderCounter {
  /** Call it first thing in the body. Throws after `max` runs, so an endless re-render fails its test instead of hanging the worker. */
  hit: () => void
  /** Runs so far. */
  count: () => number
  /** Start over, e.g. between the server render and hydration. */
  reset: () => void
}

/** A microtask loop starves every timer, so a test cannot time out of it: the body itself has to stop. */
export function renderCounter(max = 20): RenderCounter {
  let runs = 0

  return {
    hit: () => {
      if (++runs > max) throw new Error(`[Pyreon] rendered more than ${max} times`)
    },
    count: () => runs,
    reset: () => {
      runs = 0
    },
  }
}

/** Let effects, promises and queued re-renders run. */
export async function settle(): Promise<void> {
  for (let i = 0; i < 3; i++) await new Promise((resolve) => setTimeout(resolve, 0))
}
