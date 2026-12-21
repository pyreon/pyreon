// Regenerates the pinned server answers in guarded-route-hydration.fixture.ts.
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { answer, PATHS } from './guarded-route-hydration.answer'

const out: Record<string, Record<string, unknown>> = { string: {}, stream: {} }
for (const mode of ['string', 'stream'] as const) for (const p of PATHS) out[mode]![p] = await answer(p, mode)
const file = join(import.meta.dir, 'guarded-route-hydration.fixture.ts')
const src = readFileSync(file, 'utf8')
const marker = 'export const SERVER: Record'
writeFileSync(file, `${src.slice(0, src.indexOf(marker))}export const SERVER: Record<'string' | 'stream', Record<string, Answer>> = ${JSON.stringify(out, null, 2)}\n`)
