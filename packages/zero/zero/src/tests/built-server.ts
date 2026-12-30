import { execFileSync } from 'node:child_process'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

/** The start page of the app in `root`, from its built server. In a process of its own: a test has a server renderer already. */
export function askBuiltServer(root: string): string {
  const entry = pathToFileURL(join(root, 'dist/server/entry-server.js')).href
  const script = `const handler = (await import(${JSON.stringify(entry)})).default
process.stdout.write(await (await handler(new Request('http://localhost/'))).text())`

  return execFileSync('node', ['--input-type=module', '-e', script], { encoding: 'utf8', env: { ...process.env, NODE_ENV: 'production' } })
}
