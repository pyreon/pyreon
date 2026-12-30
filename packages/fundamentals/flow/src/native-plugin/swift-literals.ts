/**
 * Literal helpers for the Swift flow lowering: node / edge / marker / handle / position
 * literals and the path-helper calls, moved verbatim from the compiler's Swift emitter.
 */
import { type ExprIR, inSourceOrder, isNumericLiteralOrNegation, type OrderedValues, swiftStr } from '@pyreon/native-compiler/plugin-api'
import { DOUBLE_FIELDS, edgeValues, fieldValues, inDeclaredOrder, type ObjectField } from './call-values'
import { isFlowHandlePosition, type StaticFlowHandle } from './collect'
import { HANDLED_FLOW_EDGE_FIELDS, HANDLED_FLOW_NODE_FIELDS, FLOW_LAYOUT_OPTION_KEYS, SWIFT_FLOW_STATE_INIT_LABELS, addEdgeDropWarnings, droppedFlowFieldsWarning } from './lowering'
import { host } from './swift-facade'

export const SWIFT_FLOW_INIT_RANK: ReadonlyMap<string, number> = new Map(SWIFT_FLOW_STATE_INIT_LABELS.map((label, i) => [label, i]))

/** Declaration rank of one `label: value` init argument; an unknown label sorts last (and fails swiftc loudly). */
export function swiftFlowInitRank(arg: string): number {
  return SWIFT_FLOW_INIT_RANK.get(arg.slice(0, arg.indexOf(':')).trim()) ?? Number.MAX_SAFE_INTEGER
}

export function swiftFlowMarker(marker: { type: string; color?: string; width?: number; height?: number; strokeWidth?: number }): string {
  const args = [`type: ${swiftStr(marker.type)}`]
  if (marker.color !== undefined) args.push(`color: ${swiftStr(marker.color)}`)
  if (marker.width !== undefined) args.push(`width: ${marker.width}`)
  if (marker.height !== undefined) args.push(`height: ${marker.height}`)
  if (marker.strokeWidth !== undefined) args.push(`strokeWidth: ${marker.strokeWidth}`)
  return `PyreonFlowMarker(${args.join(', ')})`
}

export function swiftFlowMarkerLiteral(expr: ExprIR): string | null {
  if (expr.kind === 'literal' && expr.value === null) return 'nil'
  if (expr.kind === 'literal' && typeof expr.value === 'string') return swiftFlowMarker({ type: expr.value.toLowerCase() })
  if (expr.kind === 'member') return swiftFlowMarker({ type: expr.property.toLowerCase() })
  if (expr.kind !== 'object') return null
  const field = (name: string) => expr.fields.find((f) => f.name === name)?.value
  const type = field('type')
  const typeName = type?.kind === 'literal' && typeof type.value === 'string' ? type.value.toLowerCase() : type?.kind === 'member' ? type.property.toLowerCase() : null
  if (typeName !== 'arrow' && typeName !== 'arrowclosed') return null
  const values = inSourceOrder('swift', fieldValues(expr))
  const args = [`type: ${swiftStr(typeName)}`, ...['color', 'width', 'height', 'strokeWidth'].flatMap((name) => swiftFlowArgument(values, field(name), name))]

  return values.call(`PyreonFlowMarker(${args.join(', ')})`)
}

export function swiftFlowHandlesLiteral(arg: ExprIR): string | null {
  if (arg.kind !== 'array') return null
  const parsed: StaticFlowHandle[] = []
  for (const item of arg.elements) {
    if (item.kind !== 'object') return null
    const field = (name: string) => item.fields.find((f) => f.name === name)?.value
    const type = field('type'), position = field('position'), id = field('id')
    if (type?.kind !== 'literal' || typeof type.value !== 'string') return null
    const positionName = position?.kind === 'literal' && typeof position.value === 'string' ? position.value.toLowerCase() : position?.kind === 'member' ? position.property.toLowerCase() : undefined
    if (!isFlowHandlePosition(positionName) || (id && (id.kind !== 'literal' || typeof id.value !== 'string'))) return null
    parsed.push({ type: type.value, position: positionName, ...(id?.kind === 'literal' ? { id: id.value as string } : {}) })
  }
  return swiftFlowParsedHandles(parsed)
}

