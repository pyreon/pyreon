// What a form of a feature asks for that nobody on the page can give: the id that the server makes, and the id of another
// feature (`reference()`), with the schemas of the libraries themselves.
import { formMessage } from '@pyreon/form/issues'
import { QueryClient, QueryClientProvider } from '@pyreon/query'
import { mount } from '@pyreon/runtime-dom'
import { type } from 'arktype'
import * as v from 'valibot'
import { afterEach, beforeEach, describe, expect, expectTypeOf, it, vi } from 'vitest'
import { z } from 'zod'
import { z as z3 } from 'zod/v3'
import { defineFeature } from '../define-feature'
import { isReference, reference } from '../reference'
import { extractFields } from '../schema'
import type { Feature, FeatureFormOptions, FeatureFormState } from '../types'

const FAILED = 'Could not save.'
const UUID = '7f8b1c1e-3f0a-4f57-9b53-0d3c8c1f2a11'

const cleanups: (() => void)[] = []

beforeEach(() => {
  vi.spyOn(console, 'warn').mockImplementation(() => {})
})

afterEach(() => {
  for (const c of cleanups.splice(0)) c()
  vi.restoreAllMocks()
})

interface Request {
  method: string
  url: string
  body: unknown
}

/** A server that keeps what it was sent, and answers a GET with `record`. */
function server(record: Record<string, unknown> = {}) {
  const sent: Request[] = []

  return {
    sent,
    fetcher: (async (url: string, init?: RequestInit) => {
      const method = init?.method ?? 'GET'
      if (method !== 'GET') sent.push({ method, url: String(url), body: JSON.parse(String(init?.body)) })
      return new Response(JSON.stringify(record), { status: 200, headers: { 'Content-Type': 'application/json' } })
    }) as typeof fetch,
  }
}

/** A page with a field for each of `shown`, and the message of the form. */
function page<T extends Record<string, unknown>>(
  feature: Feature<T>,
  shown: (keyof T & string)[],
  options?: FeatureFormOptions<T>,
): { form: FeatureFormState<T>; message: () => string; error: (name: string) => string } {
  const host = document.createElement('div')
  document.body.append(host)
  let form!: FeatureFormState<T>
  const Page = () => {
    form = feature.useForm(options)

    return (
      <form onSubmit={form.handleSubmit}>
        {shown.map((name) => feature.Field({ form, name }))}
        <p role="alert" id="message">
          {() => formMessage(form, FAILED)}
        </p>
      </form>
    )
  }
  const unmount = mount(
    <QueryClientProvider client={new QueryClient()}>
      <Page />
    </QueryClientProvider>,
    host,
  )
  cleanups.push(() => {
    unmount()
    host.remove()
  })

  return {
    form,
    message: () => host.querySelector('#message')!.textContent ?? '',
    error: (name) => host.querySelector(`[data-field="${name}"] span`)?.textContent ?? '',
  }
}

