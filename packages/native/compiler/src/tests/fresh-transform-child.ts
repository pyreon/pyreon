// Child process of `emitter-state-reset.test.ts`: transforms ONE source, read from stdin, on both targets, in a
// process that has compiled nothing before it, and prints the results as JSON. That is the reference every
// in-process transform must match, whatever the process compiled first.
import { transform } from './first-party-plugins'

const chunks: Buffer[] = []
process.stdin.on('data', (c: Buffer) => chunks.push(c))

process.stdin.on('end', () => {
  const { source, filename } = JSON.parse(Buffer.concat(chunks).toString('utf8')) as { source: string; filename: string }
  const out: Record<string, { code: string; warnings: string[] }> = {}
  for (const target of ['swift', 'kotlin'] as const) {
    const r = transform(source, { target, filename })
    out[target] = { code: r.code ?? '', warnings: r.warnings }
  }
  process.stdout.write(JSON.stringify(out))
})
