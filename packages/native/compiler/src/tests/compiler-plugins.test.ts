import { chartsCompiler, chartsPlugin } from './charts-plugin'
import { hooksPlugin } from './first-party-plugins'
import { madeElement } from '../binding'
import { createCompiler, transform, SUPPORTED_PLUGIN_API_VERSIONS, NATIVE_COMPILER_PLUGIN_API_VERSION, swiftBackend, type CompilerModule, type CompilerPlugin } from '../index'
import { parsePyreon } from '../parse'
import { isKotlincAvailable, isSwiftcAvailable, isSwiftUIAvailable, validateKotlin, validateSwiftTypecheck, validateSwiftWithStubs } from '../validate'
const APP = 'export function Example() { return <Text>hello</Text> }'
const BADGE = 'declare function ReleaseBadge(): null\nexport function Example() { return <ReleaseBadge /> }'

const plugin = (extra: Partial<CompilerPlugin> = {}): CompilerPlugin => ({
  name: 'test',
  apiVersion: 2,
  ...extra,
})
const badge: CompilerPlugin<never> = {
  name: 'release-badge',
  apiVersion: 2,
  transformIR(module) {
    for (const component of module.components) {
      const expr = component.returnExpr
      if (expr.kind === 'jsx-element' && expr.tag === 'ReleaseBadge') {
        component.returnExpr = madeElement('Text', [], [{ kind: 'text', value: 'Ready for release' }], expr)
      }
    }
  },
}
describe('instance-owned compiler plugins', () => {
  it('preserves the default API and freezes built-in targets', () => {
    const compiler = createCompiler()
    expect(compiler.targets).toEqual(['swift', 'kotlin'])
    expect(Object.isFrozen(compiler.targets)).toBe(true)
    expect(Object.isFrozen(compiler)).toBe(true)
    for (const target of compiler.targets)
      expect(compiler.transform(APP, { target })).toEqual(transform(APP, { target }))
  })
  it.each(['swift', 'kotlin'] as const)('lowers a custom component into real %s code', (target) => {
    const output = createCompiler({ plugins: [badge] }).transform(BADGE, {
      target,
      filename: 'Example.tsx',
    })
    expect(output.code).toContain('Ready for release')
    expect(output.warnings).toEqual([])
    if (!(target === 'swift' ? isSwiftcAvailable() : isKotlincAvailable())) return
    const validate = target === 'swift' ? validateSwiftWithStubs : validateKotlin
    expect(
      validate(transform(BADGE, { target }).code).ok,
      'negative control without plugin must fail',
    ).toBe(false)
    const result = validate(output.code)
    expect(result.ok, result.error).toBe(true)
  })
  describe.skipIf(!isSwiftUIAvailable())('real Apple SDK', () => {
    it('compiles the extension', () => {
      const output = createCompiler({ plugins: [badge] }).transform(BADGE, { target: 'swift' })
      expect(validateSwiftTypecheck(transform(BADGE, { target: 'swift' }).code).ok).toBe(false)
      const verdict = validateSwiftTypecheck(output.code)
      expect(verdict.ok, verdict.error).toBe(true)
      expect(verdict.skipped).not.toBe(true)
    })
  })
  it('runs every source transform before runtime preparation', () => {
    const order: string[] = []
    const compiler = createCompiler({
      plugins: [
        chartsPlugin,
        plugin({
          name: 'first',
          prepareIR: () => {
            order.push('prepare-first')
          },
          transformIR: () => {
            order.push('transform-first')
          },
        }),
        plugin({
          name: 'second',
          transformIR(module) {
            order.push('transform-second')
            module.structs[0]!.name = 'UserSlice'
          },
          prepareIR: () => {
            order.push('prepare-second')
          },
        }),
      ],
    })
    const result = compiler.transform(
      "import '@pyreon/charts'; interface Slice { value: number }; " + APP,
      { target: 'swift' },
    )
    expect(order).toEqual([
      'transform-first',
      'transform-second',
      'prepare-first',
      'prepare-second',
    ])
    expect(result.warnings.some((w) => w.includes('SHADOWS'))).toBe(false)
  })
  it('registers an inferred custom target that delegates to Swift', () => {
    const compiler = createCompiler({
      plugins: [
        {
          name: 'preview',
          apiVersion: 2,
          backends: [
            {
              target: 'preview' as const,
              emit(module, context) {
                context.warn('preview backend')
                return swiftBackend.emit(module, context)
              },
            },
          ],
        },
      ],
    })
    expectTypeOf<Parameters<typeof compiler.transform>[1]['target']>().toEqualTypeOf<
      'swift' | 'kotlin' | 'preview'
    >()
    const result = compiler.transform(APP, { target: 'preview' })
    expect(result.code).toBe(transform(APP, { target: 'swift' }).code)
    expect(result.warnings).toEqual([
      '[Pyreon] plugin "preview" backend "preview": preview backend',
    ])
  })
  it('snapshots callback registrations and freezes context options', () => {
    const pass = vi.fn((_module, context) => {
      expect(Object.isFrozen(context.options)).toBe(true)
      expect(Object.isFrozen(context.options.fonts)).toBe(true)
      context.warn('original')
    })
    const mutable = { name: 'snapshot', apiVersion: 2 as const, transformIR: pass }
    const plugins = [mutable]
    const compiler = createCompiler({ plugins })
    plugins.length = 0
    mutable.transformIR = vi.fn()
    const options = { target: 'swift' as const, fonts: { Font: 'Font-Regular' } }
    expect(compiler.transform(APP, options).warnings).toEqual([
      '[Pyreon] plugin "snapshot": original',
    ])
    expect(options.fonts).toEqual({ Font: 'Font-Regular' })
    expect(pass).toHaveBeenCalledOnce()
  })
  it.each(['swift', 'kotlin'] as const)(
    'keeps %s namespace and options stable when a pass mutates caller options',
    (target) => {
      const source =
        'export function Example() { const rows = Array.from({ length: 3 }, (_, i) => ({ id: i, label: `Row ${i}` })); return <For each={rows} by={(r) => r.id}>{(r) => <Text>{r.label}</Text>}</For> }'
      const options: {
        target: 'swift' | 'kotlin'
        filename?: string
        fonts: Record<string, string>
      } = { target, filename: 'Outer.tsx', fonts: { Brand: 'Original' } }
      const baseline = transform(source, options)
      const compiler = createCompiler({
        plugins: [
          plugin({
            transformIR(_module, context) {
              delete options.filename
              options.target = target === 'swift' ? 'kotlin' : 'swift'
              options.fonts.Brand = 'Changed'
              expect(context.options.filename).toBe('Outer.tsx')
              expect(context.options.target).toBe(target)
              expect(context.options.fonts).toEqual({ Brand: 'Original' })
            },
          }),
        ],
      })
      const actual = compiler.transform(source, options)
      expect(baseline.code).toMatch(/__Obj0_[a-z0-9]+/)
      expect(actual).toEqual(baseline)
    },
  )
  it('reads each declared option getter once, including inherited options', () => {
    const reads = { target: 0, filename: 0, fonts: 0 }
    const prototype = {
      get target() {
        reads.target++
        return 'swift' as const
      },
      get filename() {
        reads.filename++
        return 'Outer.tsx'
      },
      get fonts() {
        reads.fonts++
        return { Brand: 'Original' }
      },
    }
    const options = Object.create(prototype) as typeof prototype
    const expected = transform(APP, {
      target: 'swift',
      filename: 'Outer.tsx',
      fonts: { Brand: 'Original' },
    })
    expect(createCompiler().transform(APP, options)).toEqual(expected)
    expect(reads).toEqual({ target: 1, filename: 1, fonts: 1 })
  })
  it('isolates cached plugin IR from subsequent passes and compilers', () => {
    const shared = parsePyreon(APP)
    const compiler = createCompiler({
      plugins: [
        plugin({ transformIR: () => shared }),
        plugin({
          name: 'mutator',
          prepareIR(module) {
            module.components[0]!.name = 'Modified'
          },
        }),
      ],
    })
    const first = compiler.transform(APP, { target: 'swift' })
    expect(first.code).toContain('Modified')
    expect(shared.components[0]!.name).toBe('Example')
    compiler.transform(APP, { target: 'kotlin' })
    expect(compiler.transform(APP, { target: 'swift' })).toEqual(first)
    expect(createCompiler().transform(APP, { target: 'swift' })).toEqual(
      transform(APP, { target: 'swift' }),
    )
  })
  it('isolates runtime chart declarations from custom passes', () => {
    const source = "import '@pyreon/charts'; " + APP
    const baseline = chartsCompiler.transform(source, { target: 'swift' })
    createCompiler({
      plugins: [
        chartsPlugin,
        plugin({
          prepareIR(module) {
            for (const struct of module.structs) struct.name = 'Changed'
          },
        }),
      ],
    }).transform(source, { target: 'swift' })
    expect(chartsCompiler.transform(source, { target: 'swift' })).toEqual(baseline)
  })
  it('does not retain warnings across calls', () => {
    const compiler = createCompiler({
      plugins: [
        plugin({
          transformIR(_module, context) {
            if (context.source.includes('hello')) context.warn('hello')
          },
        }),
      ],
    })
    expect(compiler.transform(APP, { target: 'swift' }).warnings).toEqual([
      '[Pyreon] plugin "test": hello',
    ])
    expect(compiler.transform(APP.replace('hello', 'bye'), { target: 'swift' }).warnings).toEqual(
      [],
    )
  })
  it('restores the module namespace after backend exceptions', () => {
    const compiler = createCompiler({
      plugins: [
        plugin({
          backends: [
            {
              target: 'broken',
              emit() {
                throw new Error('backend fault')
              },
            },
          ],
        }),
      ],
    })
    const objects =
      'export function Example() { const rows = Array.from({ length: 3 }, (_, i) => ({ id: i, label: `Row ${i}` })); return <For each={rows} by={(r) => r.id}>{(r) => <Text>{r.label}</Text>}</For> }'
    const baseline = transform(objects, { target: 'swift' })
    expect(baseline.code).toMatch(/struct __Obj\d+: Codable/)
    expect(() => compiler.transform(objects, { target: 'broken', filename: 'Broken.tsx' })).toThrow(
      /plugin "test" backend "broken" failed in emit: backend fault/,
    )
    expect(transform(objects, { target: 'swift' })).toEqual(baseline)
  })
  it('permits nested compilation in a source pass', () => {
    const compiler = createCompiler({
      plugins: [
        plugin({
          transformIR() {
            transform(APP, { target: 'kotlin', filename: 'Inner.tsx' })
          },
        }),
      ],
    })
    expect(compiler.transform(APP, { target: 'swift', filename: 'Outer.tsx' })).toEqual(
      transform(APP, { target: 'swift', filename: 'Outer.tsx' }),
    )
  })
  it.each([
    [{ plugins: {} }, /plugins must be an array/],
    [{ plugins: [null] }, /nonempty name/],
    [{ plugins: [plugin({ name: '' })] }, /nonempty name/],
    [{ plugins: [plugin(), plugin()] }, /Duplicate native compiler plugin/],
    [{ plugins: [{ ...plugin(), apiVersion: 3 }] }, /supports API 2/],
    [{ plugins: [plugin({ transformIR: 1 as never })] }, /transformIR must be/],
    [{ plugins: [plugin({ prepareIR: 1 as never })] }, /prepareIR must be/],
    [{ plugins: [plugin({ backends: {} as never })] }, /backends must be an array/],
    [{ plugins: [plugin({ backends: [null as never] })] }, /nonempty target/],
    [
      {
        plugins: [plugin({ backends: [{ target: '', emit: () => ({ code: '', warnings: [] }) }] })],
      },
      /nonempty target/,
    ],
    [
      {
        plugins: [
          plugin({ backends: [{ target: 'swift', emit: () => ({ code: '', warnings: [] }) }] }),
        ],
      },
      /Duplicate native compiler target/,
    ],
  ])('rejects invalid registration %#', (config, error) => {
    expect(() => createCompiler(config as never)).toThrow(error)
  })
  it.each([
    plugin({ transformIR: () => ({}) as CompilerModule }),
    plugin({ transformIR: () => ({ ...parsePyreon(APP), aliasImports: {} }) as never }),
    plugin({ transformIR: () => ({ ...parsePyreon(APP), warnings: [1] }) as never }),
    plugin({ transformIR: () => ({ ...parsePyreon(APP), imports: [1] }) as never }),
    plugin({ transformIR: () => Promise.reject(new Error('async rejection')) as never }),
    plugin({ prepareIR: () => Promise.resolve() as never }),
    plugin({
      transformIR: () => {
        throw new Error('pass fault')
      },
    }),
    plugin({
      transformIR(_module, context) {
        context.warn(1 as never)
      },
    }),
  ])('attributes malformed/asynchronous pass failures %#', (extension) => {
    expect(() =>
      createCompiler({ plugins: [extension] }).transform(APP, { target: 'swift' }),
    ).toThrow(/plugin "test" failed in (transformIR|prepareIR)/)
  })
  it.each([
    () => null,
    () => ({ code: 1, warnings: [] }),
    () => ({ code: '', warnings: [1] }),
    () => ({ code: '', warnings: null }),
    () => Promise.reject(new Error('async backend')),
  ])('rejects malformed/asynchronous backend results %#', (emit) => {
    const compiler = createCompiler({
      plugins: [plugin({ backends: [{ target: 'bad', emit: emit as never }] })],
    })
    expect(() => compiler.transform(APP, { target: 'bad' })).toThrow(/backend "bad" failed in emit/)
  })
})

