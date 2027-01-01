/**
 * A union next to another declaration of the same value, and answers that only one member of the union reads whole.
 *
 * Every property but `id` is optional, so an answer that is read as the wrong member does not fail: it comes back
 * without its `email`.
 */
type Schema = Record<string, unknown>

const text = { type: 'string' }
const ref = (name: string): Schema => ({ $ref: `#/components/schemas/${name}` })
const object = (properties: Schema, required: string[] = []): Schema => ({ type: 'object', properties, required })
const fullOrSimple = { oneOf: [ref('Full'), ref('Simple')] }

export const UNIONS_DECLARED_AGAIN = JSON.stringify({
  openapi: '3.0.3',
  info: { title: 'T', version: '1' },
  servers: [{ url: 'https://api.test' }],
  paths: {},
  components: {
    schemas: {
      Simple: object({ id: text }, ['id']),
      Full: { allOf: [ref('Simple'), object({ email: text })] },
      Repo: object({ owner: ref('Simple'), members: { type: 'array', items: ref('Simple') } }),
      RepoFull: { allOf: [ref('Repo'), object({ owner: fullOrSimple, members: { type: 'array', items: fullOrSimple } })] },
      Person: { allOf: [ref('Simple'), fullOrSimple] },
    },
  },
})

/** The model that reads each answer, and the answer. */
export const ANSWERS = [
  { model: 'RepoFull', json: '{"owner":{"id":"1","email":"e"}}' },
  { model: 'RepoFull', json: '{"members":[{"id":"1","email":"e"},{"id":"2"}]}' },
  { model: 'Person', json: '{"id":"1","email":"e"}' },
]

const sorted = (value: unknown): unknown => {
  if (Array.isArray(value)) return value.map(sorted)
  if (typeof value !== 'object' || value === null) return value

  return Object.fromEntries(Object.entries(value).toSorted(([a], [b]) => b.localeCompare(a)).map(([key, inner]) => [key, sorted(inner)]))
}

/** What a program wrote back, one answer a line, with the properties in the order of `ANSWERS`. */
export function writtenBack(output: string): string[] {
  return output
    .trim()
    .split('\n')
    .map((line) => (line.startsWith('{') ? JSON.stringify(sorted(JSON.parse(line))) : line))
}
