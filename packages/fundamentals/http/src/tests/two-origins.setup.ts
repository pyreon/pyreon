import type { TestProject } from 'vitest/node'
import { startTwoOrigins } from './two-origins'

declare module 'vitest' {
  export interface ProvidedContext {
    twoOrigins: { home: string; other: string }
  }
}

/** Vitest `globalSetup` of the browser suites: a page cannot open a server, so the run does. */
export default async function setup(project: TestProject): Promise<() => Promise<void>> {
  const { home, other, close } = await startTwoOrigins()
  project.provide('twoOrigins', { home, other })

  return close
}
