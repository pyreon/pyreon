import { existsSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

/**
 * `@pyreon/zero/image-types` declares the types of image imports for an app.
 * It works only as a hand-written file that `exports` names directly: see the
 * comment in the file. That an app really gets the types is checked on the built
 * package by `scripts/check-declarations.ts`.
 */
const root = resolve(import.meta.dirname, '../..')
const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf-8'))
const file = './types/image-types.d.ts'

describe('@pyreon/zero/image-types', () => {
  it('is the hand-written file itself, and is published', () => {
    expect(pkg.exports['./image-types']).toBe(file)
    expect(existsSync(join(root, file))).toBe(true)
    expect(pkg.files).toContain('types')
  })

  const source = readFileSync(join(root, file), 'utf-8')

  it('has no import or export of its own', () => {
    expect(source).not.toMatch(/^(import|export)\b/m)
  })

  it('declares every import query', () => {
    for (const name of [
      'jpg?optimize',
      'jpeg?optimize',
      'png?optimize',
      'webp?optimize',
      'avif?optimize',
      'svg?component',
      'svg?raw',
    ]) {
      expect(source).toContain(`declare module '*.${name}'`)
    }
  })

  it('takes its types from the published entries of the package', () => {
    expect(source).toContain("import('@pyreon/zero/image-plugin').ProcessedImage")
    expect(source).not.toMatch(/import\('\./)
  })
})
