import type { ResolvedConfig } from 'vite'

type Step = () => Promise<void>

/** By build, because a process can run several builds. */
const steps = new WeakMap<ResolvedConfig, Step[]>()

/**
 * Run `step` once the pages are written and before the adapter takes the output. An adapter copies the files that are
 * there and names each in the route list of its host: a later one is not deployed, or its address goes to the server.
 */
export function beforeAdapter(build: ResolvedConfig, step: Step): void {
  steps.set(build, [...(steps.get(build) ?? []), step])
}

/** For the plugin that calls the adapter. */
export async function runBeforeAdapter(build: ResolvedConfig): Promise<void> {
  for (const step of steps.get(build) ?? []) await step()
}
