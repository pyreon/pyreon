import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { vi } from 'vitest'

/**
 * Lets a test import the `.tsx` files of a scaffolded app. The app leaves JSX to
 * the Pyreon compiler, which does not run here, and its directory has no
 * `node_modules`; so vitest transforms the JSX, into plain `{ type, props }`.
 */
export function importableTsx(dir: string): void {
  const file = join(dir, 'tsconfig.json')
  writeFileSync(file, readFileSync(file, 'utf8').replace('"jsx": "preserve"', '"jsx": "react-jsx"'))
  const jsx = (type: unknown, props: unknown) => ({ type, props })
  const runtime = () => ({ jsx, jsxs: jsx, jsxDEV: jsx, Fragment: 'fragment' })
  vi.doMock('@pyreon/core/jsx-runtime', runtime)
  vi.doMock('@pyreon/core/jsx-dev-runtime', runtime)
}
