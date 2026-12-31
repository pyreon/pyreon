/**
 * Unions that are merged with other parts of an `allOf`, and one answer per member, for the Swift and Kotlin models.
 *
 * Apart from the tag every property is optional, so an answer that is read as the wrong member does not fail: it comes
 * back without a property.
 */
type Schema = Record<string, unknown>

const text = { type: 'string' }
const ref = (name: string): Schema => ({ $ref: `#/components/schemas/${name}` })
const object = (properties: Schema, required: string[] = []): Schema => ({ type: 'object', properties, required })
const by = (property: string, members: Record<string, string>): Schema => ({
  oneOf: [...new Set(Object.values(members))].map(ref),
  discriminator: { propertyName: property, mapping: Object.fromEntries(Object.entries(members).map(([tag, name]) => [tag, `#/components/schemas/${name}`])) },
})
/** A member whose tag is one fixed value. */
const fixed = (tag: string, more: Schema): Schema => object({ kind: { type: 'string', enum: [tag] }, ...more }, ['kind'])
/** A member whose tag is any text: only the discriminator says which values lead to it. */
const open = (more: Schema): Schema => object({ kind: text, ...more }, ['kind'])

const MODELS: Record<string, Schema> = {
  Cat: fixed('cat', { meows: text }),
  Dog: fixed('dog', { barks: text }),
  Fish: fixed('fish', { swims: text }),
  Pet: by('kind', { cat: 'Cat', dog: 'Dog' }),
  Animal: by('kind', { cat: 'Cat', dog: 'Dog', fish: 'Fish' }),
  PetOrFish: { oneOf: [ref('Pet'), ref('Fish')] },
  Tagless: { oneOf: [ref('Cat'), ref('Dog')], discriminator: { propertyName: 'kind' } },
  Car: open({ doors: text }),
  Boat: open({ sails: text }),
  Truck: { allOf: [ref('Car'), object({ load: text })] },
  Van: { allOf: [ref('Truck'), object({ seats: text })] },
  Bike: open({ bell: text }),
  Vehicle: by('kind', { car: 'Car', boat: 'Boat', ship: 'Boat', truck: 'Truck' }),
  Small: object({ size: { type: 'string', enum: ['s'] }, box: text }, ['size']),
  Large: object({ size: { type: 'string', enum: ['l'] }, crate: text }, ['size']),
  Pack: by('size', { s: 'Small', l: 'Large' }),
  Note: object({ note: text }),
  ByPhoneOrMail: { anyOf: [object({ phone: text }, ['phone']), object({ mail: text }, ['mail'])] },
}

interface Merge {
  parts: Schema[]
  /** One per member. */
  answers: Schema[]
}

