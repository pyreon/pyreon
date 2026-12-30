import { readdirSync, readFileSync } from 'node:fs'
import { expect, test } from 'vitest'

/**
 * `RequestStore.read()` answers "the current request" for everything outside
 * the renderer. `renderer()` does not note the read, so its callers are listed:
 * none of them hands the result to application code.
 */
const RENDERER = [
  '_setRequestOwnerReader', // whose values the computeds have here
  '_setRequestOwnerReader', // whether the reader of one is where it is evaluated
  'setActiveScopeReader', // whether a creation place answers in this request
  'setSnapshotCapture', // the creation place of a computed; its `lookupContext` notes the read
  '_setRequestOwnerReader', // what the callbacks of a request hold of it
  '_setRequestOwnerReader', // and the styler bag of its render
  '_setRequestScopeImpl', // openHandler
  '_setRequestScopeImpl', // holdActive
  "if (process.env.NODE_ENV !== 'production')", // the ended-request warning
  'activeRender',
  'attachLoaderRequest', // the frame a loader belongs to; `ctx.request` reads
  'openRequest',
  'withStylerSSRScope',
  // The setup that runs after a wait, for the creation place of its computeds.
  'streamComponentNode',
  // Steps of the render: held shells, buffers, error reports.
  'asyncPart',
  'asyncParts',
  'BoundaryAttempt',
  'boundaryInHole', // a `<Suspense>` in a hole of a template
  'createStreamOutput',
  'markIncomplete', // only sets the mark
  'renderToStream',
  'reportStreamContained',
  'streamErrorBoundary',
  'streamSuspenseBoundary',
  'writeBeforePart', // only asks whether a late boundary is rendered
]

const dir = new URL('../', import.meta.url)
const source = readFileSync(new URL('index.ts', dir), 'utf8')

test('only the listed renderer code gets the request without noting it', () => {
  const callers: string[] = []
  let owner = ''
  for (const line of source.split('\n')) {
    const top = /^(?:export )?(?:async )?(?:function|class|const) (\w+)|^(_?set\w+)\(|^(if \(.*\)) \{/.exec(line)
    if (top !== null) owner = (top[1] ?? top[2] ?? top[3])!
    for (const _ of line.matchAll(/_(?:requests|stylerBags)\.renderer\(\)/g)) callers.push(owner)
  }
  expect(callers.sort()).toEqual([...RENDERER].sort())
})

test('no other storage holds a request', () => {
  const stores: string[] = []
  for (const file of readdirSync(dir).filter((f) => f.endsWith('.ts'))) {
    for (const m of readFileSync(new URL(file, dir), 'utf8').matchAll(/(\w+) = new AsyncLocalStorage<([^>]*)>/g)) {
      stores.push(`${file} ${m[1]}`)
    }
  }
  // Each holds where the renderer is in its own work, nothing of a visitor.
  expect(stores.sort()).toEqual([
    'index.ts _bufferFrameAls',
    'index.ts _catchAls',
    'index.ts _nsAls',
    'index.ts _selectValueAls',
    'index.ts _streamCtxAls',
    'request-store.ts als',
  ])
})
