/**
 * The native verdict is HONEST (audit G1/G2/G4/G5/G6).
 *
 *  - G1: a warning is classified by what it SAYS happened, so a verbatim
 *    reproduction is fatal — only `does NOT compile` used to be.
 *  - G2: a dropped part is `partial`, per declaration, not `lowers`. A field that only the native SCHEMA leaves out
 *    is not: an answer is decoded into the model's type, which has it, so it is named as `unchecked`.
 *  - G4: identical warnings give identical verdicts on both targets.
 *  - G5: non-object models are inlined, so an array model no longer reaches
 *    PMTC as a verbatim `s.array(...)` / `zodSchema(z.array(...))`.
 *  - G6: the schema binding no longer shares its type's name, which Swift and
 *    Kotlin (one namespace) rejected as a redeclaration.
 *  - a real compile, when a toolchain is present, outranks every heuristic.
 */
import {
  isKotlincAvailable,
  isSwiftcAvailable,
  transform,
  validateKotlin,
  validateKotlinFiles,
  validateSwiftFilesWithStubs,
  validateSwiftWithStubs,
} from './native-plugins'
import { resolveConfig } from '../core/config'
import { generate } from '../core/generate'
import { classifyWarning, verifyNative, worstVerdict } from '../verify/lower'

const file = { path: 'x.native.tsx', contents: 'const a = s.object({})\nuseQuery' }
const fake = (warnings: string[], code = 'PyreonZodSchema_a PyreonQuery<') => () => ({ code, warnings })

describe('warning classes', () => {
  it('classify by what PMTC says happened', () => {
    expect(classifyWarning('`zodSchema` declaration `Pets`: … is reproduced VERBATIM — the native build then fails on a symbol')).toBe('fatal')
    expect(classifyWarning('Declaration q: useQuery without a response type … which does NOT compile')).toBe('fatal')
    expect(classifyWarning('useDroppable declaration `zone`: `canDrop` must be a one-parameter arrow — dropping.')).toBe('dropped')
    expect(classifyWarning('null declaration `Pet`: field `category` has unsupported shape — dropping.')).toBe('unchecked')
    expect(classifyWarning('s declaration `Pet`: every field was dropped (`category`), so the native struct has NO fields')).toBe('unchecked')
    // Something that stops the build stays fatal, whatever it is about.
    expect(classifyWarning('s declaration `Pet`: field `class` collides, so the generated Kotlin does NOT compile.')).toBe('fatal')
    expect(classifyWarning('null declaration `Status`: no recognized fields. Falling back to silent-drop.')).toBe('unlowered')
    expect(classifyWarning('something informational')).toBe('info')
  })

  it('a verbatim reproduction is broken, not lowers (G1)', () => {
    const r = verifyNative([file], fake(['`zodSchema` declaration `Pets`: the schema argument is not an inline literal, so … reproduced VERBATIM']))
    expect(r.files.map((f) => f.verdict)).toEqual(['broken', 'broken'])
    expect(r.files[0]?.declarations).toEqual([expect.objectContaining({ name: 'Pets', verdict: 'broken' })])
  })

  it('a dropped part is partial, named per declaration (G2)', () => {
    const r = verifyNative([file], fake(['useDroppable declaration `zone`: `canDrop` must be a one-parameter arrow — dropping.']))
    expect(r.files.map((f) => f.verdict)).toEqual(['partial', 'partial'])
    expect(r.files[0]?.declarations[0]).toMatchObject({ name: 'zone', verdict: 'partial' })
    expect(worstVerdict(r)).toBe('partial')
  })

  it('a field that only the schema leaves out keeps the verdict, and is named once', () => {
    const r = verifyNative(
      [file],
      fake([
        'null declaration `Pet`: field `tags` is z.array() with an unsupported inner type … Dropping field.',
        'null declaration `Pet`: field `tags` (array element): `.nullable()` on an array element … is NOT lowered to native',
        'null declaration `Pet`: every field was dropped (`tags`), so the native struct has NO fields',
      ]),
    )
    expect(r.files.map((f) => [f.verdict, f.unchecked])).toEqual([
      ['lowers', ['Pet.tags']],
      ['lowers', ['Pet.tags']],
    ])
    expect(r.files[0]?.declarations).toEqual([])
    expect(r.files[0]?.warnings).toHaveLength(3)
    expect(worstVerdict(r)).toBe('lowers')
    expect(verifyNative([file], fake([])).files[0]).not.toHaveProperty('unchecked')
  })

  it('a file of endpoints alone lowers: each of them is web-only, so the output has no marker', () => {
    const endpoints = { path: 'things.native.tsx', contents: `const api = createHttp({ baseUrl: 'https://x.test' })\n\nexport const ping = api.endpoint('GET /ping')\n` }
    const silent = () => ({ code: '', warnings: [] })
    expect(verifyNative([endpoints], silent).files.map((f) => f.verdict)).toEqual(['lowers', 'lowers'])
    // A warning, or anything that asks for native code, is still looked at.
    expect(verifyNative([endpoints], () => ({ code: '', warnings: ['something'] })).files[0]?.verdict).toBe('web-only')
    expect(verifyNative([{ ...endpoints, contents: `${endpoints.contents}export const q = () => useQuery(() => ping.query())\n` }], silent).files[0]?.verdict).toBe('web-only')
    expect(verifyNative([{ ...endpoints, contents: 'export const x = 1\n' }], silent).files[0]?.verdict).toBe('broken')
  })

  it('identical warnings give identical verdicts on both targets (G4)', () => {
    const r = verifyNative([file], fake(['null declaration `Status`: no recognized fields. Falling back to silent-drop.']))
    expect(new Set(r.files.map((f) => f.verdict)).size).toBe(1)
  })

  it('a failed compile outranks the heuristics; a skipped one is reported as such', () => {
    const failing = () => ({ ok: false, error: 'Input.swift:1:1: error: invalid redeclaration of \'Pet\'' })
    const skipped = () => ({ ok: true, skipped: true, skipReason: 'kotlinc not found' })
    const r = verifyNative([file], fake([]), { swift: failing, kotlin: skipped })
    expect(r.files.find((f) => f.target === 'swift')).toMatchObject({ verdict: 'broken', compiled: { ok: false, errors: ["invalid redeclaration of 'Pet'"] } })
    expect(r.files.find((f) => f.target === 'kotlin')).toMatchObject({ verdict: 'lowers', compiled: { skipped: 'kotlinc not found' } })
  })
})