/** The parts of one `allOf`. */
const PARTS: Record<string, Merge> = {
  WithObject: { parts: [ref('Pet'), object({ note: text })], answers: [{ kind: 'cat', meows: 'a', note: 'n' }, { kind: 'dog', barks: 'b', note: 'n' }] },
  UnionInUnion: {
    parts: [ref('PetOrFish'), object({ note: text })],
    answers: [{ kind: 'cat', meows: 'a', note: 'n' }, { kind: 'dog', barks: 'b', note: 'n' }, { kind: 'fish', swims: 'c', note: 'n' }],
  },
  UnionWithoutTags: {
    parts: [ref('Pet'), ref('ByPhoneOrMail')],
    answers: [{ kind: 'cat', meows: 'a', phone: '1' }, { kind: 'cat', meows: 'a', mail: 'm' }, { kind: 'dog', barks: 'b', phone: '1' }, { kind: 'dog', barks: 'b', mail: 'm' }],
  },
  UnionWithoutTagsFirst: { parts: [ref('ByPhoneOrMail'), ref('Pet')], answers: [{ kind: 'cat', meows: 'a', mail: 'm' }, { kind: 'dog', barks: 'b', phone: '1' }] },
  UnionInUnionAndUnion: {
    parts: [ref('ByPhoneOrMail'), ref('PetOrFish')],
    answers: [{ kind: 'cat', meows: 'a', mail: 'm' }, { kind: 'dog', barks: 'b', phone: '1' }, { kind: 'fish', swims: 'c', mail: 'm' }],
  },
  OneMemberWithTagOfItsOwn: { parts: [{ oneOf: [ref('Note')], discriminator: { propertyName: 'note' } }, ref('Pet')], answers: [{ kind: 'cat', meows: 'a', note: 'n' }, { kind: 'dog', barks: 'b', note: 'n' }] },
  TwoDiscriminators: {
    parts: [ref('Pet'), ref('Pack')],
    answers: [
      { kind: 'cat', meows: 'a', size: 's', box: 'x' }, { kind: 'cat', meows: 'a', size: 'l', crate: 'y' },
      { kind: 'dog', barks: 'b', size: 's', box: 'x' }, { kind: 'dog', barks: 'b', size: 'l', crate: 'y' },
    ],
  },
  FewerMembers: { parts: [ref('Animal'), { oneOf: [ref('Dog'), ref('Fish')] }], answers: [{ kind: 'dog', barks: 'b' }, { kind: 'fish', swims: 'c' }] },
  FewerTags: { parts: [ref('Animal'), object({ kind: { type: 'string', enum: ['dog', 'fish'] } })], answers: [{ kind: 'dog', barks: 'b' }, { kind: 'fish', swims: 'c' }] },
  OneTagLeftNextToOpenTag: { parts: [{ oneOf: [ref('Pet'), ref('Car')] }, object({ kind: { type: 'string', enum: ['dog', 'car'] } })], answers: [{ kind: 'dog', barks: 'b' }, { kind: 'car', doors: 'a' }] },
  NamesAsTags: { parts: [ref('Tagless'), ref('ByPhoneOrMail')], answers: [{ kind: 'cat', meows: 'a', mail: 'm' }, { kind: 'dog', barks: 'b', phone: '1' }] },
  InlineMembers: {
    parts: [{ oneOf: [fixed('cat', { meows: text }), fixed('dog', { barks: text })], discriminator: { propertyName: 'kind' } }, ref('ByPhoneOrMail')],
    answers: [{ kind: 'cat', meows: 'a', mail: 'm' }, { kind: 'dog', barks: 'b', phone: '1' }],
  },
  OpenTags: {
    parts: [ref('Vehicle'), object({ note: text })],
    answers: [
      { kind: 'car', doors: 'a', note: 'n' }, { kind: 'boat', sails: 'b', note: 'n' }, { kind: 'ship', sails: 'b', note: 'n' }, { kind: 'truck', doors: 'a', load: 'l', note: 'n' },
    ],
  },
  OpenTagsAndMember: { parts: [ref('Vehicle'), ref('Car')], answers: [{ kind: 'car', doors: 'a' }, { kind: 'boat', sails: 'b', doors: 'a' }, { kind: 'truck', doors: 'a', load: 'l' }] },
  FixedTagsWithoutDiscriminator: { parts: [{ oneOf: [ref('Cat'), ref('Dog')] }, object({ note: text })], answers: [{ kind: 'cat', meows: 'a', note: 'n' }, { kind: 'dog', barks: 'b', note: 'n' }] },
  FixedTagNextToUnion: { parts: [{ oneOf: [ref('Fish'), ref('Pet')] }, object({ note: text })], answers: [{ kind: 'fish', swims: 'c', note: 'n' }, { kind: 'dog', barks: 'b', note: 'n' }] },
  OpenTagsAndUnion: { parts: [ref('Vehicle'), { oneOf: [ref('Car'), ref('Boat')] }], answers: [{ kind: 'car', doors: 'a' }, { kind: 'boat', sails: 'b' }, { kind: 'truck', doors: 'a', load: 'l' }] },
}
/** One field, as a base model declares it and as a child model declares it again. */
const FIELDS: Record<string, Merge> = {
  UnionAgainAsObject: { parts: [ref('PetOrFish'), object({ note: text })], answers: [{ kind: 'dog', barks: 'b', note: 'n' }, { kind: 'fish', swims: 'c', note: 'n' }] },
  ObjectAgainAsUnion: { parts: [ref('Car'), ref('Vehicle')], answers: [{ kind: 'car', doors: 'a' }, { kind: 'boat', sails: 'b', doors: 'a' }, { kind: 'truck', doors: 'a', load: 'l' }] },
  UnionAgainAsMember: { parts: [ref('Vehicle'), ref('Truck')], answers: [{ kind: 'truck', doors: 'a', load: 'l' }] },
  UnionInUnionAgain: { parts: [{ oneOf: [ref('Cat'), ref('Vehicle')] }, ref('Vehicle')], answers: [{ kind: 'boat', sails: 'b' }, { kind: 'truck', doors: 'a', load: 'l' }] },
  UnionAgainWithOneMore: { parts: [by('kind', { car: 'Car', boat: 'Boat' }), by('kind', { car: 'Car', boat: 'Boat', bike: 'Bike' })], answers: [{ kind: 'boat', sails: 'b' }, { kind: 'bike', bell: 'c' }] },
  UnionAgainWithOthers: { parts: [by('kind', { truck: 'Truck', van: 'Van' }), by('kind', { car: 'Car', van: 'Van', boat: 'Boat' })], answers: [{ kind: 'van', doors: 'a', load: 'l', seats: 's' }] },
  MemberMadeOfAnother: { parts: [by('kind', { car: 'Car', truck: 'Truck' }), by('kind', { car: 'Car', truck: 'Truck' })], answers: [{ kind: 'car', doors: 'a' }, { kind: 'truck', doors: 'a', load: 'l' }] },
  SameUnionAgain: { parts: [ref('Vehicle'), by('kind', { boat: 'Boat', truck: 'Truck' })], answers: [{ kind: 'boat', sails: 'b' }, { kind: 'truck', doors: 'a', load: 'l' }] },
}

