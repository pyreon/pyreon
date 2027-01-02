/**
 * Answers, bodies, events and parameters, each with what Lathe says about it for iOS and Android: nothing, or the places that
 * native code has no type for. `native-gaps.test.ts` holds the words to `swiftc` and `kotlinc`.
 *
 * Every shape is one operation with a tag of its own, so it is one native file, and its models have names of their
 * own, so all files can be built as one app.
 */
import type { LatheSection } from '../../core/config'

type Json = Record<string, unknown>

export interface NativeShape {
  /** The schema the operation carries, and where: in the answer unless it says otherwise. */
  readonly schema: Json
  readonly as?: 'answer' | 'body' | 'result' | 'event' | 'path' | 'query' | 'optionalQuery'
  readonly models?: Readonly<Record<string, Json>>
  /** The places without a native type. Without it the operation is built. */
  readonly gaps?: readonly string[]
  /**
   * The compilers that build it although it is left out. `kotlinc` alone: an app is written for both. Both: it is
   * written as one scalar, and a value of the other type in the answer cannot be read; or the answer may be `null` as
   * a whole, and there is no component for that either.
   */
  readonly built?: readonly ('swiftc' | 'kotlinc')[]
  /** Its types are fine, and it has no component for this reason. The endpoint is in the file. */
  readonly noComponent?: string
  /** It has a component that does not send the optional parameter. */
  readonly leftOut?: readonly string[]
}

const TEXT = { type: 'string' }
const INT = { type: 'integer' }
const NUM = { type: 'number' }
const NULL = { type: 'null' }
const NO_FIELDS = { type: 'object', properties: {} }
const ref = (name: string): Json => ({ $ref: `#/components/schemas/${name}` })
const list = (items: Json): Json => ({ type: 'array', items })
const map = (additionalProperties: Json | boolean): Json => ({ type: 'object', additionalProperties })
const object = (properties: Json, required: string[] = Object.keys(properties)): Json => ({ type: 'object', required, properties })