export function swiftFlowDataValue(expr: ExprIR): string | null {
  if (expr.kind === 'literal') {
    if (expr.value === null) return '.null'
    if (typeof expr.value === 'string') return `.string(${swiftStr(expr.value)})`
    if (typeof expr.value === 'number') return `.number(${expr.value})`
    if (typeof expr.value === 'boolean') return `.bool(${expr.value})`
    return null
  }
  if (expr.kind === 'array') {
    const values = expr.elements.map(swiftFlowDataValue)
    return values.some((value) => value === null) ? null : `.array([${values.join(', ')}])`
  }
  if (expr.kind === 'object' && (expr.spreads?.length ?? 0) === 0) {
    const values = expr.fields.map((field) => {
      const value = swiftFlowDataValue(field.value)
      return value === null ? null : `${swiftStr(field.name)}: ${value}`
    })
    return values.some((value) => value === null) ? null : `.object(PyreonFlowData([${values.join(', ')}]))`
  }
  return null
}

export function swiftFlowData(expr: ExprIR): string | null {
  if (expr.kind !== 'object' || (expr.spreads?.length ?? 0) > 0) return null
  const values = expr.fields.map((field) => {
    const value = swiftFlowDataValue(field.value)
    return value === null ? null : `${swiftStr(field.name)}: ${value}`
  })
  return values.some((value) => value === null) ? null : `PyreonFlowData([${values.join(', ')}])`
}

/** Names every literal field the native node/edge type does not carry. */
export function warnDroppedFlowFields(site: string, kind: 'node' | 'edge', lit: ExprIR): void {
  if (lit.kind !== 'object') return
  const handled = kind === 'node' ? HANDLED_FLOW_NODE_FIELDS : HANDLED_FLOW_EDGE_FIELDS
  const dropped = lit.fields.map((f) => f.name).filter((n) => !handled.has(n))
  if (dropped.length > 0) host.warn(droppedFlowFieldsWarning(site, kind, dropped))
}

/** `undefined` / `null` in a Swift argument position. */
export function isNilArg(x: ExprIR): boolean {
  return (x.kind === 'literal' && x.value === null) || (x.kind === 'identifier' && x.name === 'undefined') || (x.kind as string) === 'null' || (x.kind as string) === 'undefined'
}

/**
 * `addNode({...})` — construct a `PyreonFlowNode(...)` from a call-site
 * object literal. Same field walk as the decl-time recognizer
 * (`tryDeclFromCreateFlow` in parse.ts), but over an already-parsed `ExprIR`
 * rather than a raw AST node, and returning `null` (never warning) for any
 * shape it doesn't recognize — the caller falls through to generic emission,
 * which is correct for the common non-literal case (an identifier already
 * holding a `PyreonFlowNode`).
 */
export function swiftFlowNodeLiteral(arg: ExprIR, flowName: string): string | null {
  if (arg.kind !== 'object') return null
  warnDroppedFlowFields(`createFlow binding \`${flowName}\` addNode(...)`, 'node', arg)
  const field = (n: string): ExprIR | undefined => arg.fields.find((f) => f.name === n)?.value
  const posExpr = field('position')
  const position = posExpr === undefined ? null : swiftFlowPositionLiteral(posExpr)
  if (!field('id') || position === null || !field('data')) return null
  const extentExpr = field('extent')
  const extent = extentExpr ? swiftFlowNodeExtentArgs(extentExpr) : null
  if (extentExpr && !extent) host.warn(`createFlow binding \`${flowName}\` addNode(...): node field \`extent\` must be \`'parent'\` or a static [[minX, minY], [maxX, maxY]] tuple on native targets.`)
  const values = inSourceOrder('swift', fieldValues(arg))
  const argument = (name: string, label = name, text?: (value: ExprIR) => string): string[] => swiftFlowArgument(values, field(name), name, label, text)
  const handles = (value: ExprIR): string => swiftFlowHandlesLiteral(value) ?? host.expr(value, 0)
  const parts = [
    ...['id', 'type'].flatMap((name) => argument(name)),
    ...argument('position', 'position', () => position),
    ...['data', 'width', 'height', 'draggable', 'selectable', 'connectable', 'focusable', 'ariaLabel', 'hidden', 'deletable'].flatMap((name) => argument(name)),
    ...argument('class', 'className'),
    ...['style', 'parentId'].flatMap((name) => argument(name)),
    ...(extent ? extent : []),
    ...['expandParent', 'group'].flatMap((name) => argument(name)),
    ...argument('sourceHandles', 'sourceHandles', handles),
    ...argument('targetHandles', 'targetHandles', handles),
    ...argument('zIndex', 'zIndex', (value) => `Double(${host.expr(value, 0)})`),
  ]

  return values.call(`PyreonFlowNode(${parts.join(', ')})`)
}

