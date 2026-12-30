/**
 * The parameters of an operation as PROPS of its generated native component.
 *
 * One function for the data, the mutation and the stream component, asked by the emitter and by the reach report:
 * a parameter is sent by the component, or it is named as left out, or (a required one that cannot be sent) it is the
 * reason why there is no component. Each component used to decide this by itself, and two of them missed a case: an
 * optional query parameter was dropped without a word, and a stream with a required one opened without it.
 */
import { ident } from '../core/naming'
import type { IrOperation, IrParam, IrType } from '../core/ir'
import { bigintAsNumber } from '../core/walk'
import { resolve as resolveType } from './operation-types'
import { tsType } from './schema'

export type NativeComponentKind = 'data' | 'mutation' | 'stream'

/** The props each generated component has besides the parameters. */
const OWN_PROPS: Readonly<Record<NativeComponentKind, readonly string[]>> = {
  data: ['children'],
  mutation: ['children', 'json'],
  stream: ['children', 'enabled', 'json'],
}

/** What a person writes instead, to send what the component leaves out. */
const HOOKS: Readonly<Record<NativeComponentKind, string>> = { data: 'useQuery', mutation: 'useMutation', stream: 'useStream' }

/** The parameters, each with its type resolved: a prop is spelled in place, never by the name of a model. */
export interface RequestProps {
  /** Props that go into the path. */
  readonly path: readonly IrParam[]
  /** Props that go into the query: the required ones, then the optional ones. */
  readonly query: readonly IrParam[]
  /** Optional parameters the component does not send. */
  readonly leftOut: readonly LeftOutParam[]
}

export interface LeftOutParam {
  readonly name: string
  readonly why: string
}

/** The props of the component, or the reason why the operation gets none. */
export function requestProps(op: IrOperation, models: ReadonlyMap<string, IrType>, kind: NativeComponentKind): RequestProps | { readonly blocker: string } {
  const component = `the native ${kind} component`
  const taken = new Set(OWN_PROPS[kind])

  for (const p of op.pathParams) {
    const why = whyNoProp(p.name, taken)
    if (why !== undefined) return { blocker: `its path parameter \`${p.name}\` cannot be a prop of ${component} (${why}).` }
    taken.add(p.name)
  }

  const query: IrParam[] = []
  const leftOut: LeftOutParam[] = []
  for (const p of [...op.queryParams.filter((q) => q.required), ...op.queryParams.filter((q) => !q.required)]) {
    const shape = whyNotScalar(p.type, models)
    const why = shape ?? whyNoProp(p.name, taken)
    if (why === undefined) {
      taken.add(p.name)
      query.push(p)
    } else if (!p.required) {
      leftOut.push({ name: p.name, why })
    } else {
      const cannot = shape === undefined ? `cannot be a prop of ${component} (${why})` : `is ${why}, and ${component} sends scalar query values only`

      return { blocker: `its required query parameter \`${p.name}\` ${cannot}.` }
    }
  }

  for (const [where, params] of [
    ['header', op.headerParams],
    ['cookie', op.cookieParams],
  ] as const) {
    const required = params.find((p) => p.required)
    if (required !== undefined) return { blocker: `its required ${where} parameter \`${required.name}\` is not sent by ${component}, which passes path and query parameters only.` }
  }
  // An optional cookie has no other way natively, so there is nothing to advise.
  leftOut.push(...op.headerParams.map((p) => ({ name: p.name, why: 'a header' })))

  const resolved = (p: IrParam): IrParam => ({ ...p, type: plain(p.type, models) })

  return { path: op.pathParams.map(resolved), query: query.map(resolved), leftOut }
}

/** `requestProps` of an operation that has the component: its blocker was asked for before. */
export function propsOf(op: IrOperation, models: ReadonlyMap<string, IrType>, kind: NativeComponentKind): RequestProps {
  const props = requestProps(op, models, kind)
  if ('blocker' in props) throw new Error(`[Pyreon] lathe: \`${op.id}\` has no native ${kind} component: ${props.blocker}`)

  return props
}

