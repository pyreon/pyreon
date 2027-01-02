/**
 * The generated native components SEND the query parameters of their operation: reads, writes and streams.
 *
 * A required one is a required prop, an optional one an optional prop. What a component cannot send is never dropped
 * in silence: an optional one is named above the component and in the reach report, and a required one keeps the
 * operation web-only, with the reason. All three components ask one function (`emit/native-props.ts`).
 */
import {
  isKotlincAvailable,
  isSwiftcAvailable,
  transform,
  validateKotlin,
  validateSwiftWithStubs,
} from './native-plugins'
import { resolveConfig } from '../core/config'
import { generate } from '../core/generate'
import { leftOutDoc, requestProps, type LeftOutParam, type NativeComponentKind } from '../emit/native-props'
import type { IrOperation, IrParam, IrType } from '../core/ir'
import { cleanTypecheck, typecheckSpec } from './helpers/typecheck'

const list = { description: 'x', content: { 'application/json': { schema: { type: 'array', items: { $ref: '#/components/schemas/Hit' } } } } }
const get = (operationId: string, parameters: unknown[]) => ({ get: { operationId, tags: ['s'], parameters, responses: { 200: list } } })
const qp = (name: string, schema: unknown, required = true, where = 'query') => ({ name, in: where, required, schema })

const SPEC = JSON.stringify({
  openapi: '3.0.3',
  info: { title: 'Search', version: '1' },
  servers: [{ url: 'https://search.test' }],
  paths: {
    // `q` is also the name every generated component used for its query local.
    '/search/{scope}': get('search', [qp('scope', { type: 'string' }, true, 'path'), qp('q', { type: 'string' }), qp('limit', { type: 'integer' }), qp('page', { type: 'integer' }, false)]),
    '/tagged': get('tagged', [qp('tags', { type: 'array', items: { type: 'string' } })]),
    '/owned': get('owned', [qp('children', { type: 'string' })]),
    '/flagged/{on}': { ...get('flagged', [qp('on', { type: 'boolean' }, true, 'path')]), put: { ...get('mark', [qp('on', { type: 'boolean' }, true, 'path')]).get } },
    '/listed/{ids}': get('listed', [qp('ids', { type: 'array', items: { type: 'string' } }, true, 'path')]),
    '/keyed': get('keyed', [qp('x-api-key', { type: 'string' }, true, 'header')]),
  },
  components: { schemas: { Hit: { type: 'object', required: ['id'], properties: { id: { type: 'string' } } } } },
})

const out = generate(SPEC, resolveConfig({ input: 'x', target: 'multiplatform' }))
const mod = out.files.find((f) => f.path === 's.native.tsx')?.contents ?? ''

afterAll(() => cleanTypecheck('native-required-query'))