/** Whether the value of `e` may be `null` or `undefined`. */
function mayBeMissing(e: ExprIR): boolean {
  const type = host.inferType(e)

  return (type.kind === 'union' ? type.branches : [type]).some((t) => t.kind === 'null' || t.kind === 'undefined')
}

/** The lists a node or an edge holds. A list bound on its own says what is in it; Swift would take one of closures as `[Any]`. */
const LIST_FIELDS: Readonly<Record<string, string>> = {
  waypoints: '[PyreonXYPosition]',
  sourceHandles: '[PyreonFlowHandleConfig]',
  targetHandles: '[PyreonFlowHandleConfig]',
}

/** The type of a field's value, where Swift cannot tell it from the value alone. */
function swiftFieldType(name: string, value: ExprIR): string | undefined {
  const type = DOUBLE_FIELDS.has(name) ? 'Double' : LIST_FIELDS[name]

  return type !== undefined && mayBeMissing(value) ? `${type}?` : type
}

/** `label: value` for a field the literal has, its value marked for the call's evaluation order. */
function swiftFlowArgument(values: OrderedValues, value: ExprIR | undefined, key: string, label = key, text = (v: ExprIR): string => host.expr(v, 0)): string[] {
  if (value === undefined) return []

  return [`${label}: ${values.of(key, text(value), swiftFieldType(key.slice(key.lastIndexOf('.') + 1), value))}`]
}

export function swiftFlowNodeExtentArgs(expr: ExprIR): string[] | null {
  if (expr.kind === 'literal' && expr.value === 'parent') return ['extentParent: true']
  const args = swiftFlowExtentLiteral(expr)
  return args ? [`extent: PyreonFlowNodeExtent(${args})`] : null
}

export function swiftFlowParsedHandles(handles: StaticFlowHandle[]): string {
  return `[${handles.map((h) => `PyreonFlowHandleConfig(${h.id === undefined ? '' : `id: ${swiftStr(h.id)}, `}type: ${swiftStr(h.type)}, position: .${h.position}${'offset' in h && typeof h.offset === 'number' ? `, offset: ${h.offset}` : ''})`).join(', ')}]`
}