export const SHAPES: Readonly<Record<string, NativeShape>> = {
  // What native code has a type for.
  aModel: { schema: ref('Lamp'), models: { Lamp: object({ watts: NUM, on: { type: 'boolean' }, pieces: INT, note: TEXT }, ['watts']) } },
  anInlineObject: { schema: object({ watts: NUM, size: object({ w: INT, h: INT }) }) },
  aListOfModels: { schema: list(ref('Bulb')), models: { Bulb: object({ watts: NUM }) } },
  aListOfInlineObjects: { schema: list(object({ watts: NUM })) },
  aListOfLists: { schema: ref('Grid'), models: { Grid: object({ rows: list(list(INT)) }) } },
  aMapOfNumbers: { schema: map(NUM) },
  aMapOfLists: { schema: ref('Index'), models: { Index: object({ byLetter: map(list(TEXT)) }) } },
  aMapOfMaps: { schema: ref('Matrix'), models: { Matrix: object({ cells: map(map(NUM)) }) } },
  aListOfMaps: { schema: ref('Sheet'), models: { Sheet: object({ rows: list(map(TEXT)) }) } },
  aText: { schema: TEXT },
  anEnum: { schema: ref('Ticket'), models: { Ticket: object({ state: { type: 'string', enum: ['open', 'done'] }, level: { type: 'integer', enum: [1, 2] } }) } },
  aNullableField: { schema: ref('Plug'), models: { Plug: object({ volts: { type: ['integer', 'null'] }, maker: { anyOf: [ref('Maker'), NULL] } }), Maker: object({ name: TEXT }) } },
  aListWithNulls: { schema: ref('Row'), models: { Row: object({ cells: list({ type: ['string', 'null'] }) }) } },
  twoKindsOfText: { schema: ref('Code'), models: { Code: object({ value: { oneOf: [TEXT, { type: 'string', format: 'uuid' }] } }) } },
  knownTextsOrAny: { schema: ref('Colour'), models: { Colour: object({ value: { anyOf: [TEXT, { type: 'string', enum: ['red', 'blue'] }] } }) } },
  twoEnumsOfTexts: { schema: ref('Side'), models: { Side: object({ value: { oneOf: [{ type: 'string', enum: ['left'] }, { const: 'right' }] } }) } },
  twoEnumsOfNumbers: { schema: ref('Floor'), models: { Floor: object({ value: { oneOf: [{ type: 'integer', enum: [1] }, { type: 'integer', enum: [2] }] } }) } },
  theSameModelTwice: { schema: ref('Twins'), models: { Twins: object({ value: { anyOf: [ref('Half'), ref('Half')] } }), Half: object({ size: NUM }) } },
  wholeOrNumber: { schema: ref('Count'), models: { Count: object({ value: { oneOf: [INT, NUM] }, several: { type: ['integer', 'number', 'null'] }, listed: list({ anyOf: [INT, NUM] }) }) } },
  fractionsInAnEnum: { schema: ref('Ratio'), models: { Ratio: object({ value: { type: 'number', enum: [0.5, 1] }, half: { const: 0.5 }, step: { anyOf: [INT, { enum: [0.5] }] } }) } },
  aTextOrNull: { schema: ref('Name'), models: { Name: object({ value: { oneOf: [TEXT, NULL] } }) } },
  aListThatLeadsBack: { schema: ref('Branch'), models: { Branch: object({ name: TEXT, twigs: list(ref('Branch')) }) } },
  aMapThatLeadsBack: { schema: ref('Folder'), models: { Folder: object({ name: TEXT, folders: map(ref('Folder')) }) } },
  declaredFieldsAndOthers: { schema: ref('Tagged'), models: { Tagged: { ...object({ id: TEXT }), additionalProperties: true } } },

  aListOfEnums: { schema: ref('Palette'), models: { Palette: object({ colours: list({ type: 'string', enum: ['red', 'blue'] }), sizes: map({ type: 'integer', enum: [1, 2] }) }) } },
  aListThatMayBeNull: { schema: ref('Basket'), models: { Basket: object({ items: { type: ['array', 'null'], items: TEXT }, prices: { anyOf: [map(NUM), NULL] } }) } },
  aListOfListsOfObjects: { schema: ref('Board'), models: { Board: object({ rows: list(list(object({ x: INT }))) }) } },
  aListOfTexts: { schema: list(TEXT) },
  aListOfTextsAndNulls: { schema: list({ type: ['string', 'null'] }) },
  aListOfModelsAndNulls: { schema: list({ anyOf: [ref('Chair'), NULL] }), models: { Chair: object({ legs: INT }) } },
  datesAndIds: { schema: ref('Event'), models: { Event: object({ at: { type: 'string', format: 'date-time' }, id: { type: 'string', format: 'uuid' }, big: { type: 'integer', format: 'int64' }, raw: { type: 'string', format: 'byte' } }) } },
  aConstant: { schema: ref('Kind'), models: { Kind: object({ tag: { const: 'x' }, sure: { const: true } }) } },
  namedList: { schema: ref('Shops'), models: { Shops: list(ref('Stall')), Stall: object({ name: TEXT }) } },
  namedMap: { schema: ref('Stock'), models: { Stock: map(ref('Piece')), Piece: object({ left: INT }) } },
  mergedModels: { schema: ref('Dog'), models: { Dog: { allOf: [ref('Animal'), object({ breed: TEXT })] }, Animal: object({ name: TEXT }) } },

  // Free-form JSON.
  aFreeField: { schema: ref('Box'), models: { Box: object({ id: TEXT, extra: {} }) }, gaps: ['Box.extra'] },
  aFreeObject: { schema: ref('Crate'), models: { Crate: object({ id: TEXT, extra: { type: 'object' } }) }, gaps: ['Crate.extra{}'] },
  aFreeMap: { schema: ref('Chest'), models: { Chest: object({ id: TEXT, extra: map(true) }) }, gaps: ['Chest.extra{}'] },
  aFreeList: { schema: ref('Shelf'), models: { Shelf: object({ id: TEXT, extra: list({}) }) }, gaps: ['Shelf.extra[]'] },
  aListOfFreeMaps: { schema: ref('Rack'), models: { Rack: object({ id: TEXT, extra: list({ type: 'object' }) }) }, gaps: ['Rack.extra[]{}'] },
  aFreeAnswer: { schema: list({ type: 'object' }), gaps: ['GET /aFreeAnswer response[]{}'] },
  aFreeFieldFarDown: {
    schema: ref('House'),
    models: { House: object({ rooms: list(ref('Room')) }), Room: object({ door: ref('Door') }), Door: object({ lock: {} }) },
    gaps: ['Door.lock'],
  },
  aModelWithoutFields: {
    schema: object({ id: TEXT, nothing: ref('Nothing') }),
    models: { Nothing: { type: 'object', additionalProperties: false } },
    gaps: ['GET /aModelWithoutFields response.nothing{}'],
  },
  anObjectWithoutFields: { schema: NO_FIELDS, gaps: ['GET /anObjectWithoutFields response'] },
  aFieldWithoutFields: { schema: ref('Links'), models: { Links: object({ id: TEXT, links: NO_FIELDS, more: list(NO_FIELDS) }) }, gaps: ['Links.links', 'Links.more[]'] },
  aNamedObjectWithoutFields: { schema: ref('Result'), models: { Result: NO_FIELDS }, gaps: ['GET /aNamedObjectWithoutFields response'] },
  aResultWithoutFields: { as: 'result', schema: NO_FIELDS, gaps: ['POST /aResultWithoutFields response'] },
  aBodyWithoutFields: { as: 'body', schema: NO_FIELDS, gaps: ['POST /aBodyWithoutFields body'], built: ['kotlinc'] },
  aFreeFieldBehindName: { schema: ref('Bag'), models: { Bag: object({ things: ref('Anything') }), Anything: list({}) }, gaps: ['Bag.things[]'] },

  // One of several types.
  textOrNumber: { schema: ref('Price'), models: { Price: object({ value: { oneOf: [TEXT, NUM] } }) }, gaps: ['Price.value'] },
  severalTypesAtOnce: { schema: ref('Cell'), models: { Cell: object({ value: { type: ['string', 'integer'] } }) }, gaps: ['Cell.value'] },
  textOrList: { schema: ref('Query'), models: { Query: object({ value: { oneOf: [TEXT, list(TEXT)] } }) }, gaps: ['Query.value'] },
  textsAndNumbersInAnEnum: { schema: ref('Mode'), models: { Mode: object({ value: { enum: ['auto', 1, 2] } }) }, gaps: ['Mode.value'], built: ['swiftc', 'kotlinc'] },
  oneOfTwoModels: {
    schema: ref('Shape'),
    models: {
      Shape: { oneOf: [ref('Circle'), ref('Square')], discriminator: { propertyName: 'kind' } },
      Circle: object({ kind: { type: 'string', enum: ['circle'] }, radius: NUM }),
      Square: object({ kind: { type: 'string', enum: ['square'] }, side: NUM }),
    },
    gaps: ['GET /oneOfTwoModels response'],
  },
  aFieldOfTwoModels: {
    schema: ref('Parcel'),
    models: { Parcel: object({ from: { oneOf: [ref('Shop'), ref('Person')] } }), Shop: object({ vat: TEXT }), Person: object({ born: INT }) },
    gaps: ['Parcel.from'],
  },
  aListOfTwoInlineObjects: {
    schema: ref('Log'),
    models: { Log: object({ lines: list({ oneOf: [object({ text: TEXT }), object({ code: INT })] }) }) },
    gaps: ['Log.lines[]'],
  },

  // A value of a type inside the same type.
  aModelInItself: { schema: ref('Station'), models: { Station: object({ name: TEXT, next: { anyOf: [ref('Station'), NULL] } }) }, gaps: ['Station.next'], built: ['kotlinc'] },
  twoModelsInEachOther: {
    schema: ref('Egg'),
    models: { Egg: object({ from: { anyOf: [ref('Hen'), NULL] } }), Hen: object({ first: ref('Egg') }) },
    gaps: ['Egg.from', 'Hen.first'],
    built: ['kotlinc'],
  },
  aModelInItselfIfAny: { schema: ref('Step'), models: { Step: object({ name: TEXT, next: ref('Step') }, ['name']) }, gaps: ['Step.next'], built: ['kotlinc'] },
  aModelInItselfFarDown: {
    schema: ref('Page'),
    models: { Page: object({ text: TEXT, more: object({ next: { anyOf: [ref('Page'), NULL] } }) }) },
    gaps: ['Page.more.next'],
    built: ['kotlinc'],
  },
  aListInItself: { schema: ref('Nest'), models: { Nest: object({ inner: ref('Nested') }), Nested: list(ref('Nested')) }, gaps: ['Nest.inner[]', 'Nested[]'] },

  // Nothing but `null`, and an answer that may be `null` as a whole.
  onlyNull: { schema: ref('Gone'), models: { Gone: object({ id: TEXT, was: NULL }) }, gaps: ['Gone.was'] },
  anEnumWithNull: { schema: ref('Empty'), models: { Empty: object({ was: { enum: ['gone', null] } }) } },
  aModelOrNull: { schema: { anyOf: [ref('Seat'), NULL] }, models: { Seat: object({ row: INT }) }, noComponent: 'its answer may be `null`' },
  aListOrNull: { schema: { type: ['array', 'null'], items: TEXT }, noComponent: 'its answer may be `null`' },
  alwaysNull: { schema: NULL, gaps: ['GET /alwaysNull response'], built: ['swiftc', 'kotlinc'] },
  aFreeListOrNull: { schema: { type: ['array', 'null'], items: {} }, gaps: ['GET /aFreeListOrNull response[]'], built: ['swiftc', 'kotlinc'] },
  aResultOrNull: { as: 'result', schema: { anyOf: [ref('Stool'), NULL] }, models: { Stool: object({ row: INT }) } },

  // What is sent, and what a stream brings.
  aBody: { as: 'body', schema: ref('Draft'), models: { Draft: object({ title: TEXT, pages: INT }) } },
  anInlineBody: { as: 'body', schema: object({ title: TEXT, tags: list(TEXT), size: object({ w: INT }) }) },
  aListAsBody: { as: 'body', schema: list(ref('Letter')), models: { Letter: object({ text: TEXT }) } },
  aTextAsBody: { as: 'body', schema: TEXT },
  aMapAsBody: { as: 'body', schema: map(NUM) },
  aBodyOrNull: { as: 'body', schema: { anyOf: [ref('Wish'), NULL] }, models: { Wish: object({ text: TEXT }) } },
  aBodyOfTwoModels: { as: 'body', schema: { oneOf: [ref('Card'), ref('Cash')] }, models: { Card: object({ number: TEXT }), Cash: object({ coins: INT }) }, gaps: ['POST /aBodyOfTwoModels body'], built: ['kotlinc'] },
  aListAsResult: { as: 'result', schema: list(ref('Coin')), models: { Coin: object({ worth: INT }) } },
  anInlineEvent: { as: 'event', schema: object({ at: INT, place: object({ x: NUM }) }) },
  aTextEvent: { as: 'event', schema: TEXT },
  anEventOrNull: { as: 'event', schema: { anyOf: [ref('Pulse'), NULL] }, models: { Pulse: object({ at: INT }) } },
  aFreeBody: { as: 'body', schema: ref('Note'), models: { Note: object({ title: TEXT, extra: {} }) }, gaps: ['Note.extra'] },
  anEvent: { as: 'event', schema: ref('Tick'), models: { Tick: object({ at: INT }) } },
  aFreeEvent: { as: 'event', schema: ref('Beat'), models: { Beat: object({ at: INT, extra: {} }) }, gaps: ['Beat.extra'] },
  ...parameters(),
}