/** The parameters in the type of the component's props. */
export const paramPropTypes = (props: RequestProps): string[] => [...props.path.map((p) => `${p.name}: ${typeOf(p)}`), ...queryTypes(props)]

/** An optional parameter may also be handed `undefined`: a prop that is fed by a signal goes there and back. */
const queryTypes = (props: RequestProps): string[] => props.query.map((p) => (p.required ? `${p.name}: ${typeOf(p)}` : `${p.name}?: ${typeOf(p)} | undefined`))

const typeOf = (p: IrParam): string => spelled(p.type)

/** A number is `Int` or `Double`, as in the models: natively a plain `number` is a whole one. The values of a list stay named. */
const spelled = (type: IrType): string => (type.kind === 'nullable' ? `${spelled(type.inner)} | null` : tsType(type, 0, false, type.kind !== 'enum'))

/** The same parameters in the type of what a write is called with. */
export const paramVarTypes = (props: RequestProps): string[] => [
  ...(props.path.length > 0 ? [`params: { ${props.path.map((p) => `${p.name}: ${typeOf(p)}`).join('; ')} }`] : []),
  ...(props.query.length > 0 ? [`query: { ${queryTypes(props).join('; ')} }`] : []),
]

/** The parameters in the arguments of the endpoint, read from the props. A query value that is `undefined` is not sent. */
export const paramArgs = (props: RequestProps): string[] =>
  (
    [
      ['params', props.path],
      ['query', props.query],
    ] as const
  )
    .filter(([, params]) => params.length > 0)
    .map(([key, params]) => `${key}: { ${params.map((p) => `${p.name}: props.${p.name}`).join(', ')} }`)

/** What the comment above a component says about the parameters it leaves out, and what to do. */
export function leftOutDoc(op: IrOperation, leftOut: readonly LeftOutParam[], kind: NativeComponentKind): string[] {
  if (leftOut.length === 0) return []
  const names = leftOut.map((p) => `\`${p.name}\` (${p.why})`).join(', ')

  return ['', `Not sent: ${names}. To send ${leftOut.length === 1 ? 'it' : 'them'}, use \`${HOOKS[kind]}\` with \`${op.id}\`.`]
}

/** What the comment says about the optional ones among the props. */
export function optionalDoc(props: RequestProps): string {
  const optional = props.query.filter((p) => !p.required)
  if (optional.length === 0) return ''

  return ` ${optional.map((p) => `\`${p.name}\``).join(', ')} ${optional.length === 1 ? 'is' : 'are'} optional, and left out of the request while \`undefined\`.`
}

function whyNoProp(name: string, taken: ReadonlySet<string>): string | undefined {
  if (ident(name) !== name) return 'not a plain identifier'
  if (taken.has(name)) return 'the name is taken'
  // `View.body` is the content of a SwiftUI view.
  if (name === 'body') return 'a SwiftUI view has a `body` of its own'

  return undefined
}

/** The type itself where a model only gives it a name. */
function plain(type: IrType, models: ReadonlyMap<string, IrType>): IrType {
  const t = bigintAsNumber(resolveType(type, models))

  return t.kind === 'nullable' ? { ...t, inner: plain(t.inner, models) } : t
}

/** `undefined` for a value the query of a native request can hold as one text: a string, a number, a boolean, or null for none. */
function whyNotScalar(type: IrType, models: ReadonlyMap<string, IrType>): string | undefined {
  const t = plain(type, models)
  switch (t.kind) {
    case 'string':
    case 'number':
    case 'boolean':
    case 'enum':
      return undefined
    case 'nullable':
      return whyNotScalar(t.inner, models)
    case 'array':
      return 'an array'
    case 'object':
      return 'an object'
    case 'union':
      return 'a union'
    default:
      return 'a value without a declared type'
  }
}