/** `addEdge({...})` — the `PyreonFlowEdge` twin of `swiftFlowNodeLiteral`. */
export function swiftFlowEdgeLiteral(arg: ExprIR, flowName: string): string | null {
  if (arg.kind !== 'object') return null
  warnDroppedFlowFields(`createFlow binding \`${flowName}\` addEdge(...)`, 'edge', arg)
  const field = (n: string): ExprIR | undefined => arg.fields.find((f) => f.name === n)?.value
  if (!field('source') || !field('target')) return null
  const pathOptionsExpr = field('pathOptions')
  const markerStartExpr = field('markerStart')
  const markerEndExpr = field('markerEnd')
  const dataExpr = field('data')
  for (const w of addEdgeDropWarnings(flowName, { pathOptions: pathOptionsExpr, markerStart: markerStartExpr, markerEnd: markerEndExpr }, (m) => swiftFlowMarkerLiteral(m) !== null)) host.warn(w)
  const portableData = dataExpr ? swiftFlowData(dataExpr) : null
  if (dataExpr && portableData === null) host.warn(`createFlow binding \`${flowName}\` addEdge(...): edge \`data\` must be a static JSON-compatible object to lower natively.`)
  const values = inSourceOrder('swift', edgeValues(arg))
  const argument = (name: string, label = name, text?: (value: ExprIR) => string): string[] => swiftFlowArgument(values, field(name), name, label, text)
  const ends = ['source', 'target', 'sourceHandle', 'targetHandle'].flatMap((name) => argument(name))
  const animated = argument('animated')
  const markerStart = markerStartExpr ? swiftFlowMarkerLiteral(markerStartExpr) : null
  const markerEnd = markerEndExpr ? swiftFlowMarkerLiteral(markerEndExpr) : null
  const parts = [
    ...(field('id') ? argument('id') : [`id: pyreonFlowEdgeId(${ends.join(', ')})`]),
    ...ends,
    ...['type', 'label'].flatMap((name) => argument(name)),
    ...animated,
    ...(animated.length > 0 ? ['animatedSpecified: true'] : []),
    ...['focusable', 'ariaLabel', 'hidden', 'deletable', 'reconnectable', 'interactionWidth'].flatMap((name) => argument(name)),
    ...argument('class', 'className'),
    ...argument('style'),
    ...(portableData ? [`data: ${portableData}`] : []),
    ...(pathOptionsExpr?.kind === 'object'
      ? inDeclaredOrder(pathOptionsExpr.fields, ['curvature', 'borderRadius', 'offset']).flatMap(({ name, value }) => swiftFlowArgument(values, value, `pathOptions.${name}`, name === 'offset' ? 'pathOffset' : name))
      : []),
    ...(markerStart !== null && markerStart !== 'nil' ? argument('markerStart', 'markerStart', () => markerStart) : []),
    ...(markerEnd !== null ? [...argument('markerEnd', 'markerEnd', () => markerEnd), 'markerEndSpecified: true'] : []),
    ...argument('waypoints', 'waypoints', (value) => swiftFlowPositionsLiteral(value) ?? host.expr(value, 0)),
    ...argument('zIndex', 'zIndex', (value) => `Double(${host.expr(value, 0)})`),
  ]

  return values.call(`PyreonFlowEdge(${parts.join(', ')})`)
}

export function swiftFlowNodeListLiteral(arg: ExprIR, flowName: string): string | null {
  if (arg.kind !== 'array') return null
  const nodes = arg.elements.map((item) => swiftFlowNodeLiteral(item, flowName))
  return nodes.some((node) => node === null) ? null : `[${nodes.join(', ')}]`
}

export function swiftFlowEdgeListLiteral(arg: ExprIR, flowName: string): string | null {
  if (arg.kind !== 'array') return null
  const edges = arg.elements.map((item) => swiftFlowEdgeLiteral(item, flowName))
  return edges.some((edge) => edge === null) ? null : `[${edges.join(', ')}]`
}

export function swiftFlowPositionsLiteral(arg: ExprIR): string | null {
  if (arg.kind !== 'array') return null
  const values: string[] = []
  for (const item of arg.elements) {
    const value = swiftFlowPositionLiteral(item)
    if (value === null) return null
    values.push(value)
  }
  return `[${values.join(', ')}]`
}

/**
 * The fields of argument `at` as labelled arguments in `declared` order, their values marked (`argumentValues` names
 * them); `null` for anything but a literal of those fields.
 */
export function swiftFlowOptionArgs(values: OrderedValues, arg: ExprIR, at: number, declared: readonly string[]): string[] | null {
  if (arg.kind !== 'object' || arg.fields.some((field) => !declared.includes(field.name))) return null

  return inDeclaredOrder(arg.fields, declared).flatMap(({ name, value }) => swiftFlowArgument(values, value, `${at}.${name}`, name))
}

export function swiftFlowConnectionLiteral(arg: ExprIR): string | null {
  if (arg.kind !== 'object') return null
  const field = (name: string): ExprIR | undefined => arg.fields.find((f) => f.name === name)?.value
  if (field('source') === undefined || field('target') === undefined) return null
  const values = inSourceOrder('swift', fieldValues(arg))
  const parts = ['source', 'target', 'sourceHandle', 'targetHandle'].flatMap((name) => swiftFlowArgument(values, field(name), name))

  return values.call(`PyreonFlowConnection(${parts.join(', ')})`)
}

export const FLOW_VIEWPORT_KEYS: readonly string[] = ['x', 'y', 'zoom', 'duration']

export const FLOW_SET_CENTER_KEYS: readonly string[] = ['zoom', 'duration']

