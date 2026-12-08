/**
 * #4926: one Vite per app.
 *
 * `@pyreon/zero` 0.55.0 declared `vite` as a regular dependency (`^8.3.8`)
 * while the scaffold wrote `"vite": "^8.3.7"`. When the app's Vite resolved
 * lower than zero's floor, a second copy landed in
 * `node_modules/@pyreon/zero/node_modules/vite`, and `zero build` failed in
 * the SSR step with `Cannot redefine property: filter`.
 *
 * Two halves lock it:
 *  - every published package a Zero app installs that imports `vite` declares
 *    it as a PEER (never a dependency), so the app's copy is the only copy;
 *  - the range the scaffold writes satisfies each of those peer ranges, so a
 *    fresh install never resolves a Vite the framework rejects;
 *  - a tool that runs `@pyreon/zero` (atlas, loom) peers the SAME Vite range
 *    as zero, so it never admits a Vite its own commands cannot run on.
 */
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { generatePackageJson, VITE_RANGE } from '../generators/package-json'
import type { ProjectConfig } from '../templates'

const REPO = join(dirname(fileURLToPath(import.meta.url)), '../../../../..')

/** The workspace packages a scaffolded Zero app installs that build with Vite. */
const VITE_CONSUMERS = [
  'packages/zero/zero',
  'packages/zero/cli',
  'packages/zero/zero-content',
  'packages/tools/vite-plugin',
] as const

/** Tools whose `dev` / `build` commands run a `@pyreon/zero` app (optional peers). */
const ZERO_DRIVING_TOOLS = ['packages/tools/atlas', 'packages/tools/loom'] as const

interface Manifest {
  name: string
  dependencies?: Record<string, string>
  peerDependencies?: Record<string, string>
  peerDependenciesMeta?: Record<string, { optional?: boolean }>
}

function manifest(dir: string): Manifest {
  return JSON.parse(readFileSync(join(REPO, dir, 'package.json'), 'utf8')) as Manifest
}

type Version = readonly [number, number, number]

function parseVersion(text: string): Version {
  const m = /^(\d+)\.(\d+)\.(\d+)$/.exec(text)
  if (!m) throw new Error(`not a plain x.y.z version: ${text}`)

  return [Number(m[1]), Number(m[2]), Number(m[3])]
}

function compare(a: Version, b: Version): number {
  for (let i = 0; i < 3; i++) if (a[i] !== b[i]) return a[i]! - b[i]!

  return 0
}

/** Does `version` satisfy `range`? Only the `^x.y.z` and `>=x.y.z` forms the repo uses. */
function satisfies(version: Version, range: string): boolean {
  if (range.startsWith('^')) {
    const floor = parseVersion(range.slice(1))
    if (floor[0] === 0) throw new Error(`a ^0.x range needs real semver: ${range}`)

    return version[0] === floor[0] && compare(version, floor) >= 0
  }
  if (range.startsWith('>=')) return compare(version, parseVersion(range.slice(2))) >= 0
  throw new Error(`unsupported range form (extend this check): ${range}`)
}

/** The lowest version a caret range admits. */
function floorOf(range: string): Version {
  expect(range, 'the scaffold writes a caret range').toMatch(/^\^\d+\.\d+\.\d+$/)

  return parseVersion(range.slice(1))
}

const config: ProjectConfig = {
  name: 'vite-range-app',
  targetDir: '',
  template: 'app',
  renderMode: 'ssr-string',
  adapter: 'node',
  features: [],
  integrations: [],
  packageStrategy: 'individual',
  compat: 'none',
  aiTools: [],
  lint: false,
  typedRoutes: false,
}

describe('one Vite per Zero app (#4926)', () => {
  it('the scaffold installs VITE_RANGE', () => {
    const pkg = JSON.parse(generatePackageJson(config)) as {
      dependencies?: Record<string, string>
      devDependencies?: Record<string, string>
    }
    expect(pkg.devDependencies?.vite).toBe(VITE_RANGE)
    expect(pkg.dependencies?.vite).toBeUndefined()
  })

  for (const dir of VITE_CONSUMERS) {
    const pkg = manifest(dir)

    it(`${pkg.name} declares vite as a required peer, not a dependency`, () => {
      expect(pkg.dependencies?.vite, `${pkg.name} must not install its own Vite`).toBeUndefined()
      expect(pkg.peerDependencies?.vite, `${pkg.name} must declare vite as a peer`).toBeDefined()
      expect(pkg.peerDependenciesMeta?.vite?.optional ?? false).toBe(false)
    })

    it(`the scaffold's vite floor satisfies ${pkg.name}'s peer range`, () => {
      const peer = pkg.peerDependencies?.vite ?? ''
      expect(
        satisfies(floorOf(VITE_RANGE), peer),
        `scaffold vite ${VITE_RANGE} admits a Vite below ${pkg.name}'s peer ${peer}`,
      ).toBe(true)
    })
  }

  const zeroVitePeer = manifest('packages/zero/zero').peerDependencies?.vite
  for (const dir of ZERO_DRIVING_TOOLS) {
    const pkg = manifest(dir)

    it(`${pkg.name} peers the same vite range as @pyreon/zero`, () => {
      expect(pkg.peerDependencies?.['@pyreon/zero'], `${pkg.name} runs @pyreon/zero`).toBeDefined()
      expect(pkg.dependencies?.vite, `${pkg.name} must not install its own Vite`).toBeUndefined()
      expect(pkg.peerDependencies?.vite).toBe(zeroVitePeer)
    })
  }
})