describe('a GET with query parameters', () => {
  it('takes them as props and sends them as `query`; an optional one is an optional prop', () => {
    expect(out.reach.get('search')).toEqual({ reach: 'web+native' })
    expect(mod).toContain('export function SearchData(props: { scope: string; q: string; limit: Int; page?: Int | undefined; children:')
    expect(mod).toContain('search.query({ params: { scope: props.scope }, query: { q: props.q, limit: props.limit, page: props.page } })')
    expect(mod).toContain('`page` is optional, and left out of the request while `undefined`.')
  })

  it('a boolean goes into the path as its text', () => {
    expect(mod).toContain('export function FlaggedData(props: { on: boolean; children:')
    expect(mod).toContain('flagged.query({ params: { on: String(props.on) } })')
    expect(mod).toContain('{ params: { on: string } }')
    expect(transform(mod, { target: 'swift' }).code).toContain('/flagged/\\(PyreonURL.encodePathParam(String(on)))')
  })

  it('names what the native component cannot send', () => {
    expect(out.reach.get('tagged')?.reason).toContain('`tags` is an array')
    expect(out.reach.get('owned')?.reason).toContain('`children` cannot be a prop')
    expect(out.reach.get('keyed')?.reason).toContain('required header parameter `x-api-key`')
    expect(out.reach.get('listed')?.reason).toContain('its path parameter `ids` is an array')
    for (const op of ['tagged', 'owned', 'listed', 'keyed']) expect(mod, op).not.toContain(`${op[0]?.toUpperCase()}${op.slice(1)}Data`)
  })

  for (const target of ['swift', 'kotlin'] as const) {
    it(`lowers on ${target} with the query in the request URL`, () => {
      const r = transform(mod, { target })
      expect(r.warnings).toEqual([])
      expect(r.code).toContain('PyreonQuery<')
      expect(r.code).toContain('PyreonURL.query("?", "q", q, "limit", limit, "page", page)')
    })
  }

  describe.skipIf(!isSwiftcAvailable())('swiftc (stubs)', () => {
    it('accepts it — a `q` prop beside the query local', () => {
      expect(validateSwiftWithStubs(transform(mod, { target: 'swift' }).code).error ?? '').toBe('')
    })
  })

  describe.skipIf(!isKotlincAvailable())('kotlinc (stubs)', () => {
    it('accepts it', () => {
      expect(validateKotlin(transform(mod, { target: 'kotlin' }).code).error ?? '').toBe('')
    })
  })

  it('the native module typechecks as ordinary TypeScript', () => {
    const { errors } = typecheckSpec('native-required-query', SPEC, { target: 'multiplatform' }, { extra: { 's.native.tsx': mod } })
    expect(errors).toEqual([])
  })
})

const op = (more: Partial<Record<'path' | 'query' | 'header' | 'cookie', IrParam[]>>): IrOperation => ({
  id: 'find', method: 'GET', path: '/find', tags: [], pathParams: more.path ?? [], queryParams: more.query ?? [], headerParams: more.header ?? [], cookieParams: more.cookie ?? [], response: { kind: 'unknown' },
}) as unknown as IrOperation

const param = (name: string, type: IrType, required = false): IrParam => ({ name, type, required })
const text: IrType = { kind: 'string' }

const models = new Map<string, IrType>([
  ['State', { kind: 'enum', values: ['open', 'done'] }],
  ['Range', { kind: 'object', fields: [] }],
] as [string, IrType][])