export function resolveSwiftStaticFlowValue(arg: ExprIR): ExprIR {
  let value = host.inlineConsts(arg)
  const seen = new Set<string>()
  for (;;) {
    while (value.kind === 'paren') value = value.inner
    if (value.kind !== 'identifier' || seen.has(value.name)) return value
    const next = host.constExpr(value.name)
    if (next === undefined) return value
    seen.add(value.name)
    value = host.inlineConsts(next)
  }
}

export function swiftFlowDurationOption(arg: ExprIR | undefined): string | null | undefined {
  if (arg === undefined) return undefined
  if (arg.kind !== 'object' || arg.fields.some((field) => field.name !== 'duration')) return null
  const duration = arg.fields.find((field) => field.name === 'duration')?.value
  return duration === undefined ? undefined : host.expr(duration, 0)
}

export function swiftFlowLayoutOptions(arg: ExprIR | undefined, indent: number): string | null | undefined {
  if (arg === undefined) return undefined
  if (arg.kind !== 'object' || (arg.spreads?.length ?? 0) > 0) return null
  if (arg.fields.some((field) => !FLOW_LAYOUT_OPTION_KEYS.includes(field.name))) return null
  const values = inSourceOrder('swift', fieldValues(arg))
  const fields = inDeclaredOrder(arg.fields, FLOW_LAYOUT_OPTION_KEYS).flatMap(({ name, value }) => swiftFlowArgument(values, value, name, name, (v) => host.expr(v, indent)))

  return values.call(`PyreonFlowLayoutOptions(${fields.join(', ')})`)
}

export const FLOW_PATH_HELPERS = new Set(['getBezierPath', 'getSmoothStepPath', 'getStepPath', 'getStraightPath', 'getWaypointPath'])

export function swiftFlowPositionExpr(value: ExprIR): string | null {
  if (value.kind === 'member' && value.object.kind === 'identifier' && value.object.name === 'Position') return `.${value.property.toLowerCase()}`
  if (value.kind === 'literal' && typeof value.value === 'string' && ['top', 'right', 'bottom', 'left'].includes(value.value)) return `.${value.value}`
  if (value.kind === 'call') return host.expr(value, 0)
  return null
}

export function swiftFlowGeometryLiteral(arg: ExprIR, fields: readonly string[], typeName: string, indent: number): string | null {
  if (arg.kind !== 'object' || (arg.spreads?.length ?? 0) > 0 || arg.fields.length !== fields.length) return null
  if (fields.some((name) => !arg.fields.some((field) => field.name === name))) return null
  const values = inSourceOrder('swift', fieldValues(arg))
  const parts = inDeclaredOrder(arg.fields, fields).flatMap(({ name, value }) => swiftFlowArgument(values, value, name, name, (v) => host.expr(v, indent)))

  return values.call(`${typeName}(${parts.join(', ')})`)
}

/** `typeName(names…)` from the fields, a missing one read from `rest` (the value the literal spreads); else `null`. */
export function swiftFlowRecord(typeName: string, names: readonly string[], fields: ObjectField[], indent: number, rest?: string): string | null {
  const values = inSourceOrder('swift', fieldValues({ kind: 'object', fields }))
  const parts = names.map((name) => {
    const field = fields.find((f) => f.name === name)
    if (field !== undefined) return `${name}: ${values.of(name, host.expr(field.value, indent), 'Double')}`

    return rest === undefined ? null : `${name}: ${rest}.${name}`
  })

  return parts.includes(null) ? null : values.call(`${typeName}(${parts.join(', ')})`)
}