describe('the id of an item that is not there yet', () => {
  const ids = {
    'z.uuid()': z.uuid(),
    'z.uuid().optional()': z.uuid().optional(),
    'z.string()': z.string(),
    'z.number()': z.number(),
  }
  for (const [name, id] of Object.entries(ids)) {
    it(`a create form does not ask for ${name} and does not send it`, async () => {
      const { sent, fetcher } = server()
      const tasks = defineFeature({ name: 'tasks', schema: z.object({ id, title: z.string().min(2) }), api: '/tasks', fetcher })
      const { form, message, error } = page(tasks, ['title'])
      form.setFieldValue('title', 'F')
      await form.handleSubmit()
      expect(sent).toEqual([])
      expect(error('title')).not.toBe('')

      form.setFieldValue('title', 'Fix')
      await form.handleSubmit()
      expect(sent).toEqual([{ method: 'POST', url: '/tasks', body: { title: 'Fix' } }])
      expect(form.errors()).toEqual({})
      expect(message()).toBe('')
    })
  }

  it('a rule over several fields is still asked', async () => {
    const { sent, fetcher } = server()
    const users = defineFeature({
      name: 'users',
      schema: z
        .object({ id: z.uuid(), password: z.string(), again: z.string() })
        .refine((user) => user.password === user.again, { path: ['again'], message: 'Not the same' }),
      api: '/users',
      fetcher,
    })
    const { form, error } = page(users, ['password', 'again'])
    form.setFieldValue('password', 'one')
    form.setFieldValue('again', 'two')
    await form.handleSubmit()
    expect(sent).toEqual([])
    expect(error('again')).toBe('Not the same')
  })

  describe('a rule over several fields is asked in every library', () => {
    interface Account extends Record<string, unknown> {
      id?: string
      password: string
      again: string
    }
    const isSame = (account: Pick<Account, 'password' | 'again'>) => account.password === account.again
    const says = 'Not the same'
    const zod3 = (id: z3.ZodTypeAny) =>
      z3.object({ id, password: z3.string(), again: z3.string() }).refine(isSame, { path: ['again'], message: says })
    const passwords = { password: v.string(), again: v.string() }
    const arktype = (id: 'string' | 'string.uuid') =>
      type({ id, password: 'string', again: 'string' }).narrow((account, ctx) => isSame(account) || ctx.reject({ message: says, path: ['again'] }))
    const schemas: Record<string, unknown> = {
      'Zod, a number': z.object({ id: z.number(), password: z.string(), again: z.string() }).refine(isSame, { path: ['again'], message: says }),
      'Zod 3, a text': zod3(z3.string()),
      'Zod 3, a UUID': zod3(z3.string().uuid()),
      'Zod 3, a number': zod3(z3.number()),
      'Valibot, a text': v.pipe(v.object({ id: v.string(), ...passwords }), v.forward(v.check((account) => isSame(account), says), ['again'])),
      'Valibot, a UUID': v.pipe(v.object({ id: v.pipe(v.string(), v.uuid()), ...passwords }), v.forward(v.check((account) => isSame(account), says), ['again'])),
      'ArkType, a text': arktype('string'),
      'ArkType, a UUID': arktype('string.uuid'),
    }
    const starts: [string, Account][] = [
      ['without an id', { password: '', again: '' }],
      ['with an empty id', { id: '', password: '', again: '' }],
    ]
    for (const [name, schema] of Object.entries(schemas)) {
      for (const [start, initialValues] of starts) {
        it(`${name}, ${start}`, async () => {
          const { sent, fetcher } = server()
          const accounts = defineFeature<Account>({ name: 'accounts', schema: schema as never, initialValues, api: '/accounts', fetcher })
          const { form } = page(accounts, [])
          form.setFieldValue('password', 'one')
          form.setFieldValue('again', 'two')
          await form.handleSubmit()
          expect(sent).toEqual([])
          expect(form.errors()).toEqual({ again: says })

          form.setFieldValue('again', 'one')
          await form.handleSubmit()
          expect(sent.map((r) => r.body)).toEqual([{ password: 'one', again: 'one' }])
        })
      }
    }
  })

  const other = {
    Zod3: z3.object({ id: z3.string().uuid(), title: z3.string().min(2) }),
    Valibot: v.object({ id: v.pipe(v.string(), v.uuid()), title: v.pipe(v.string(), v.minLength(2)) }),
    ArkType: type({ id: 'string.uuid', title: 'string >= 2' }),
  }
  for (const [name, schema] of Object.entries(other)) {
    const values: [string, { id?: string; title: string }][] = [
      ['the title', { title: '' }],
      ['an empty id too', { id: '', title: '' }],
    ]
    for (const [names, initialValues] of values) {
      it(`the same with ${name}, where the app names ${names}`, async () => {
        const { sent, fetcher } = server()
        const tasks = defineFeature<{ id?: string; title: string }>({
          name: 'tasks',
          schema: schema as never,
          initialValues,
          api: '/tasks',
          fetcher,
        })
        const { form } = page(tasks, [])
        form.setFieldValue('title', 'F')
        await form.handleSubmit()
        expect(sent).toEqual([])
        form.setFieldValue('title', 'Fix')
        await form.handleSubmit()
        expect(sent.map((r) => r.body)).toEqual([{ title: 'Fix' }])
      })
    }
  }

  it('a validate function of the app is not heard about it either', async () => {
    const { sent, fetcher } = server()
    const tasks = defineFeature({
      name: 'tasks',
      schema: z.object({ id: z.string(), title: z.string() }),
      validate: (values) => ({ id: values.id ? undefined : 'Required', title: values.title ? undefined : 'Required' }),
      api: '/tasks',
      fetcher,
    })
    const { form } = page(tasks, ['title'])
    await form.handleSubmit()
    expect(form.errors()).toEqual({ title: 'Required' })
    form.setFieldValue('title', 'Fix')
    await form.handleSubmit()
    expect(sent.map((r) => r.body)).toEqual([{ title: 'Fix' }])
  })

  const given: [string, FeatureFormOptions<{ id: string; title: string }>, boolean][] = [
    ['in the options', { initialValues: { id: UUID } }, false],
    ['later', {}, true],
  ]
  for (const [name, options, later] of given) {
    it(`an id that the app sets itself, ${name}, is checked and sent`, async () => {
      const { sent, fetcher } = server()
      const tasks = defineFeature({ name: 'tasks', schema: z.object({ id: z.uuid(), title: z.string() }), api: '/tasks', fetcher })
      const { form, message } = page(tasks, ['title'], options)
      form.setFieldValue('title', 'Fix')
      if (later) form.setFieldValue('id', UUID)
      await form.handleSubmit()
      expect(sent.map((r) => r.body)).toEqual([{ id: UUID, title: 'Fix' }])

      form.setFieldValue('id', 'not a uuid')
      await form.handleSubmit()
      expect(sent).toHaveLength(1)
      // No field on the page shows it, so the form does.
      expect(message()).toBe(FAILED)
      expect(String(form.error())).toContain('id — Invalid UUID')
    })
  }

  it('an id with a default in the schema is sent', async () => {
    const { sent, fetcher } = server()
    const tasks = defineFeature({
      name: 'tasks',
      schema: z.object({ id: z.string().default('draft'), title: z.string() }),
      api: '/tasks',
      fetcher,
    })
    const { form } = page(tasks, ['title'])
    await form.handleSubmit()
    expect(sent.map((r) => r.body)).toEqual([{ id: 'draft', title: '' }])
  })

  it('an id with a field on the page is asked of the user', async () => {
    const { sent, fetcher } = server()
    const pages = defineFeature({ name: 'pages', schema: z.object({ id: z.string().min(1), title: z.string() }), api: '/pages', fetcher })
    const { form, error, message } = page(pages, ['id', 'title'])
    await form.handleSubmit()
    expect(sent).toEqual([])
    expect(error('id')).not.toBe('')
    expect(message()).toBe('')
    form.setFieldValue('id', 'about')
    await form.handleSubmit()
    expect(sent.map((r) => r.body)).toEqual([{ id: 'about', title: '' }])
  })

  it('an edit form still sends to the address of the item', async () => {
    const { sent, fetcher } = server({ id: UUID, title: 'Old' })
    const tasks = defineFeature({ name: 'tasks', schema: z.object({ id: z.uuid(), title: z.string() }), api: '/tasks', fetcher })
    const { form } = page(tasks, ['title'], { mode: 'edit', id: UUID })
    await vi.waitFor(() => expect(form.record.pending()).toBe(false))
    form.setFieldValue('title', 'New')
    await form.handleSubmit()
    expect(sent).toEqual([{ method: 'PUT', url: `/tasks/${UUID}`, body: { id: UUID, title: 'New' } }])
  })
})