describe('which parameters are props', () => {
  const asked = (more: Parameters<typeof op>[0], kind: NativeComponentKind = 'data') => {
    const answer = requestProps(op(more), models, kind)

    return 'blocker' in answer ? answer.blocker : { query: answer.query.map((p) => p.name), leftOut: answer.leftOut.map((p) => `${p.name}: ${p.why}`) }
  }

  it.each<[string, IrType, string | undefined]>([
    ['a text', text, undefined],
    ['a number', { kind: 'number' } as IrType, undefined],
    ['an int64', { kind: 'bigint' } as IrType, undefined],
    ['a boolean', { kind: 'boolean' }, undefined],
    ['a list of values', { kind: 'enum', values: ['a', 'b'] } as IrType, undefined],
    ['a model that is one', { kind: 'ref', name: 'State' }, undefined],
    ['a text or null', { kind: 'nullable', inner: text }, undefined],
    ['an enum of several types', { kind: 'enum', values: ['a', 1] } as IrType, 'an enum of several types'],
    ['an array', { kind: 'array', items: text } as IrType, 'an array'],
    ['an array or null', { kind: 'nullable', inner: { kind: 'array', items: text } as IrType }, 'an array'],
    ['an array of objects', { kind: 'array', items: { kind: 'ref', name: 'Range' } } as IrType, 'an array of objects'],
    ['an array of arrays', { kind: 'array', items: { kind: 'array', items: text } } as IrType, 'an array of arrays'],
    ['an object', { kind: 'ref', name: 'Range' }, 'an object'],
    ['a union', { kind: 'union', options: [text, { kind: 'boolean' }] } as IrType, 'a union'],
    ['no type', { kind: 'unknown', reason: 'none' }, 'a value without a declared type'],
  ])('%s', (_, type, why) => {
    expect(asked({ query: [param('it', type)] })).toEqual(why === undefined ? { query: ['it'], leftOut: [] } : { query: [], leftOut: [`it: ${why}`] })
    const required = asked({ query: [param('it', type, true)] })
    if (why === undefined) expect(required).toEqual({ query: ['it'], leftOut: [] })
    else expect(required).toBe(`its required query parameter \`it\` is ${why}, and the native data component sends scalar query values only.`)
  })

  it.each<[string, IrType, string | undefined]>([
    ['a text', text, undefined],
    ['a number', { kind: 'number' } as IrType, undefined],
    ['an enum of numbers', { kind: 'enum', values: [1, 2] } as IrType, undefined],
    ['a model that is one', { kind: 'ref', name: 'State' }, undefined],
    ['a boolean', { kind: 'boolean' }, undefined],
    ['always `true`', { kind: 'enum', values: [true] } as IrType, undefined],
    ['an enum of several types', { kind: 'enum', values: ['a', 1] } as IrType, 'an enum of several types'],
    ['an array', { kind: 'array', items: text } as IrType, 'an array'],
    ['an object', { kind: 'ref', name: 'Range' }, 'an object'],
    ['no type', { kind: 'unknown', reason: 'none' }, 'a value without a declared type'],
  ])('in the path: %s', (_, type, why) => {
    const answer = requestProps(op({ path: [param('it', type, true)] }), models, 'data')
    if (why === undefined) expect('path' in answer && answer.path.map((p) => p.name)).toEqual(['it'])
    else expect(answer).toEqual({ blocker: `its path parameter \`it\` is ${why}, and the native data component puts a text, a number or a boolean into the path only.` })
  })

  it('a path parameter is never `null`', () => {
    const answer = requestProps(op({ path: [param('it', { kind: 'nullable', inner: text }, true)] }), models, 'data')
    expect('path' in answer && answer.path.map((p) => p.type)).toEqual([text])
  })

  it('an array is for the hook, whatever its form: the endpoint says how it is written', () => {
    for (const style of [{}, { explode: false }, { style: 'pipeDelimited' }] as Partial<IrParam>[]) {
      const answer = requestProps(op({ query: [{ ...param('ids', { kind: 'array', items: text } as IrType), ...style }] }), models, 'data')
      expect('leftOut' in answer && answer.leftOut, JSON.stringify(style)).toEqual([{ name: 'ids', why: 'an array' }])
    }
  })

  it('a name stays as the API writes it', () => {
    const names = ['per_page', 'sort_by', '_q', 'PageSize', 'q2', 'once', 'class', 'key']
    expect(asked({ path: [param('user_id', text, true)], query: names.map((name) => param(name, text)) })).toEqual({ query: names, leftOut: [] })
  })

  it('a name the component cannot use', () => {
    const names = ['children', 'enabled', 'json', 'body', 'x-page', 'taken', '_', '$top', '2nd', 'onSale', 'self', 'String', 'Data', 'Body', 'Range']
    const unusable = (kind: NativeComponentKind): string[] => {
      const answer = requestProps(op({ path: [param('taken', text, true)], query: names.map((name) => param(name, text)) }), models, kind)

      return 'blocker' in answer ? [answer.blocker] : answer.leftOut.map((p) => p.name)
    }
    expect(unusable('data')).toEqual(names.filter((name) => name !== 'enabled' && name !== 'json'))
    expect(unusable('mutation')).toEqual(names.filter((name) => name !== 'enabled'))
    expect(unusable('stream')).toEqual(names)
    expect(asked({ query: [param('onSale', { kind: 'boolean' }), param('self', text), param('_', text), param('Range', text)] })).toEqual({
      query: [],
      leftOut: ['onSale: a prop with such a name is an event', 'self: a word of Swift', '_: not a plain identifier', 'Range: the name of a type'],
    })
    expect(asked({ query: [param('onSale', { kind: 'boolean' }, true)] })).toBe('its required query parameter `onSale` cannot be a prop of the native data component (a prop with such a name is an event).')
    expect(asked({ query: [param('json', text, true)] }, 'stream')).toBe('its required query parameter `json` cannot be a prop of the native stream component (the name is taken).')
    expect(asked({ path: [param('body', text, true)] })).toBe('its path parameter `body` cannot be a prop of the native data component (a SwiftUI view has a `body` of its own).')
  })

  it('a required one gets its name before an optional one', () => {
    expect(asked({ query: [param('b', text), param('a', text, true)] })).toEqual({ query: ['a', 'b'], leftOut: [] })
  })

  it('a header and a cookie are left out, and a required one stops', () => {
    expect(asked({ header: [param('x-trace', text)], cookie: [param('theme', text)] })).toEqual({ query: [], leftOut: ['x-trace: a header', 'theme: a cookie'] })
    expect(asked({ header: [param('x-trace', text, true)] }, 'mutation')).toContain('its required header parameter `x-trace` is not sent by the native mutation component')
    expect(asked({ cookie: [param('sid', text, true)] }, 'stream')).toContain('its required cookie parameter `sid`')
  })
})

