/**
 * `form-register-name-last`: a `name` written before a `register()` spread moves behind it, because the bag of
 * `register()` has a `name` of its own since `@pyreon/form` 0.60.
 */
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import { CODEMODS, selectCodemods } from '../codemods'
import { applyCodemod } from '../codemods/apply'
import { formRegisterNameLast } from '../codemods/form-register-name-last'
import { upgrade } from '../upgrade'

const FORM = `import { useForm } from '@pyreon/form'\nconst form = useForm(o)\n`

/** The JSX line after the codemod, or `null` when it changes nothing. */
const jsx = (line: string, head = FORM, path = 'a.tsx'): string | null => {
  const source = `${head}const a = ${line}\n`
  const applied = applyCodemod(formRegisterNameLast, source, path)
  if (applied.byHand.length > 0) return applied.byHand.map((n) => `${n.line}: ${n.message}`).join('\n')
  if (applied.next === null) return null
  // A second run changes nothing.
  expect(applyCodemod(formRegisterNameLast, applied.next, path)).toEqual({ next: null, byHand: [] })
  expect(applied.next.startsWith(`${head}const a = `)).toBe(true)

  return applied.next.slice(`${head}const a = `.length, -1)
}

const MOVED = `<input {...form.register('email')} name="email" />`

describe('form-register-name-last', () => {
  it('moves `name` behind the spread and leaves the rest (fixture before/after)', () => {
    expect(jsx(`<input name="email" {...form.register('email')} />`)).toBe(MOVED)
    expect(jsx(`<input type="email" name={n} class="x" {...form.register('email')} required />`)).toBe(
      `<input type="email" class="x" {...form.register('email')} name={n} required />`,
    )
    expect(jsx(`<input name="email" {...form.register('email')} />`, FORM, 'a.js')).toBe(MOVED)
  })

  it('keeps the layout of an element on several lines', () => {
    expect(jsx(`(\n  <input\n    name="email"\n    type="email"\n    {...form.register('email')}\n    required\n  />\n)`)).toBe(
      `(\n  <input\n    type="email"\n    {...form.register('email')}\n    name="email"\n    required\n  />\n)`,
    )
  })

  it('keeps the comments, in place', () => {
    expect(jsx(`<input\n  name="email" // posted\n  {...form.register('email')} // bound\n/>`)).toBe(
      `<input\n   // posted\n  {...form.register('email')}\n  name="email" // bound\n/>`,
    )
  })

  it.each([
    ['nothing to move', `<input {...form.register('email')} />`],
    ['behind already', `<input {...form.register('email')} name="email" />`],
    ['overwritten by a later one already', `<input name="a" {...form.register('email')} name="b" />`],
    ['another attribute', `<input data-name="a" {...form.register('email')} />`],
    ['another spread', `<input name="a" {...rest} />`],
    ['another method', `<input name="a" {...form.labelProps('email')} />`],
  ])('leaves it alone: %s', (_, line) => {
    expect(jsx(line)).toBeNull()
  })

  it.each([
    ['destructured', `import { useForm } from '@pyreon/form'\nconst { register } = useForm(o)\n`, 'register'],
    ['destructured later, renamed', `${FORM}const { register: reg } = form\n`, 'reg'],
    ['alias', `${FORM}const f = form\n`, 'f.register'],
    ['method alias', `${FORM}const reg = form.register\n`, 'reg'],
    ['renamed import', `import { useForm as uf } from '@pyreon/form'\nconst form = uf(o)\n`, 'form.register'],
    ['namespace import', `import * as F from '@pyreon/form'\nconst form = F.useForm(o)\n`, 'form.register'],
    ['context', `import { useFormContext } from '@pyreon/form'\nconst form = useFormContext<V>()\n`, 'form.register'],
    ['field', `import { useField } from '@pyreon/form'\nconst f = useField('email')\n`, 'f.register'],
    ['typed declaration', `import type { FormState } from '@pyreon/form'\ndeclare const form: FormState<V>\n`, 'form.register'],
  ])('follows the form: %s', (_, head, reg) => {
    expect(jsx(`<input name="email" {...${reg}('email')} />`, head)).toBe(`<input {...${reg}('email')} name="email" />`)
  })

  it('follows a cast, a bag held in a const, and typed props', () => {
    expect(jsx(`<input name="email" {...(form.register('email') as object)} />`)).toBe(
      `<input {...(form.register('email') as object)} name="email" />`,
    )
    expect(jsx(`<input name="email" {...bag} />`, `${FORM}const bag = form.register('email')\n`)).toBe(`<input {...bag} name="email" />`)
    const typed = `import type { FormState } from '@pyreon/form'\n`
    for (const params of ['form: FormState<V>', '{ form }: { form: FormState<V> }']) {
      expect(jsx(`(${params}) => <input name="email" {...form.register('email')} />`, typed)).toBe(`(${params}) => ${MOVED}`)
    }
  })

  const CANNOT = 'write `name` after the `register()` spread of a `@pyreon/form` form'
  it.each([
    ['a prop', '', `(props) => <input name="a" {...props.form.register('a')} />`, 1, ' (the form cannot be followed)'],
    ['an import', `import { form } from './form'\n`, `<input name="a" {...form.register('a')} />`, 2, ' (the form cannot be followed)'],
    ['a parameter that hides the form', FORM, `(form) => <input name="a" {...form.register('a')} />`, 3, ' (the form cannot be followed)'],
    ['a let', `import { useForm } from '@pyreon/form'\nlet form = useForm(o)\n`, `<input name="a" {...form.register('a')} />`, 3, ' (the form cannot be followed)'],
    ['a bag that is only sometimes there', FORM, `<input name="a" {...(on ? form.register('a') : {})} />`, 3, ' (the form cannot be followed)'],
    ['a spread between', FORM, `<input name="a" {...rest} {...form.register('a')} />`, 3, ' (a spread between the two may set a `name` as well)'],
    ['an object', FORM, `h('input', { name: 'a', ...form.register('a') })`, 3, ' (the bag is spread into an object)'],
  ])('reports instead of guessing: %s', (_, head, code, line, why) => {
    expect(jsx(code, head)).toBe(`${line}: ${CANNOT}${why}`)
  })

  it('lists every place of a file it reports, because the file is not changed', () => {
    const line = `[<input name="a" {...form.register('a')} />,\n<input name="b" {...other.register('b')} />]`
    expect(jsx(line)).toBe(`3: ${CANNOT}\n4: ${CANNOT} (the form cannot be followed)`)
  })

  it('leaves the `register` of react-hook-form alone', () => {
    const head = `import { useForm } from 'react-hook-form'\nconst { register } = useForm()\n`
    expect(jsx(`<input name="a" {...register('a')} />`, head)).toBeNull()
  })

  it('keeps a spread BEHIND the bag in charge, as before', () => {
    expect(jsx(`<input name="a" {...form.register('a')} {...rest} />`)).toBe(`<input {...form.register('a')} name="a" {...rest} />`)
  })

  it('is registered for 0.60.0, and `pyreon upgrade` writes and reports it', () => {
    expect(CODEMODS).toContain(formRegisterNameLast)
    expect(selectCodemods('0.59.1', '0.60.0')).toContain(formRegisterNameLast)
    expect(selectCodemods('0.60.0', '0.61.0')).not.toContain(formRegisterNameLast)

    const dir = mkdtempSync(join(tmpdir(), 'pyreon-register-name-'))
    const log = vi.spyOn(console, 'log').mockImplementation(() => {})
    try {
      mkdirSync(join(dir, 'src'))
      writeFileSync(join(dir, 'package.json'), JSON.stringify({ dependencies: { '@pyreon/form': '0.59.1' } }))
      writeFileSync(join(dir, 'src/a.tsx'), `${FORM}const a = <input name="email" {...form.register('email')} />\n`)
      const prop = `export const B = (p) => <input name="b" {...p.form.register('b')} />\n`
      writeFileSync(join(dir, 'src/b.tsx'), prop)
      expect(upgrade({ cwd: dir, to: '0.60.0', write: true })).toBe(2)
      expect(readFileSync(join(dir, 'src/a.tsx'), 'utf8')).toBe(`${FORM}const a = ${MOVED}\n`)
      expect(readFileSync(join(dir, 'src/b.tsx'), 'utf8')).toBe(prop)
      const printed = log.mock.calls.map((c) => String(c[0])).join('\n')
      expect(printed).toContain('form-register-name-last')
      expect(printed).toContain('src/b.tsx:1: write `name` after the `register()` spread')
    } finally {
      log.mockRestore()
      rmSync(dir, { recursive: true })
    }
  })
})
