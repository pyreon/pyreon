// The step after `pyreon upgrade --write`. With npm it is not the install: npm starts from the lockfile, whose packages still ask for
// each other in the old version, and stops with ERESOLVE.
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { upgrade } from '../upgrade'

let app: string
let logs: string[]

beforeEach(() => {
  app = mkdtempSync(join(tmpdir(), 'px-next-step-'))
  logs = []
  vi.spyOn(console, 'log').mockImplementation((...a: unknown[]) => void logs.push(a.map(String).join(' ')))
  writeFileSync(join(app, 'package.json'), JSON.stringify({ name: 'app', dependencies: { '@pyreon/core': '^0.59.0' } }))
})

afterEach(() => {
  vi.restoreAllMocks()
  rmSync(app, { recursive: true, force: true })
})

/** The lines below `pyreon upgrade --to 0.60.0`, or below the note that package.json is written. */
const steps = (write: boolean): string[] => {
  expect(upgrade({ cwd: app, to: '0.60.0', write })).toBe(0)
  const lines = logs.join('\n').split('\n').map((line) => line.trim())

  return lines.slice(lines.findIndex((line) => line.includes(write ? 'Wrote package.json' : 'Dry run'))).filter((line) => line !== '').slice(write ? 1 : 2)
}

const NOTE = '`npm update` also raises your other packages within their ranges. `npm install` can stop with ERESOLVE here.'

describe('the step after pyreon upgrade', () => {
  it.each([
    ['package-lock.json', ['npm update', NOTE]],
    ['bun.lock', ['bun install']],
    ['pnpm-lock.yaml', ['pnpm install']],
    ['yarn.lock', ['yarn install']],
  ])('%s', (lockfile, expected) => {
    writeFileSync(join(app, lockfile), '')
    expect(steps(false)).toEqual(expected)
    expect(steps(true)).toEqual(expected)
  })

  it('without a lockfile it is npm, as for `pyreon add`', () => {
    expect(steps(true)).toEqual(['npm update', NOTE])
  })

  it('in a folder of a workspace the lockfile above counts', () => {
    writeFileSync(join(app, 'bun.lock'), '')
    const root = app
    app = join(root, 'apps/web')
    mkdirSync(app, { recursive: true })
    writeFileSync(join(app, 'package.json'), JSON.stringify({ name: 'web', dependencies: { '@pyreon/core': '^0.59.0' } }))
    expect(steps(true)).toEqual(['bun install'])
    app = root
  })
})
