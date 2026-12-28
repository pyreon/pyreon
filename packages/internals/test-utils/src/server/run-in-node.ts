import { spawnSync } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { build } from 'vite'

interface NodeRun {
  status: number | null
  stderr: string
  /** What the script printed, as JSON. */
  answer: unknown
}

/**
 * Bundle a script from source (so a stale build is never measured) and run it
 * in a Node process of its own, which has no DOM. Chunks stay chunks: a module
 * behind `import()` is evaluated when it is first asked for. `importSource` is
 * the package whose JSX runtime the script uses.
 */
export async function runInNode(script: string, importSource = '@pyreon/core'): Promise<NodeRun> {
  const outDir = mkdtempSync(join(tmpdir(), 'pyreon-run-in-node-'))
  try {
    await build({
      build: {
        emptyOutDir: true,
        outDir,
        rollupOptions: { output: { entryFileNames: 'main.mjs', chunkFileNames: '[name].mjs' } },
        ssr: script,
      },
      configFile: false,
      logLevel: 'silent',
      oxc: { jsx: { importSource, runtime: 'automatic' } },
      root: join(script, '..'),
      ssr: { noExternal: true, resolve: { conditions: ['bun'] } },
    })
    const { status, stderr, stdout } = spawnSync('node', [join(outDir, 'main.mjs')], {
      encoding: 'utf8',
      timeout: 30_000,
    })

    return { answer: stdout === '' ? undefined : JSON.parse(stdout), status, stderr }
  } finally {
    rmSync(outDir, { force: true, recursive: true })
  }
}
