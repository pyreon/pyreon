// `writeFileAtomic` when two processes write the same file. Containers that share a cache folder can have the same process id,
// and each counts from the start, so nothing but chance may tell their temporary files apart.
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, expect, it, vi } from 'vitest'

const gate = vi.hoisted(() => ({ waiting: [] as (() => void)[], size: 0 }))

// Nobody renames before everybody has written.
vi.mock('node:fs/promises', async (original) => {
  const fs = await original<typeof import('node:fs/promises')>()
  const writeFile: typeof fs.writeFile = async (path, data, options) => {
    await fs.writeFile(path, data, options)
    await new Promise<void>((resolve) => {
      gate.waiting.push(resolve)
      if (gate.waiting.length === gate.size) for (const go of gate.waiting.splice(0)) go()
    })
  }

  return { ...fs, writeFile, default: { ...fs, writeFile } }
})

const dir = mkdtempSync(join(tmpdir(), 'zero-atomic-'))
afterEach(() => rmSync(dir, { recursive: true, force: true }))

/** The module as a process of its own sees it: the same process id, and every counter at its start. */
async function container() {
  vi.resetModules()

  return (await import('../ssr-build-shared')).writeFileAtomic
}

it('two containers with the same process id write the same file at the same time', async () => {
  const [a, b] = [await container(), await container()]
  const target = join(dir, 'entry.bin')

  expect(a).not.toBe(b)
  gate.size = 2
  await Promise.all([a(target, 'whole'), b(target, 'whole')])

  expect(readFileSync(target, 'utf8')).toBe('whole')
  expect(readdirSync(dir)).toEqual(['entry.bin'])
})