describe('reads, writes and streams in one module', () => {
  const hit = { 'application/json': { schema: { $ref: '#/components/schemas/Hit' } } }
  const events = { 200: { description: 'x', content: { 'text/event-stream': { schema: { $ref: '#/components/schemas/Hit' } } } } }
  const spec = JSON.stringify({
    openapi: '3.0.3',
    info: { title: 'Hits', version: '1' },
    servers: [{ url: 'https://hits.test' }],
    paths: {
      '/hits': {
        get: {
          operationId: 'listHits',
          tags: ['h'],
          parameters: [
            qp('q', { type: 'string' }, false), qp('limit', { type: 'integer' }, false), qp('km', { type: 'number' }, false), qp('open', { type: 'boolean' }, false),
            qp('per_page', { type: 'integer' }, false), qp('onSale', { type: 'boolean' }, false),
            qp('state', { type: 'string', enum: ['in-progress', 'done'] }, false), qp('tags', { type: 'array', items: { type: 'string' } }, false), qp('x-trace', { type: 'string' }, false, 'header'),
          ],
          responses: { 200: list },
        },
        post: {
          operationId: 'addHit',
          tags: ['h'],
          parameters: [qp('mode', { type: 'string' }), qp('dryRun', { type: 'boolean' }, false), qp('ids', { type: 'array', items: { type: 'string' } }, false)],
          requestBody: { required: true, content: hit },
          responses: { 201: { description: 'x', content: hit } },
        },
      },
      '/live': { get: { operationId: 'live', tags: ['h'], parameters: [qp('topic', { type: 'string' }), qp('since', { type: 'integer' }, false)], responses: events } },
      '/watch': { get: { operationId: 'watch', tags: ['h'], parameters: [qp('ids', { type: 'array', items: { type: 'string' } })], responses: events } },
    },
    components: { schemas: { Hit: { type: 'object', required: ['id'], properties: { id: { type: 'string' } } } } },
  })
  const hits = generate(spec, resolveConfig({ input: 'x', target: 'multiplatform' }))
  const module = hits.files.find((f) => f.path === 'h.native.tsx')?.contents ?? ''
  const app = `${module}
import { signal } from '@pyreon/reactivity'
import { Button, Stack, Text } from '@pyreon/primitives'
export function Screen() {
  const limit = signal<number | undefined>(undefined)
  const km = signal(50)
  return (
    <Stack>
      <ListHitsData km={5} per_page={20}>{(items) => <Text>{items?.length ?? 0}</Text>}</ListHitsData>
      <ListHitsData limit={limit()} km={km()} q="" open={false} state="in-progress">
        {(items, error, refetch) => {
          if (items) return <Text>{items.length}</Text>
          if (error) return <Button onPress={refetch}>Try again</Button>

          return <Text>Loading…</Text>
        }}
      </ListHitsData>
      <ListHitsData>{(items) => <Text>{items?.length ?? 0}</Text>}</ListHitsData>
      <AddHitMutation mode="fast" json={{ id: 'a' }}>{(add) => <Button onPress={add}>Add</Button>}</AddHitMutation>
      <LiveStream topic="news">{(events) => <Text>{events.length}</Text>}</LiveStream>
    </Stack>
  )
}
`

  it('says what is left out, above the component and in the report', () => {
    expect(hits.reach.get('listHits')).toEqual({ reach: 'web+native', leftOut: ['onSale', 'tags', 'x-trace'] })
    expect(module).toContain('Not sent: `onSale` (a prop with such a name is an event), `tags` (an array), `x-trace` (a header). To send them, use `useQuery` with `listHits`.')
    expect(hits.reach.get('addHit')).toEqual({ reach: 'web+native', leftOut: ['ids'] })
    expect(module).toContain('Not sent: `ids` (an array). To send it, use `useMutation` with `addHit`.')
    expect(hits.reach.get('live')).toEqual({ reach: 'web+native' })
  })

  it('advises the hook only for what the hook sends on iOS and Android', () => {
    const note = (...leftOut: LeftOutParam[]) => leftOutDoc(op({}), leftOut, 'data')
    const list: LeftOutParam = { name: 'ids', why: 'an array' }
    const where: LeftOutParam = { name: 'where', why: 'an object', isWebOnly: true }
    const theme: LeftOutParam = { name: 'theme', why: 'a cookie', isWebOnly: true }
    expect(note()).toEqual([])
    expect(note(where)).toEqual(['', 'Not sent: `where` (an object). Only the web can send it.'])
    expect(note(where, theme)).toEqual(['', 'Not sent: `where` (an object), `theme` (a cookie). Only the web can send them.'])
    expect(note(list, where)).toEqual(['', 'Not sent: `ids` (an array), `where` (an object). To send `ids`, use `useQuery` with `find`.'])

    const answer = requestProps(op({ query: [param('ids', { kind: 'array', items: text } as IrType), param('ranges', { kind: 'array', items: { kind: 'ref', name: 'Range' } } as IrType), param('where', { kind: 'ref', name: 'Range' }), param('x', { kind: 'unknown', reason: 'none' })], cookie: [param('theme', text)] }), models, 'data')
    expect('leftOut' in answer && answer.leftOut.filter((p) => p.isWebOnly === true).map((p) => p.name)).toEqual(['ranges', 'where', 'x', 'theme'])
  })

  it('a stream sends them, and a required one it cannot send keeps it on the web', () => {
    expect(module).toContain('live({ query: { topic: props.topic, since: props.since }, signal: c.signal, headers: c.headers })')
    expect(hits.reach.get('watch')).toEqual({ reach: 'web-only', reason: 'its required query parameter `ids` is an array, and the native stream component sends scalar query values only.' })
    expect(module).not.toContain('WatchStream')
  })

  it('a write sends them', () => {
    expect(module).toContain('useMutation<Hit, Error, { query: { mode: string; dryRun?: boolean | undefined }; json: Hit }>')
    expect(module).toContain('__m.mutate({ query: { mode: props.mode, dryRun: props.dryRun }, json: props.json })')
  })

  for (const target of ['swift', 'kotlin'] as const) {
    it(`lowers on ${target}, with an app that uses it`, () => {
      const r = transform(app, { target })
      expect(r.warnings).toEqual([])
      // `open` is a word of Swift.
      const open = target === 'swift' ? '`open`' : 'open'
      expect(r.code).toContain(`PyreonURL.query("?", "q", q, "limit", limit, "km", km, "open", ${open}, "per_page", per_page, "state", state)`)
      expect(r.code).toContain('PyreonURL.query("?", "mode", mode, "dryRun", dryRun)')
      expect(r.code).toContain('PyreonURL.query("?", "topic", topic, "since", since)')
    })
  }

  it('swiftc accepts it', { skip: !isSwiftcAvailable() }, () => {
    expect(validateSwiftWithStubs(transform(app, { target: 'swift' }).code).error ?? '').toBe('')
  })

  it('kotlinc accepts it', { skip: !isKotlincAvailable() }, () => {
    expect(validateKotlin(transform(app, { target: 'kotlin' }).code).error ?? '').toBe('')
  })

  it('typechecks as ordinary TypeScript, the app too', () => {
    const screen = `import { AddHitMutation, ListHitsData, LiveStream } from './h.native'
export function Screen(props: { limit?: number }) {
  return (
    <div>
      <ListHitsData limit={props.limit} km={0.5} per_page={20} q="" state="in-progress">
        {(items, error, refetch) => (items ? <p>{items.length}</p> : error ? <button onClick={refetch}>{error.message}</button> : <p>Loading…</p>)}
      </ListHitsData>
      <ListHitsData>{(items) => <p>{items?.length ?? 0}</p>}</ListHitsData>
      <AddHitMutation mode="fast" json={{ id: 'a' }}>{(add) => <button onClick={add}>Add</button>}</AddHitMutation>
      <LiveStream topic="news">{(events) => <p>{events.length}</p>}</LiveStream>
    </div>
  )
}
`
    const { errors } = typecheckSpec('native-required-query', spec, { target: 'multiplatform' }, { native: true, extra: { 'Screen.tsx': screen } })
    expect(errors).toEqual([])
  })
})

