/**
 * `s` in the `response` of an endpoint describes the answer. On the device the answer is decoded into the type of the
 * query, so nothing of `s` is left in the output, and there is nothing to warn about. Any other use of `s` that has no
 * native code is still named.
 */
import { transform } from './first-party-plugins'

const head = `import { Text } from '@pyreon/primitives'
import { createHttp } from '@pyreon/http'
import { useQuery } from '@pyreon/query'
import { s } from '@pyreon/validate'
type Pet = { name: string }
const api = createHttp({ baseUrl: 'https://pets.test' })
`

const screen = `export function Screen() {
  const pets = useQuery<Pet[]>(() => list.query())
  return <Text>{pets.data()?.length ?? 0}</Text>
}
`

const described = "const list = api.endpoint('GET /pets', { response: s.array(s.object({ name: s.string() })) })\n"

describe.each(['swift', 'kotlin'] as const)('`s` in the response of an endpoint, %s', (target) => {
  const named = (source: string): string[] => transform(head + source, { target }).warnings.filter((w) => w.startsWith('s (from @pyreon/validate)'))

  it('is not in the output, and is not named', () => {
    const { code, warnings } = transform(head + described + screen, { target })
    expect(warnings).toEqual([])
    expect(code).not.toMatch(/\bs\./)
  })

  it.each([
    ['in the body of the endpoint', "const list = api.endpoint('GET /pets', { body: s.object({ name: s.string() }) })\n"],
    ['in a function beside it', `${described}const read = (x: unknown) => s.string().parse(x)\nexport const first = read('a')\n`],
    ['in an option of another function', "declare function other(route: string, options: object): { query: () => { queryKey: string[]; queryFn: () => Promise<Pet[]> } }\nconst list = api.endpoint('GET /pets')\nexport const o = other('GET /pets', { response: s.string() })\n"],
  ])('is named %s', (_where, source) => {
    expect(named(source + screen)).toHaveLength(1)
  })

  it('a field that is called `s` is not the namespace', () => {
    expect(named(`${described}export const size = { s: 1 }\nexport const small = size.s\n${screen}`)).toEqual([])
  })
})