describe('all modules compiled TOGETHER', () => {
  const two = [file, { path: 'y.native.tsx', contents: file.contents }]

  it('hands every module of a target to the multi-file compiler at once', () => {
    const seen: number[] = []
    const r = verifyNative(two, fake([]), {
      swiftFiles: (codes) => (seen.push(codes.length), { ok: true }),
      kotlinFiles: (codes) => (seen.push(codes.length), { ok: true }),
    })
    expect(seen).toEqual([2, 2])
    expect(r.modules).toEqual([
      { target: 'swift', compiled: { ok: true, errors: [] } },
      { target: 'kotlin', compiled: { ok: true, errors: [] } },
    ])
    expect(worstVerdict(r)).toBe('lowers')
  })

  it('a cross-file collision is BROKEN even though every file compiles alone', () => {
    const r = verifyNative(two, fake([]), {
      swift: () => ({ ok: true }),
      swiftFiles: () => ({ ok: false, error: "Input1.swift:3:6: error: invalid redeclaration of 'PyreonSchemaError'" }),
    })
    expect(r.files.every((f) => f.verdict === 'lowers')).toBe(true)
    expect(r.modules?.[0]).toEqual({
      target: 'swift',
      compiled: { ok: false, errors: ["invalid redeclaration of 'PyreonSchemaError'"] },
    })
    expect(worstVerdict(r)).toBe('broken')
  })

  it('a single module has no module-set check (it would repeat the per-file one)', () => {
    const r = verifyNative([file], fake([]), { swiftFiles: () => ({ ok: false }) })
    expect(r.modules).toBeUndefined()
  })
})

const PETSTORE = JSON.stringify({
  openapi: '3.0.0',
  info: { title: 'Petstore', version: '1' },
  servers: [{ url: 'https://petstore.test/v1' }],
  paths: {
    '/pets': { get: { operationId: 'listPets', tags: ['pets'], responses: { '200': { description: 'x', content: { 'application/json': { schema: { $ref: '#/components/schemas/Pets' } } } } } } },
    '/pets/{petId}': { get: { operationId: 'showPetById', tags: ['pets'], parameters: [{ name: 'petId', in: 'path', required: true, schema: { type: 'string' } }], responses: { '200': { description: 'x', content: { 'application/json': { schema: { $ref: '#/components/schemas/Pet' } } } } } } },
  },
  components: {
    schemas: {
      Pet: { type: 'object', required: ['id', 'name'], properties: { id: { type: 'integer' }, name: { type: 'string' }, tag: { type: 'string' } } },
      // An ARRAY model — the OAI petstore's own shape (G5).
      Pets: { type: 'array', items: { $ref: '#/components/schemas/Pet' } },
    },
  },
})