/** Every type a parameter can have, in the path, in the query, and in the query as an optional one: each with `it` as its name. */
function parameters(): Record<string, NativeShape> {
  const sent: Record<string, Json> = {
    Text: TEXT, Date: { type: 'string', format: 'date-time' }, Whole: INT, Big: { type: 'integer', format: 'int64' }, Number: NUM, Boolean: { type: 'boolean' }, Yes: { const: true },
    Texts: { type: 'string', enum: ['a', 'b'] }, Numbers: { type: 'integer', enum: [1, 2] }, Fractions: { type: 'number', enum: [0.5, 1] }, Constant: { const: 'a' }, TextOrNull: { type: ['string', 'null'] },
    EnumOrNull: { enum: ['a', null] }, AnyNumber: { anyOf: [INT, NUM] }, Named: ref('State'),
  }
  const unsent: Record<string, readonly [schema: Json, why: string]> = {
    TwoTypes: [{ enum: ['all', 10] }, 'an enum of several types'],
    List: [list(TEXT), 'an array'],
    Object: [object({ a: TEXT }), 'an object'],
    Empty: [NO_FIELDS, 'an object'],
    Map: [map(TEXT), 'an object'],
    Union: [{ oneOf: [TEXT, INT] }, 'a union'],
    TextOrList: [{ oneOf: [TEXT, list(TEXT)] }, 'a union'],
    OnlyNull: [NULL, 'a value without a declared type'],
    Free: [{}, 'a value without a declared type'],
  }
  const models = { State: { type: 'string', enum: ['open', 'done'] } }
  const places = ['path', 'query', 'optionalQuery'] as const

  return Object.fromEntries([
    ...places.flatMap((as) => Object.entries(sent).map(([name, schema]) => [`${as}${name}`, { as, schema, models }])),
    ...places.flatMap((as) => Object.entries(unsent).map(([name, [schema, why]]) => [`${as}${name}`, { as, schema, ...(as === 'optionalQuery' ? { leftOut: ['it'] } : { noComponent: `parameter \`it\` is ${why}` }) }])),
  ])
}