export function swiftFlowPathHelper(name: string, arg: ExprIR | undefined, indent: number): string | null {
  if (arg?.kind !== 'object' || (arg.spreads?.length ?? 0) > 0) return null
  const fields = new Map(arg.fields.map((field) => [field.name, field.value]))
  const commonFields = ['sourceX', 'sourceY', 'targetX', 'targetY']
  const optionalFields = name === 'getStraightPath' ? []
    : name === 'getWaypointPath' ? ['waypoints']
    : name === 'getBezierPath' ? ['sourcePosition', 'targetPosition', 'curvature']
    : name === 'getSmoothStepPath' ? ['sourcePosition', 'targetPosition', 'borderRadius', 'offset']
    : ['sourcePosition', 'targetPosition', 'offset']
  const allowed = new Set([...commonFields, ...optionalFields])
  if (arg.fields.some((field) => !allowed.has(field.name))) return null
  const values = inSourceOrder('swift', fieldValues(arg))
  const required = (key: string): string | null => (fields.has(key) ? values.of(key, host.expr(fields.get(key)!, indent), 'Double') : null)
  const sx = required('sourceX'), sy = required('sourceY'), tx = required('targetX'), ty = required('targetY')
  if (sx === null || sy === null || tx === null || ty === null) return null
  const position = (key: string, fallback: string): string | null => {
    const value = fields.get(key)
    if (value === undefined) return fallback
    const text = swiftFlowPositionExpr(value)

    return text === null ? null : values.of(key, text)
  }
  if (name === 'getStraightPath') return values.call(`pyreonStraightPath(sourceX: ${sx}, sourceY: ${sy}, targetX: ${tx}, targetY: ${ty})`)
  if (name === 'getWaypointPath') {
    const waypoints = fields.get('waypoints')
    if (waypoints?.kind !== 'array') return null
    const points = waypoints.elements.map((point) => swiftFlowPositionLiteral(point, indent))
    if (points.some((point) => point === null)) return null
    return values.call(`pyreonWaypointPath(sourceX: ${sx}, sourceY: ${sy}, targetX: ${tx}, targetY: ${ty}, waypoints: ${values.of('waypoints', `[${points.join(', ')}]`, LIST_FIELDS.waypoints)})`)
  }
  const sourcePosition = position('sourcePosition', '.bottom'), targetPosition = position('targetPosition', '.top')
  if (sourcePosition === null || targetPosition === null) return null
  const common = `sourceX: ${sx}, sourceY: ${sy}, sourcePosition: ${sourcePosition}, targetX: ${tx}, targetY: ${ty}, targetPosition: ${targetPosition}`
  // The keys the helper accepts besides these are refused above (`allowed`).
  const extra = ['curvature', 'borderRadius', 'offset'].flatMap((key) => swiftFlowArgument(values, fields.get(key), key, key, (v) => host.expr(v, indent)))
  const helper = name === 'getBezierPath' ? 'pyreonBezierPath' : name === 'getStepPath' ? 'pyreonStepPath' : 'pyreonSmoothStepPath'

  return values.call(`${helper}(${[common, ...extra].join(', ')})`)
}

export function swiftFlowExtentLiteral(arg: ExprIR): string | null {
  if (arg.kind !== 'array' || arg.elements.length !== 2) return null
  const [minPoint, maxPoint] = arg.elements
  if (minPoint?.kind !== 'array' || maxPoint?.kind !== 'array' || minPoint.elements.length !== 2 || maxPoint.elements.length !== 2) return null
  return `minX: ${host.expr(minPoint.elements[0]!, 0)}, minY: ${host.expr(minPoint.elements[1]!, 0)}, maxX: ${host.expr(maxPoint.elements[0]!, 0)}, maxY: ${host.expr(maxPoint.elements[1]!, 0)}`
}

/** `updateNodePosition(id, {x, y})` — the `PyreonXYPosition` twin. */
export function swiftFlowPositionLiteral(arg: ExprIR, indent = 0): string | null {
  if (arg.kind !== 'object') return null
  const x = arg.fields.find((f) => f.name === 'x')?.value
  const y = arg.fields.find((f) => f.name === 'y')?.value
  if (!x || !y) return null
  const values = inSourceOrder('swift', fieldValues(arg))

  return values.call(`PyreonXYPosition(x: ${values.of('x', swiftFlowCoord(x, indent))}, y: ${values.of('y', swiftFlowCoord(y, indent))})`)
}

/**
 * A flow coordinate as a Swift Double. A literal already converts; an integer
 * EXPRESSION (`col * 200` in a loop) does not, and `Double(_:)` is identity on
 * a Double, so a non-literal is wrapped without needing its inferred type.
 */
export function swiftFlowCoord(x: ExprIR, indent = 0): string {
  const text = host.expr(x, indent)
  return isNumericLiteralOrNegation(x) ? text : `Double(${text})`
}
