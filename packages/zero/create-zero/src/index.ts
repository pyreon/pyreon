import { readdirSync } from 'node:fs'
import { performance } from 'node:perf_hooks'
import { createTerm, exitAfterFlush, finding, formatElapsed, plural } from '@pyreon/ansi'
import * as p from './ui'
import { type CliArgs, helpText, parseArgs } from './args'
import { OWN_VERSION } from './own-version'
import { detectPackageManager, nextSteps } from './package-manager'
import { runPrompts } from './prompts'
import { scaffold } from './scaffold'

/** Names the tool in its own output. The command to run it is `COMMAND` in `args.ts`. */
const TOOL = 'create-zero'

/** Files (not directories) under `dir`, recursively. */
function countFiles(dir: string): number {
  return readdirSync(dir, { recursive: true, withFileTypes: true }).filter((e) => e.isFile()).length
}

async function main() {
  let args: CliArgs
  try {
    args = parseArgs(process.argv.slice(2))
  } catch (err) {
    const t = createTerm({ isTTY: process.stderr.isTTY === true })
    // The parser's own "Run with --help" tail becomes the fix: line.
    const message = (err instanceof Error ? err.message : String(err)).replace(/\s*Run with --help for usage\.?$/, '')
    console.error(
      finding(t, { severity: 'error', source: TOOL, message, fix: 'run bunx @pyreon/create-zero --help for usage' }, { indent: 0, width: t.width }).join('\n'),
    )

    return exitAfterFlush(2)
  }

  if (args.help) {
    console.log(helpText())
    return exitAfterFlush(0)
  }

  // Rule 1: the first line names what ran, and its version.
  p.intro(TOOL, OWN_VERSION)

  const config = await runPrompts(args)

  const s = p.spinner()
  s.start('Scaffolding project...')

  // Only the scaffold itself is timed: the prompts before it wait on a person.
  const started = performance.now()
  await scaffold(config)
  const elapsed = performance.now() - started

  s.stop('Project scaffolded')

  // Next steps
  const pm = config.packageManager ?? detectPackageManager(process.env.npm_config_user_agent)
  p.note(nextSteps(config.name, pm, config.template).join('\n'), 'Next steps')

  // The verdict: what was created, how many files are in it, how long it took.
  // `runPrompts` refuses an existing directory, so every file counted here
  // was written by this run.
  p.outro(`created ${config.name}`, {
    status: 'ok',
    meta: [plural(countFiles(config.targetDir), 'file'), formatElapsed(elapsed)],
  })
}

main().catch((err) => {
  // Ctrl-C at a prompt and a failed scaffold both land here; either way the
  // last line says what happened (rule 1), with the stack dim beneath.
  const t = createTerm({ isTTY: process.stderr.isTTY === true })
  const message = err instanceof Error ? err.message : String(err)
  const stack = err instanceof Error && err.stack ? err.stack.split('\n').filter((l) => /^\s+at /.test(l)) : []
  console.error(
    [
      ...finding(t, { severity: 'error', source: 'create-zero', message: `scaffold failed: ${message}` }, { indent: 0, width: t.width }),
      ...stack.map((l) => t.dim(`   ${l.trim()}`)),
    ].join('\n'),
  )
  void exitAfterFlush(1)
})
