import { detectPyreonPatterns } from '../pyreon-intercept'

/**
 * #5098 — `register()` returns an `id` (so `labelProps()` / `errorProps()` can
 * pair with it). An author's own `id` on the same element collides with it in
 * either order: after the spread the generated id wins and `<label for>`
 * points at nothing; before it, the label and error point at an id the field
 * no longer has. A JSX spread cannot warn at runtime, so this is static.
 */
const codes = (code: string) =>
  detectPyreonPatterns(code, 'form.tsx').filter((d) => d.code === 'register-spread-with-id')

describe('register-spread-with-id', () => {
  it('fires for an id BEFORE the spread (the generated id wins)', () => {
    const [d, ...rest] = codes(`export const F = () => <input id="email" type="email" {...form.register('email')} />`)
    expect(rest).toHaveLength(0)
    expect(d!.message).toContain('generated id wins')
    expect(d!.message).toContain("form.labelProps('email')")
    expect(d!.current).toBe('id="email"')
    expect(d!.fixable).toBe(false)
  })

  it('fires for an id AFTER the spread (label and error ids point at nothing)', () => {
    const [d] = codes(`export const F = () => <input {...login.register('password')} id={pid} />`)
    expect(d!.message).toContain('comes after the spread')
    expect(d!.message).toContain("login.labelProps('password')")
  })

  it('fires for a bare register() and on an element with children', () => {
    expect(codes(`export const F = () => <textarea id="bio" {...register('bio')}></textarea>`)).toHaveLength(1)
  })

  it('stays quiet for the corrected form and for other spreads', () => {
    expect(
      codes(`export const F = () => (
  <>
    <label {...form.labelProps('email')}>Email</label>
    <input type="email" {...form.register('email')} />
  </>
)`),
    ).toHaveLength(0)
    expect(codes(`export const F = (props) => <input id="q" {...props.rest} />`)).toHaveLength(0)
    expect(codes(`export const F = () => <input id="q" {...field.bind()} />`)).toHaveLength(0)
  })
})
