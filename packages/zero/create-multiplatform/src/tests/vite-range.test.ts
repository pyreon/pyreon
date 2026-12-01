/**
 * #4926: the scaffold's `vite` range must satisfy the `vite` peer range of
 * every `@pyreon/*` package it installs, so the app's Vite is the only Vite
 * and a fresh install never resolves one the framework rejects.
 */
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { buildScaffold, VITE_RANGE } from '../scaffold'

const REPO = join(dirname(fileURLToPath(import.meta.url)), '../../../../..')

/** Workspace dir of each published package that may declare a vite peer. */
const WORKSPACE_DIRS = ['packages/tools/vite-plugin', 'packages/zero/zero', 'packages/zero/cli']

interface Manifest {
  name: string
  peerDependencies?: Record<string, string>
}

const manifests = WORKSPACE_DIRS.map(
  (dir) => JSON.parse(readFileSync(join(REPO, dir, 'package.json'), 'utf8')) as Manifest,
)

function parse(text: string): [number, number, number] {
  const m = /^(\d+)\.(\d+)\.(\d+)$/.exec(text)
  if (!m) throw new Error(`not a plain x.y.z version: ${text}`)

  return [Number(m[1]), Number(m[2]), Number(m[3])]
}

function atLeast(a: number[], b: number[]): boolean {
  for (let i = 0; i < 3; i++) if (a[i] !== b[i]) return a[i]! > b[i]!

  return true
}

/** Only the `^x.y.z` (x > 0) and `>=x.y.z` forms the repo uses. */
function satisfies(version: number[], range: string): boolean {
  if (range.startsWith('^')) {
    const floor = parse(range.slice(1))
    if (floor[0] === 0) throw new Error(`a ^0.x range needs real semver: ${range}`)

    return version[0] === floor[0] && atLeast(version, floor)
  }
  if (range.startsWith('>=')) return atLeast(version, parse(range.slice(2)))
  throw new Error(`unsupported range form (extend this check): ${range}`)
}

describe('scaffolded vite range (#4926)', () => {
  const pkg = JSON.parse(
    buildScaffold({ name: 'viterange' }).find((f) => f.path === 'package.json')?.content ?? '{}',
  ) as { dependencies?: Record<string, string>; devDependencies?: Record<string, string> }
  const installed = new Set([
    ...Object.keys(pkg.dependencies ?? {}),
    ...Object.keys(pkg.devDependencies ?? {}),
  ])

  it('writes VITE_RANGE as a caret range', () => {
    expect(pkg.devDependencies?.vite).toBe(VITE_RANGE)
    expect(VITE_RANGE).toMatch(/^\^\d+\.\d+\.\d+$/)
  })

  it('checks at least one installed package with a vite peer', () => {
    expect(manifests.some((m) => installed.has(m.name) && m.peerDependencies?.vite)).toBe(true)
  })

  for (const m of manifests) {
    it(`the floor satisfies ${m.name}'s vite peer when installed`, () => {
      const peer = m.peerDependencies?.vite
      if (!installed.has(m.name) || !peer) return
      expect(
        satisfies(parse(VITE_RANGE.slice(1)), peer),
        `${VITE_RANGE} vs ${m.name} ${peer}`,
      ).toBe(true)
    })
  }
})