const fieldName = (name: string): string => `${name}Base`
const merged = Object.entries(PARTS).map(([name, { parts }]) => [name, { allOf: parts }])
const declaredAgain = Object.entries(FIELDS).flatMap(([name, { parts: [first = {}, again = {}] }]) => [
  [fieldName(name), object({ value: first })],
  [name, { allOf: [ref(fieldName(name)), object({ value: again })] }],
])

export const MERGED_UNIONS = JSON.stringify({
  openapi: '3.0.3',
  info: { title: 'T', version: '1' },
  servers: [{ url: 'https://api.test' }],
  paths: {},
  components: { schemas: { ...MODELS, ...Object.fromEntries([...merged, ...declaredAgain]) } },
})

/** The model that reads each answer, and the answer. */
export const ANSWERS = [
  ...Object.entries(PARTS).flatMap(([model, { answers }]) => answers.map((answer) => ({ model, json: JSON.stringify(answer) }))),
  ...Object.entries(FIELDS).flatMap(([model, { answers }]) => answers.map((value) => ({ model, json: JSON.stringify({ value }) }))),
]

const ordered = (value: unknown, like: unknown): unknown => {
  if (typeof value !== 'object' || value === null || typeof like !== 'object' || like === null) return value
  const order = Object.keys(like)

  return Object.fromEntries(
    Object.entries(value)
      .toSorted(([a], [b]) => order.indexOf(a) - order.indexOf(b))
      .map(([key, inner]) => [key, ordered(inner, (like as Schema)[key])]),
  )
}

/** What a program wrote back, one answer a line, with the properties in the order of the answer. */
export function writtenBack(output: string): string[] {
  return output
    .trim()
    .split('\n')
    .map((line, i) => (line.startsWith('{') ? JSON.stringify(ordered(JSON.parse(line), JSON.parse(ANSWERS[i]?.json ?? '{}'))) : line))
}
