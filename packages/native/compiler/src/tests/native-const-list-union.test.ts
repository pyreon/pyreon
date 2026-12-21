// `type Locale = (typeof LOCALES)[number]` over `const LOCALES = ['en', 'cs'] as const` is the same union as
// `'en' | 'cs'` and lowers to the same enum (#5017). Before, Swift referenced an undeclared `Locale_` with no warning.
import { describe, expect, it } from 'vitest'
import { isKotlincAvailable, isSwiftUIAvailable, validateSwiftTypecheck } from '../validate'
import { transform, validateKotlin } from './first-party-plugins'

const APP = (alias: string) => `import { signal } from '@pyreon/reactivity'
import { Text, Button, Stack } from '@pyreon/primitives'
export const LOCALES = ['en', 'cs'] as const
${alias}
export function App() {
  const lang = signal<Locale>('en')
  return <Stack><Text>{lang()}</Text><Button onPress={() => lang.set('cs')}>cs</Button></Stack>
}`

const INDEXED = APP('type Locale = (typeof LOCALES)[number]')
const LITERAL = APP("type Locale = 'en' | 'cs'")

describe('(typeof LIST)[number] over an as-const string list (#5017)', () => {
  for (const target of ['swift', 'kotlin'] as const) {
    it(`${target}: the same emit as the written-out union, with no warning`, () => {
      const r = transform(INDEXED, { target })
      expect(r.warnings).toEqual([])
      expect(r.code).toBe(transform(LITERAL, { target }).code)
    })
  }
  it.runIf(isSwiftUIAvailable())('type-checks against the real SDK', () => {
    const r = validateSwiftTypecheck(transform(INDEXED, { target: 'swift' }).code ?? '')
    expect(r.ok, r.error).toBe(true)
  }, 180_000)
  it.runIf(isKotlincAvailable())('kotlinc compiles it', () => {
    const r = validateKotlin(transform(INDEXED, { target: 'kotlin' }).code ?? '')
    expect(r.ok, r.error).toBe(true)
  }, 180_000)
})