describe('an edit form whose record comes without an id', () => {
  const schemas = {
    Zod: z.object({ id: z.uuid(), title: z.string() }),
    Valibot: v.object({ id: v.pipe(v.string(), v.uuid()), title: v.string() }),
  }
  for (const [name, schema] of Object.entries(schemas)) {
    it(`${name}: the address names the item, so the form neither asks for the id nor sends a blank one`, async () => {
      const { sent, fetcher } = server({ title: 'Old' })
      const tasks = defineFeature<{ id?: string; title: string }>({
        name: 'tasks',
        schema: schema as never,
        initialValues: { title: '' },
        api: '/tasks',
        fetcher,
      })
      const { form, message } = page(tasks, [], { mode: 'edit', id: UUID })
      await vi.waitFor(() => expect(form.record.pending()).toBe(false))
      form.setFieldValue('title', 'New')
      await form.handleSubmit()
      expect(sent).toEqual([{ method: 'PUT', url: `/tasks/${UUID}`, body: { title: 'New' } }])
      expect(message()).toBe('')
    })
  }
})

describe('reference() in the schema of a library', () => {
  const users = { name: 'users' }
  const schemas = {
    Zod: () => z.object({ title: z.string(), who: reference(users) }),
    // Zod 3 takes it, its types do not: they ask for the methods of its own class.
    Zod3: () => z3.object({ title: z3.string(), who: reference(users) as unknown as z3.ZodType<string | number> }),
    Valibot: () => v.object({ title: v.string(), who: reference(users) }),
    ArkType: () => type({ title: 'string', who: reference(users) }),
  }
  for (const [name, schema] of Object.entries(schemas)) {
    it(`${name}: the form submits, and a wrong value is an error of that field`, async () => {
      const { sent, fetcher } = server()
      const tickets = defineFeature<{ title: string; who: string | number }>({
        name: 'tickets',
        schema: schema() as never,
        initialValues: { title: '', who: '' },
        api: '/tickets',
        fetcher,
      })
      const { form } = page(tickets, [])
      form.setFieldValue('title', 'Fix')
      for (const who of ['u1', 7]) {
        form.setFieldValue('who', who)
        await form.handleSubmit()
        expect(sent.pop()?.body).toEqual({ title: 'Fix', who })
      }
      for (const who of [true, null, undefined, {}, Number.NaN]) {
        form.setFieldValue('who', who as never)
        await form.handleSubmit()
        expect(sent).toEqual([])
        expect(form.errors().who).toContain('users')
      }
    })
  }

  it('may be left out where the schema says so', () => {
    const schema = z.object({ who: z.optional(reference(users)), other: z.nullable(reference(users)) })
    expect(schema.safeParse({ other: null }).success).toBe(true)
    expect(schema.safeParse({ who: 'u1', other: 'u2' }).data).toEqual({ who: 'u1', other: 'u2' })
    expect(schema.safeParse({ who: true, other: null }).success).toBe(false)
    expect(extractFields(schema)).toMatchObject([
      { name: 'who', type: 'reference', referenceTo: 'users', optional: true },
      { name: 'other', type: 'reference', referenceTo: 'users', optional: true },
    ])
  })

  it('keeps its mark, also when Zod is asked for a JSON schema', () => {
    expect(isReference(schemas.Zod().shape.who)).toBe(true)
    expect(z.toJSONSchema(schemas.Zod())).toMatchObject({ properties: { who: { type: ['string', 'number'] } }, required: ['title', 'who'] })
  })

  it('types: the value is a string or a number', () => {
    expectTypeOf<z.infer<ReturnType<typeof schemas.Zod>>['who']>().toEqualTypeOf<string | number>()
    expectTypeOf<z3.infer<ReturnType<typeof schemas.Zod3>>['who']>().toEqualTypeOf<string | number>()
    expectTypeOf<v.InferOutput<ReturnType<typeof schemas.Valibot>>['who']>().toEqualTypeOf<string | number>()
    expectTypeOf<ReturnType<typeof schemas.ArkType>['infer']['who']>().toEqualTypeOf<string | number>()
    const tickets = defineFeature({ name: 'tickets', schema: schemas.Zod(), api: '/tickets' })
    type Values = Parameters<ReturnType<typeof tickets.useForm>['setInitialValues']>[0]
    expectTypeOf<NonNullable<Values['who']>>().toEqualTypeOf<string | number>()
  })
})
