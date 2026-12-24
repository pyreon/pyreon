import { build } from 'vite'

/**
 * The production code of a small app, as Vite builds it. `source` is the app's
 * one module; it imports built files by their absolute path. Packages are not
 * bundled, so what is left is what the app takes from those files.
 */
export async function appCode(source: string): Promise<string> {
  const result = await build({
    configFile: false,
    logLevel: 'silent',
    plugins: [
      {
        name: 'app',
        resolveId: (id) => (id === 'virtual:app' ? '\0app.js' : null),
        load: (id) => (id === '\0app.js' ? source : null),
      },
    ],
    build: { write: false, rolldownOptions: { input: 'virtual:app', external: /^@pyreon\// } },
  })

  return [result]
    .flat()
    .flatMap((r) => ('output' in r ? r.output : []))
    .map((file) => (file.type === 'chunk' ? file.code : ''))
    .join('')
}
