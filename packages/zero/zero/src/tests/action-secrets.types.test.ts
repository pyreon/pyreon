/**
 * Compile-time: `secrets` follows the handler in both forms of `defineAction`.
 * It takes any posted field name: a posted field does not have to be in the
 * schema. A misspelled option would protect nothing and say nothing.
 *
 * Typechecked via `tsconfig.types-tests.json` (the package `typecheck` script).
 */
import type { StandardSchemaV1 } from '../actions'
import { defineAction } from '../actions'

type SignUp = { email: string; account: { password: string } }

const schemaOf = <T>(): StandardSchemaV1<T, T> => ({
  '~standard': { version: 1, vendor: 'types-test', validate: (value) => ({ value: value as T }) },
})

// Never invoked: these only have to compile (or not).
function declarations(): void {
  const signUp = schemaOf<SignUp>()
  defineAction(async () => 1, { secrets: ['any name', 'account[password]'] })
  defineAction(signUp, async (input) => input.email, { secrets: ['email', 'account', 'account.password'] })
  // The spelling the field is posted under, and a posted field the schema does not have.
  defineAction(signUp, async () => 1, { secrets: ['account[password]', 'confirmPassword'] })
  const names: string[] = ['password']
  defineAction(signUp, async () => 1, { secrets: names })
  // @ts-expect-error — a misspelled option, after a handler
  defineAction(async () => 1, { secret: ['password'] })
  // @ts-expect-error — a misspelled option, after a schema and a handler
  defineAction(signUp, async () => 1, { secret: ['email'] })
  // @ts-expect-error — a list, not one name
  defineAction(async () => 1, { secrets: 'password' })
}

describe('the types of `secrets`', () => {
  it('compiles (the assertion is the typecheck)', () => {
    expect(typeof declarations).toBe('function')
  })
})
