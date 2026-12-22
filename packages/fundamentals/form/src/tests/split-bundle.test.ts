// @vitest-environment node
/**
 * The optional parts of `@pyreon/form` cost nothing for an app that only uses
 * `useForm` + `register` + `handleSubmit`:
 *
 *  - the issue routing (`@pyreon/form/issues`: `setIssues`, `formError`,
 *    `fieldIssues`, the protocol key) is not reachable from `useForm`;
 *  - the secret binding (`@pyreon/form/sensitive`) and the no-JS echo
 *    (`@pyreon/form/echo`) are not reachable either (both own a `WeakSet`);
 *  - the dev warning for a password typed into a plain `register()` is gone
 *    from a production bundle, and present in a development one.
 *
 * Bundled the way a Vite production build does it (esbuild, minify, tree
 * shaking, `process.env.NODE_ENV` defined), with every other `@pyreon/*`
 * package external, so only this package's code is in the output.
 */
import path from 'node:path'
import { describe, expect, it } from 'vitest'

const src = path.resolve(import.meta.dirname, '..')

async function bundle(entry: string, mode: 'development' | 'production'): Promise<string> {
  const esbuild = await import('esbuild')
  const result = await esbuild.build({
    stdin: { contents: entry, loader: 'ts', resolveDir: src },
    bundle: true,
    format: 'esm',
    write: false,
    minify: true,
    treeShaking: true,
    external: ['@pyreon/*'],
    define: { 'process.env.NODE_ENV': JSON.stringify(mode) },
  })

  return result.outputFiles[0]!.text
}

describe('what useForm alone pulls in', () => {
  it('no issue routing, no secret binding, no dev warning in production', async () => {
    const prod = await bundle(`export { useForm } from './use-form'`, 'production')
    expect(prod).not.toContain('pyreon.fieldIssues')
    expect(prod).not.toContain('@pyreon/validation/issues')
    expect(prod).not.toContain('WeakSet')
    expect(prod).not.toContain('registerSensitive')
  })

  it('the dev warning is there in development', async () => {
    const dev = await bundle(`export { useForm } from './use-form'`, 'development')
    expect(dev).toContain('registerSensitive')
  })

  it('the subpaths carry what they own', async () => {
    const issues = await bundle(`export { fieldIssues, formError, setIssues } from './issues'`, 'production')
    expect(issues).toContain('@pyreon/validation/issues')
    const sensitive = await bundle(`export { registerSensitive } from './sensitive'`, 'production')
    expect(sensitive).toContain('WeakSet')
    const echo = await bundle(`export { formEcho } from './echo'`, 'production')
    expect(echo).toContain('WeakSet')
    expect(echo).toContain('.echo(')
  })
})
