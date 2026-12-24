import { describe, expect, it } from 'vitest'
import { alignDirectDepsWithOverrides, isTransientRegistryFailure } from '../../../../../scripts/scaffold-smoke'

/**
 * A scaffold cell's `bun install` resolves fresh ranges against the live
 * registry, so a just-published version whose tarball has not replicated yet
 * fails the whole cell with a 404 that is gone an hour later (2026-09-15,
 * `@types/node@26.6.0`). The classifier decides what earns a retry: a
 * registry-side transport failure yes, a resolution error or a build error
 * no — retrying those would only delay a real finding.
 */
describe('scaffold-smoke isTransientRegistryFailure', () => {
  it('a tarball 404 is transient (the 2026-09-15 shape)', () => {
    expect(
      isTransientRegistryFailure(
        'error: GET https://registry.npmjs.org/@types/node/-/node-26.6.0.tgz - 404\n',
      ),
    ).toBe(true)
  })

  it('a registry 5xx and a dropped connection are transient', () => {
    expect(isTransientRegistryFailure('error: GET https://registry.npmjs.org/foo/-/foo-1.0.0.tgz - 503')).toBe(true)
    expect(isTransientRegistryFailure('error: ECONNRESET while fetching')).toBe(true)
    expect(isTransientRegistryFailure('Error: socket hang up')).toBe(true)
  })

  it('a resolution error is NOT transient — it is the release-in-flight or a wrong range', () => {
    expect(
      isTransientRegistryFailure(
        'error: No version matching "^0.53.0" found for specifier "@pyreon/zero" (but package exists)',
      ),
    ).toBe(false)
  })

  it('a build or lockfile error is NOT transient', () => {
    expect(isTransientRegistryFailure('error: lockfile had changes, but lockfile is frozen')).toBe(false)
    expect(isTransientRegistryFailure('src/index.ts(3,5): error TS2322')).toBe(false)
    expect(isTransientRegistryFailure('')).toBe(false)
  })

  it('a 404 from somewhere other than the registry is NOT transient', () => {
    expect(isTransientRegistryFailure('GET https://example.com/x - 404')).toBe(false)
  })

  // The texts npm 11 prints, recorded from a registry that answered with these codes.
  it.each([
    'npm error code E404\nnpm error 404 Not Found - GET https://registry.npmjs.org/vite/-/vite-8.3.8.tgz',
    'npm error code E502\nnpm error 502 Bad Gateway - GET https://registry.npmjs.org/typescript - x',
    'npm error code E503\nnpm error 503 Service Unavailable - GET https://registry.npmjs.org/typescript - x',
  ])('is true for the registry failure as npm prints it: %s', (output) => {
    expect(isTransientRegistryFailure(output)).toBe(true)
  })

  it.each([
    'npm error code ETARGET\nnpm error notarget No matching version found for vite@^99.0.0.',
    'npm error code ERESOLVE\nnpm error peer typescript@">=5.9.0 <7.0.0" from @pyreon/typescript@0.59.0',
    'npm error 404 Not Found - GET https://example.com/x',
  ])('is false for what npm says about the scaffold itself: %s', (output) => {
    expect(isTransientRegistryFailure(output)).toBe(false)
  })
})

describe('scaffold-smoke alignDirectDepsWithOverrides', () => {
  it('gives each direct dependency the spec of its override, which npm requires, and leaves the rest', () => {
    const manifest = {
      dependencies: { '@pyreon/core': '^0.59.0', zod: '^4.0.0' },
      devDependencies: { '@pyreon/cli': '*' },
      overrides: { '@pyreon/core': 'file:/packs/core.tgz', '@pyreon/cli': 'file:/packs/cli.tgz' },
    }
    alignDirectDepsWithOverrides(manifest)
    expect(manifest.dependencies).toEqual({ '@pyreon/core': 'file:/packs/core.tgz', zod: '^4.0.0' })
    expect(manifest.devDependencies).toEqual({ '@pyreon/cli': 'file:/packs/cli.tgz' })
  })
})
