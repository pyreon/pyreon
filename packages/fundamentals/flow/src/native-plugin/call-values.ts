/**
 * The fields of an options literal as the values of a native call. The web runs them in the order written; the runtime
 * declares its own. `inSourceOrder` keeps the web's order, and the marked values are named by their field.
 */
import type { ExprIR, SourceValue } from '@pyreon/native-compiler/plugin-api'

/** The numbers the Swift runtime takes as `Double`, by the name of their field. */
export const DOUBLE_FIELDS: ReadonlySet<string> = new Set([
  'width', 'height', 'strokeWidth', 'interactionWidth', 'curvature', 'borderRadius', 'offset', 'x', 'y', 'zoom', 'duration',
  'nodeSpacing', 'layerSpacing', 'animationDuration', 'sourceX', 'sourceY', 'targetX', 'targetY',
])

type ObjectLiteral = Extract<ExprIR, { kind: 'object' }>
export type ObjectField = ObjectLiteral['fields'][number]

/** A literal's fields as values named by their field, `prefix` before the name (`pathOptions.offset`). */
export const fieldValues = (literal: ObjectLiteral, prefix = ''): SourceValue[] =>
  literal.fields.map((f) => ({ key: `${prefix}${f.name}`, value: f.value }))

/** An edge literal's values. The native edge takes each `pathOptions` field as an argument of its own. */
export const edgeValues = (edge: ObjectLiteral): SourceValue[] =>
  edge.fields.flatMap((f) => (f.name === 'pathOptions' && f.value.kind === 'object' ? fieldValues(f.value, 'pathOptions.') : [{ key: f.name, value: f.value }]))

/** The values of a whole call: argument 1 is `1`, and its fields `1.zoom` when it is a literal. */
export const argumentValues = (args: readonly ExprIR[]): SourceValue[] =>
  args.flatMap((value, i) => (value.kind === 'object' ? fieldValues(value, `${i}.`) : [{ key: `${i}`, value }]))

/** The fields in the order the runtime declares them: Swift takes labelled arguments in no other. */
export const inDeclaredOrder = (fields: readonly ObjectField[], declared: readonly string[]): ObjectField[] =>
  declared.flatMap((name) => fields.filter((f) => f.name === name))
