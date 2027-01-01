// @vitest-environment node
// The delay of a timer hook on iOS and Android: a number that is known when the app is built counts, however it is written.
// Run through the real `pyreon-native check` with the plugin of this package.
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createCompiler, type EmitOptions, type NativeCompiler } from '@pyreon/native-compiler'
import { reactivityPlugin } from '@pyreon/reactivity/native-plugin'
import hooksPlugin from '../native-plugin'

/** `pyreon-native check`, by its path: `@pyreon/native-cli` is no dependency of this package. */
type Check = (options: { source: string; compiler: Pick<NativeCompiler, 'transform'> }) => { findings: { target: string; message: string }[] }
const { check } = (await import(join(import.meta.dirname, '../../../../native/cli/src/check.ts'))) as { check: Check }

const compiler = createCompiler({ plugins: [reactivityPlugin, hooksPlugin] })

/** The app with `call` in its component, checked: what is reported, and the delays in the code of each platform. */
function run(call: string, top = '', inner = '') {
  const source = mkdtempSync(join(tmpdir(), 'pyreon-delay-'))
  const delays = { swift: [] as string[], kotlin: [] as string[] }
  writeFileSync(
    join(source, 'Poll.tsx'),
    `import { useDebouncedCallback, useDebouncedValue, useInterval, useThrottledCallback, useTimeout } from '@pyreon/hooks'
import { Text } from '@pyreon/primitives'
import { signal } from '@pyreon/reactivity'
${top}
export function Poll(props: { ms: number }) {
  const n = signal(0)
  const tick = () => n.update((v) => v + 1)
  ${inner}
  ${call}
  return <Text>{n()}</Text>
}
`,
  )
  const transform = (text: string, options: EmitOptions) => {
    const result = compiler.transform(text, options)
    const written = options.target === 'swift' ? /nanoseconds: (\d+)_000_000\)|(?:delayMs|waitMs): (\d+)/g : /delay\((\d+)L\)|>\((\d+)L, Pyreon/g
    delays[options.target] = [...result.code.matchAll(written)].map((match) => match[1] ?? match[2] ?? '')

    return result
  }
  const findings = check({ source, compiler: { transform } }).findings.map((finding) => finding.message)
  rmSync(source, { recursive: true, force: true })

  return { findings, ...delays }
}

const known = (ms: string) => ({ findings: [], swift: [ms], kotlin: [ms] })

describe('the delay of a timer hook on iOS and Android', () => {
  it.each(['useInterval(() => tick(), WAIT)', 'useTimeout(() => tick(), WAIT)'])('a constant of the file counts: %s', (call) => {
    expect(run(call, 'const WAIT = 5000')).toEqual(known('5000'))
  })

  it.each([
    'const late = useDebouncedValue(() => n(), WAIT)',
    'const save = useDebouncedCallback(() => tick(), WAIT)',
    'const move = useThrottledCallback(() => tick(), WAIT)',
  ])('also for %s', (call) => {
    expect(run(call, 'const WAIT = 300')).toEqual(known('300'))
  })

  it.each([
    ['a constant of the component', 'wait', '', 'const wait = 250', '250'],
    ['the one of the component, where both have the name', 'WAIT', 'const WAIT = 5000', 'const WAIT = 7', '7'],
    ['a calculation', '5 * SECOND', 'const SECOND = 1_000', '', '5000'],
    ['a constant that holds one', 'WAIT', 'const SECOND = 1000\nconst WAIT = (SECOND * 3 + 500 - 100) / 2', '', '1700'],
    ['no fraction, as in a browser', '1000 / 60', '', '', '16'],
    ['nothing below 0, as in a browser', '-5', '', '', '0'],
  ])('%s', (_name, delay, top, inner, ms) => {
    expect(run(`useInterval(() => tick(), ${delay})`, top, inner)).toEqual(known(ms))
  })

  it('a timer that pauses in its callback builds', () => {
    expect(run('useInterval(() => { if (!paused()) tick() }, 1000)', '', 'const paused = signal(false)')).toEqual(known('1000'))
  })

  it.each([
    ['a prop', 'props.ms', ''],
    ['a signal', 'n()', ''],
    ['a function', '() => 1000', ''],
    ['a variable that the app changes', 'wait', 'let wait = 5000\nexport function slower() { wait = 9000 }'],
    ['a number that is none', '1 / 0', ''],
    ['another operator', '2 ** 10', ''],
    ['a field of an object', 'TIMES.poll', 'const TIMES = { poll: 5000 }'],
    ['two constants that need each other', 'A', 'const A: number = B * 2\nconst B: number = A * 2'],
  ])('stops the build for %s', (_name, delay, top) => {
    for (const hook of ['useInterval', 'useTimeout']) {
      const { findings, swift, kotlin } = run(`${hook}(() => tick(), ${delay})`, top)
      expect(findings).toHaveLength(2)
      for (const finding of findings) expect(finding).toContain(`${hook}() needs a delay that is known when the app is built`)
      expect([...swift, ...kotlin]).toEqual([])
    }
  })

  it.each([
    'const late = useDebouncedValue(() => n(), props.ms)',
    'const save = useDebouncedCallback(() => tick(), props.ms)',
    'const move = useThrottledCallback(() => tick(), props.ms)',
  ])('says that a constant counts too: %s', (call) => {
    const { findings, swift, kotlin } = run(call)
    expect(findings).toHaveLength(2)
    for (const finding of findings) expect(finding).toContain('a numeric literal to bake into the native schedule, or a constant that holds one')
    expect([...swift, ...kotlin]).toEqual([])
  })

  it('only warns for `null`: that timer does not run in a browser either', () => {
    const { findings, swift, kotlin } = run('useInterval(() => tick(), null)')
    expect(findings).toHaveLength(2)
    for (const finding of findings) expect(finding).toContain('a null/paused delay')
    expect([...swift, ...kotlin]).toEqual([])
  })
})
