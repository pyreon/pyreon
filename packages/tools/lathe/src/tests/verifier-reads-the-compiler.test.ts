/**
 * The verifier decides by what a warning of the native compiler SAYS. So each sentence of the compiler, and of the
 * library plugins that lower beside it, that says a build fails has to be one the verifier reads so: a sentence it does
 * not know is advice to it, and a module that does not build is reported as `lowers`.
 */
import { readdirSync, readFileSync } from 'node:fs'
import { join, relative } from 'node:path'
import { parseSync } from 'oxc-parser'
import { classifyWarning } from '../verify/lower'

const PACKAGES = join(__dirname, '../../../..')

const sourcesIn = (dir: string): string[] =>
  readdirSync(dir, { recursive: true, encoding: 'utf8' })
    .filter((file) => file.endsWith('.ts') && !/(?:^|[/\\])tests[/\\]|\.(?:test|generated)\.ts$/.test(file))
    .map((file) => join(dir, file))

/** The native plugin of every library that has one. */
const pluginDirs = (): string[] =>
  ['core', 'fundamentals', 'tools', 'ui-system', 'zero'].flatMap((category) =>
    readdirSync(join(PACKAGES, category)).flatMap((name) => {
      const source = join(PACKAGES, category, name, 'src')
      try {
        return readdirSync(source).includes('native-plugin') ? [join(source, 'native-plugin')] : []
      } catch {
        return []
      }
    }),
  )

type Node = { type: string } & Record<string, unknown>

/** What a string expression says, with `…` for each value put into it. */
function textOf(node: Node): string {
  if (node.type === 'Literal') return typeof node.value === 'string' ? node.value : '…'
  if (node.type === 'TemplateLiteral') return (node.quasis as { value: { cooked: string } }[]).map((q) => q.value.cooked).join('…')
  if (node.type === 'BinaryExpression' && node.operator === '+') return textOf(node.left as Node) + textOf(node.right as Node)

  return '…'
}

/** Every text that a file writes: a literal, a template, or several of them joined by `+`. */
function textsIn(file: string): string[] {
  const texts: string[] = []
  const visit = (value: unknown, isPart: boolean): void => {
    if (Array.isArray(value)) return value.forEach((one) => visit(one, false))
    if (value === null || typeof value !== 'object') return
    const node = value as Node
    const isText = typeof node.type === 'string' && textOf(node) !== '…'
    if (isText && !isPart) texts.push(textOf(node))
    for (const child of Object.values(node)) visit(child, isText && node.type === 'BinaryExpression')
  }
  visit(parseSync(file, readFileSync(file, 'utf8')).program.body, false)

  return texts
}

/** Wider than what the verifier reads, so that a new wording is asked about here. "At build time" is no build that fails. */
const SAYS_IT_FAILS =
  /\b(?:not|cannot|never|\w+n't|fails?|refuses)\b(?:\W+\w+){0,3}\W+(?:build|compile|link)\b(?! time)|\b(?:build|compile|link)\b(?:\W+\w+){0,2}\W+(?:fails?|breaks?)\b|\bfails when\b/i

/** Texts that `SAYS_IT_FAILS` finds and that are about something else. */
const ABOUT_SOMETHING_ELSE: readonly string[] = [
  // Where an effect of another file lives.
  'is not compiled by this build',
  // Errors of the Kotlin compiler that the tests keep running.
  'server did not compile',
  'the Compose stubs did not compile',
]

describe('the verifier and the sentences of the native compiler', () => {
  const said = [join(PACKAGES, 'native/compiler/src'), ...pluginDirs()]
    .flatMap(sourcesIn)
    .flatMap((file) => textsIn(file).map((text) => ({ file: relative(PACKAGES, file), text })))
    .filter(({ text }) => SAYS_IT_FAILS.test(text) && !ABOUT_SOMETHING_ELSE.some((part) => text.includes(part)))

  it('finds them', () => {
    expect(said.length).toBeGreaterThan(60)
  })

  it('each one that says a build fails is fatal', () => {
    expect(said.filter(({ text }) => classifyWarning(text) !== 'fatal')).toEqual([])
  })

  it('what is not about the build is not', () => {
    for (const text of [
      'null declaration `Pet`: field `tags` has no native type. Dropping field.',
      'A fractional value (`1.5`) fails the WHOLE decode on iOS and Android.',
      'The button falls back to the default style.',
    ]) expect(classifyWarning(text), text).not.toBe('fatal')
  })
})