describe('the OAI petstore shape, through the real compiler', () => {
  for (const validator of ['pyreon', 'zod'] as const) {
    const mod = generate(PETSTORE, resolveConfig({ input: 'x', target: 'multiplatform', validator })).files.find(
      (f) => f.path === 'pets.native.tsx',
    )

    it(`${validator}: no verbatim reproduction; value and type share a name and still lower`, () => {
      expect(mod).toBeDefined()
      const src = mod?.contents ?? ''
      // G5: the array model is inlined, never declared as a schema const.
      expect(src).not.toMatch(/export const Pets =/)
      // G6: the schema binding shares the type's name, as on the web. PMTC
      // separates the pair (the value becomes `PetValue` in the emitted
      // file); the compile verdict below is what proves it lowers.
      expect(src).toContain('export const Pet =')
      expect(src).toContain('export type Pet =')
      for (const target of ['swift', 'kotlin'] as const) {
        const out = transform(src, { target })
        expect(out.warnings.filter((w) => classifyWarning(w) === 'fatal'), target).toEqual([])
      }
    })

    describe.skipIf(!isKotlincAvailable())('kotlinc', () => {
      it(`${validator}: the Kotlin module compiles`, () => {
        const r = validateKotlin(transform(mod?.contents ?? '', { target: 'kotlin' }).code)
        expect(r.ok, String((r as { error?: string }).error ?? '')).toBe(true)
      })
    })

    describe.skipIf(!isSwiftcAvailable())('swiftc', () => {
      it(`${validator}: Swift no longer fails on the schema or the model name`, () => {
        const r = validateSwiftWithStubs(transform(mod?.contents ?? '', { target: 'swift' }).code)
        const errors = String((r as { error?: string }).error ?? '')
        expect(errors).not.toMatch(/invalid redeclaration|cannot find 'zodSchema'|cannot find 's' in scope|cannot find type 'Pets'/)
      })
    })
  }
})

// Two tags → two schema-bearing native modules. Each compiled cleanly on its
// own while BOTH declared `PyreonSchemaError`, so the app — which builds them
// into one target — did not. Only compiling them together asks that question.
const TWO_TAGS = JSON.stringify({
  openapi: '3.0.0',
  info: { title: 'Shelter', version: '1' },
  servers: [{ url: 'https://shelter.test/v1' }],
  paths: {
    '/pets': { get: { operationId: 'listPets', tags: ['pets'], responses: { '200': { description: 'x', content: { 'application/json': { schema: { type: 'array', items: { $ref: '#/components/schemas/Pet' } } } } } } } },
    '/owners': { get: { operationId: 'listOwners', tags: ['owners'], responses: { '200': { description: 'x', content: { 'application/json': { schema: { type: 'array', items: { $ref: '#/components/schemas/Owner' } } } } } } } },
  },
  components: {
    schemas: {
      Pet: { type: 'object', required: ['id', 'name'], properties: { id: { type: 'string' }, name: { type: 'string', minLength: 1 } } },
      Owner: { type: 'object', required: ['id', 'email'], properties: { id: { type: 'string' }, email: { type: 'string', format: 'email' } } },
    },
  },
})

describe('two schema-bearing modules, compiled together through the real compiler', () => {
  for (const validator of ['pyreon', 'zod'] as const) {
    const files = generate(TWO_TAGS, resolveConfig({ input: 'x', target: 'multiplatform', validator })).files
    const compile = {
      swift: validateSwiftWithStubs,
      kotlin: validateKotlin,
      swiftFiles: validateSwiftFilesWithStubs,
      kotlinFiles: validateKotlinFiles,
    }

    it(`${validator}: two native modules are generated`, () => {
      expect(files.filter((f) => f.path.endsWith('.native.tsx')).length).toBe(2)
    })

    describe.skipIf(!isSwiftcAvailable() && !isKotlincAvailable())('swiftc / kotlinc', () => {
      it(`${validator}: every module set compiles`, () => {
        const r = verifyNative(files, transform, compile)
        expect(r.modules?.length).toBe(2)
        for (const m of r.modules ?? []) {
          if ('skipped' in m.compiled) continue
          expect(m.compiled.errors, m.target).toEqual([])
          expect(m.compiled.ok, m.target).toBe(true)
        }
      }, 600_000)
    })
  }
})