describe('API 2 protocol fields', () => {
  it('rejects an old plugin that imports the legacy version constant from the new compiler', () => {
    const oldPlugin = { name: 'legacy-runtime-version-import', apiVersion: NATIVE_COMPILER_PLUGIN_API_VERSION, transformIR() { throw new Error('old IR must not run') } }
    expect(() => createCompiler({ plugins: [oldPlugin as unknown as CompilerPlugin] })).toThrow('requires API 1; this compiler supports API 2')
    expect(NATIVE_COMPILER_PLUGIN_API_VERSION).toBe(1)
  })

  it('publishes the supported version set and still says what to update', () => {
    expect(SUPPORTED_PLUGIN_API_VERSIONS).toEqual([2])
    expect(() => createCompiler({ plugins: [{ ...plugin(), apiVersion: 3 as never }] })).toThrow(
      /requires API 3; this compiler supports API 2\. Update the plugin and compiler together\./,
    )
  })
  it('accepts services/modules/requires/builtIn without changing the emit', () => {
    const extended = plugin({
      services: { useThing: { swift: 'PyreonThing()', kotlin: ['val {id} = remember { PyreonThing() }'] } },
      modules: ['@acme/thing'],
      requires: ['@pyreon/charts'],
      builtIn: false,
    })
    expect(createCompiler({ plugins: [chartsPlugin, extended] }).transform(APP, { target: 'kotlin' })).toEqual(
      transform(APP, { target: 'kotlin' }),
    )
  })
  it('hands the registry to every pass', () => {
    let seen: ReadonlySet<string> | undefined
    createCompiler({
      plugins: [hooksPlugin, plugin({ transformIR: (_m, context) => void (seen = new Set(context.services.keys())) })],
    }).transform(APP, { target: 'swift' })
    expect(seen?.has('useShare')).toBe(true)
  })
})