// Natively `null` and `undefined` are one nil, so "nothing found" and "still loading" would look the same.
describe('an answer that may be `null` as a whole', () => {
  const NULL = { type: 'null' }
  const hit = { $ref: '#/components/schemas/Hit' }
  const answers: Record<string, unknown> = {
    model: { anyOf: [hit, NULL] },
    inline: { type: ['object', 'null'], required: ['n'], properties: { n: { type: 'number' } } },
    list: { type: ['array', 'null'], items: hit },
    text: { type: ['string', 'null'] },
    alias: { $ref: '#/components/schemas/Maybe' },
  }
  const operation = (operationId: string, schema: unknown) => ({
    operationId,
    tags: ['n'],
    responses: { 200: { description: 'x', content: { 'application/json': { schema } } } },
  })
  const spec = JSON.stringify({
    openapi: '3.1.0',
    info: { title: 'N', version: '1' },
    servers: [{ url: 'https://n.test' }],
    paths: {
      ...Object.fromEntries(Object.entries(answers).map(([name, schema]) => [`/${name}`, { get: operation(name, schema) }])),
      '/there': { get: operation('there', hit), post: operation('write', answers.model) },
    },
    components: {
      schemas: {
        Hit: { type: 'object', required: ['id', 'next'], properties: { id: { type: 'string' }, next: { type: ['string', 'null'] } } },
        Maybe: { $ref: '#/components/schemas/Nullable' },
        Nullable: { type: ['object', 'null'], required: ['id'], properties: { id: { type: 'string' } } },
      },
    },
  })
  const { files, reach } = generate(spec, resolveConfig({ input: 'x', target: 'multiplatform' }))
  const module = files.find((f) => f.path === 'n.native.tsx')?.contents as string

  it.each(Object.keys(answers))('%s: no component reads it, and the report says why', (name) => {
    expect(module).not.toMatch(new RegExp(`function ${name}Data`, 'i'))
    expect(reach.get(name)).toEqual({
      reach: 'web-only',
      reason: 'its answer may be `null`, and natively `null` is also what stands for an answer that is not there yet -- a data component could not tell the two apart.',
    })
  })

  it('a field that may be `null`, and a write, are not concerned', () => {
    expect(reach.get('there')).toEqual({ reach: 'web+native' })
    expect(reach.get('write')).toEqual({ reach: 'web+native' })
    expect(module).toContain('export function ThereData(')
    expect(module).toContain('export function WriteMutation(')
  })

  it('swiftc accepts the file', { skip: !isSwiftcAvailable(), timeout: 180_000 }, () => {
    expect(validateSwiftWithStubs(transform(module, { target: 'swift' }).code).error ?? '').toBe('')
  })

  it('kotlinc accepts the file', { skip: !isKotlincAvailable(), timeout: 180_000 }, () => {
    expect(validateKotlin(transform(module, { target: 'kotlin' }).code).error ?? '').toBe('')
  })
})
