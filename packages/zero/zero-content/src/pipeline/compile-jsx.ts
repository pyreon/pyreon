/**
 * Compile a page module's JSX to `h(tag, props, ...children)` calls.
 *
 * Downstream tooling sees the original `.md`/`.mdx` extension and runs no JSX
 * transform of its own, so the module has to leave here as plain JS. Pyreon's
 * `h` takes the classic call shape, and a page holds no user-written
 * signal-driven JSX (structural wrappers around compiled prose), so the
 * `@pyreon/vite-plugin` compile is not needed.
 *
 * `tsconfig: false`: the output must not depend on the app's own `jsx`,
 * `target` or `verbatimModuleSyntax` settings.
 *
 * `vite` is a peer, so it loads here and not with the module: a production
 * install without Vite can still import the package's entries.
 */
export async function compileJsx(code: string, filename: string): Promise<string> {
  const { transformWithOxc } = await import('vite')
  const compiled = await transformWithOxc(code, filename, {
    lang: 'tsx',
    jsx: { runtime: 'classic', pragma: 'h', pragmaFrag: 'Fragment' },
    target: 'esnext',
    sourcemap: false,
    tsconfig: false,
  })

  return `import { h, Fragment } from '@pyreon/core'\n${compiled.code}`
}