const json = (schema: Json): Json => ({ content: { 'application/json': { schema } } })

function operation(name: string, { schema, as = 'answer' }: NativeShape): Json {
  const own = { operationId: name, tags: [name] }
  if (as === 'body') return { post: { ...own, requestBody: { required: true, ...json(schema) }, responses: { 204: { description: 'x' } } } }
  if (as === 'result') return { post: { ...own, responses: { 200: { description: 'x', ...json(schema) } } } }
  if (as === 'event') return { get: { ...own, responses: { 200: { description: 'x', content: { 'application/x-ndjson': { itemSchema: schema, schema } } } } } }

  if (as === 'answer') return { get: { ...own, responses: { 200: { description: 'x', ...json(schema) } } } }

  const it = { name: 'it', in: as === 'path' ? 'path' : 'query', required: as !== 'optionalQuery', schema }

  return { get: { ...own, parameters: [it], responses: { 200: { description: 'x', ...json(object({ ok: { type: 'boolean' } })) } } } }
}

/** One document with the operations of `names`, each beside an operation in the same file that always builds. */
export function specOf(names: readonly string[]): string {
  const paths: Json = {}
  const schemas: Json = {}
  for (const name of names) {
    const shape = SHAPES[name] as NativeShape
    paths[shape.as === 'path' ? `/${name}/at/{it}` : `/${name}`] = operation(name, shape)
    paths[`/${name}/beside`] = { get: { operationId: `${name}Beside`, tags: [name], responses: { 200: { description: 'x', ...json(object({ ok: { type: 'boolean' } })) } } } }
    Object.assign(schemas, shape.models)
  }

  return JSON.stringify({ openapi: '3.1.0', info: { title: 'Shapes', version: '1' }, servers: [{ url: 'https://shapes.test' }], paths, components: { schemas } })
}

export const VALIDATORS = ['pyreon', 'zod'] as const satisfies readonly LatheSection['validator'][]
