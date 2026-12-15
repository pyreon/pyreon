import { detectPyreonPatterns } from '../pyreon-intercept'

/**
 * #5098 — `register()` of `@pyreon/form` returns an `id`, the one
 * `labelProps()` and focus-on-error use. An author's own `id` on the same
 * element collides with it in either order: with the spread last the
 * generated id wins and a `<label for>` points at nothing; with `id` last,
 * `labelProps().for` and `focusFirstError` miss the field. A JSX spread
 * cannot warn at runtime, so this is static. Only a `@pyreon/form` binding is
 * checked: react-hook-form's `register` returns no id.
 */
const codes = (code: string) =>
  detectPyreonPatterns(code, 'form.tsx').filter((d) => d.code === 'register-spread-with-id')

const FORM = `import { useField, useForm } from '@pyreon/form'\n`

describe('register-spread-with-id', () => {
  it('fires for an id BEFORE the spread (the generated id wins)', () => {
    const [d, ...rest] = codes(
      `${FORM}export function F() { const form = useForm({}); return <input id="email" type="email" {...form.register('email')} /> }`,
    )
    expect(rest).toHaveLength(0)
    expect(d!.message).toContain('generated id wins')
    expect(d!.message).toContain("form.labelProps('email')")
    expect(d!.current).toBe('id="email"')
    expect(d!.fixable).toBe(false)
  })

  it('fires for an id AFTER the spread: labelProps().for and focus-on-error miss the field', () => {
    const [d] = codes(`${FORM}export function F() { const login = useForm({}); return <input {...login.register('password')} id={pid} /> }`)
    expect(d!.message).toContain('`labelProps().for` points at an id the field no longer has')
    expect(d!.message).toContain('cannot focus the field')
    expect(d!.message).not.toContain('aria-describedby')
    expect(d!.message).toContain("login.labelProps('password')")
  })

  it('a useField binding suggests its own labelProps(), and a destructured register is checked', () => {
    const [d] = codes(`${FORM}export function F() { const email = useField('email'); return <input id="e" {...email.register()} /> }`)
    expect(d!.suggested).toContain('email.labelProps()')
    expect(
      codes(`${FORM}export function F() { const { register } = useForm({}); return <textarea id="bio" {...register('bio')}></textarea> }`),
    ).toHaveLength(1)
  })

  it('stays quiet for the corrected form, for other spreads, and for another library\'s register', () => {
    expect(
      codes(`${FORM}export function F() {
  const form = useForm({})
  return (
    <>
      <label {...form.labelProps('email')}>Email</label>
      <input type="email" {...form.register('email')} />
    </>
  )
}`),
    ).toHaveLength(0)
    expect(codes(`${FORM}export const F = (props) => <input id="q" {...props.rest} />`)).toHaveLength(0)
    // react-hook-form (a react-compat project): its register returns no id.
    expect(
      codes(`import { useForm } from 'react-hook-form'
export function F() { const { register } = useForm(); return <input id="email" {...register('email')} /> }`),
    ).toHaveLength(0)
    expect(
      codes(`import { useForm } from 'react-hook-form'
export function F() { const form = useForm(); return <input id="email" {...form.register('email')} /> }`),
    ).toHaveLength(0)
  })
})
