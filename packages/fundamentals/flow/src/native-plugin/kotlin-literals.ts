/**
 * Literal helpers for the Kotlin flow lowering: node / edge / marker / handle / position
 * literals and the path-helper calls, moved verbatim from the compiler's Kotlin emitter.
 */
import { type ExprIR, inSourceOrder, isNumericLiteralOrNegation, kotlinStr, type OrderedValues } from '@pyreon/native-compiler/plugin-api'
import { DOUBLE_FIELDS, edgeValues, fieldValues, type ObjectField } from './call-values'
import { isFlowHandlePosition, type StaticFlowHandle } from './collect'
import { host } from './kotlin-facade'
import { HANDLED_FLOW_EDGE_FIELDS, HANDLED_FLOW_NODE_FIELDS, addEdgeDropWarnings, droppedFlowFieldsWarning } from './lowering'

export function kotlinFlowMarker(marker: { type: string; color?: string; width?: number; height?: number; strokeWidth?: number }): string {
  const args = [kotlinStr(marker.type)]
  if (marker.color !== undefined) args.push(`color = ${kotlinStr(marker.color)}`)
  if (marker.width !== undefined) args.push(`width = ${ktChartDouble(String(marker.width))}`)
  if (marker.height !== undefined) args.push(`height = ${ktChartDouble(String(marker.height))}`)
  if (marker.strokeWidth !== undefined) args.push(`strokeWidth = ${ktChartDouble(String(marker.strokeWidth))}`)
  return `PyreonFlowMarker(${args.join(', ')})`
}

export function kotlinFlowMarkerLiteral(expr: ExprIR): string | null {
  if (expr.kind === 'literal' && expr.value === null) return 'null'
  if (expr.kind === 'literal' && typeof expr.value === 'string') return kotlinFlowMarker({ type: expr.value.toLowerCase() })
  if (expr.kind === 'member') return kotlinFlowMarker({ type: expr.property.toLowerCase() })
  if (expr.kind !== 'object') return null
  const field = (name: string) => expr.fields.find((f) => f.name === name)?.value
  const type = field('type')
  const typeName = type?.kind === 'literal' && typeof type.value === 'string' ? type.value.toLowerCase() : type?.kind === 'member' ? type.property.toLowerCase() : null
  if (typeName !== 'arrow' && typeName !== 'arrowclosed') return null
  const values = inSourceOrder('kotlin', fieldValues(expr))
  const args = [kotlinStr(typeName), ...['color', 'width', 'height', 'strokeWidth'].flatMap((name) => kotlinFlowArgument(values, field(name), name))]

  return values.call(`PyreonFlowMarker(${args.join(', ')})`)
}

export function kotlinFlowHandlesLiteral(arg: ExprIR): string | null {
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
  return kotlinFlowParsedHandles(parsed)
}

export function kotlinFlowDataValue(expr: ExprIR): string | null {
  if (expr.kind === 'literal') {
    if (expr.value === null) return 'PyreonFlowDataValue.NullValue'
    if (typeof expr.value === 'string') return `PyreonFlowDataValue.StringValue(${kotlinStr(expr.value)})`
    if (typeof expr.value === 'number') return `PyreonFlowDataValue.NumberValue(${ktChartDouble(String(expr.value))})`
    if (typeof expr.value === 'boolean') return `PyreonFlowDataValue.BoolValue(${expr.value})`
    return null
  }
  if (expr.kind === 'array') {
    const values = expr.elements.map(kotlinFlowDataValue)
    return values.some((value) => value === null) ? null : `PyreonFlowDataValue.ArrayValue(listOf(${values.join(', ')}))`
  }
  if (expr.kind === 'object' && (expr.spreads?.length ?? 0) === 0) {
    const data = kotlinFlowData(expr)
    return data === null ? null : `PyreonFlowDataValue.ObjectValue(${data})`
  }
  return null
}

export function kotlinFlowData(expr: ExprIR): string | null {
  if (expr.kind !== 'object' || (expr.spreads?.length ?? 0) > 0) return null
  const values = expr.fields.map((field) => {
    const value = kotlinFlowDataValue(field.value)
    return value === null ? null : `${kotlinStr(field.name)} to ${value}`
  })
  return values.some((value) => value === null) ? null : `PyreonFlowData(mapOf(${values.join(', ')}))`
}

/** Names every literal field the native node/edge type does not carry. */
export function warnDroppedFlowFieldsKt(site: string, kind: 'node' | 'edge', lit: ExprIR): void {
  if (lit.kind !== 'object') return
  const handled = kind === 'node' ? HANDLED_FLOW_NODE_FIELDS : HANDLED_FLOW_EDGE_FIELDS
  const dropped = lit.fields.map((f) => f.name).filter((n) => !handled.has(n))
  if (dropped.length > 0) host.warn(droppedFlowFieldsWarning(site, kind, dropped))
}

/**
 * `addNode({...})` — construct a `PyreonFlowNode(...)` from a call-site
 * object literal. Kotlin twin of `swiftFlowNodeLiteral` (emit-swift.ts) —
 * same reasoning: the generic object-literal path would synthesize its own
 * unrelated `__ObjN` data class (same field names, different NOMINAL type),
 * which Kotlin's type system rejects just as Swift's does. Returns `null`
 * (never warns) for any shape it doesn't recognize; the caller falls
 * through to generic emission — correct for a non-literal argument (an
 * identifier already holding a `PyreonFlowNode`).
 */
export function kotlinFlowNodeLiteral(arg: ExprIR, flowName: string): string | null {
  if (arg.kind !== 'object') return null
  warnDroppedFlowFieldsKt(`createFlow binding \`${flowName}\` addNode(...)`, 'node', arg)
  const field = (n: string): ExprIR | undefined => arg.fields.find((f) => f.name === n)?.value
  const posExpr = field('position')
  const position = posExpr === undefined ? null : kotlinFlowPositionLiteral(posExpr)
  if (!field('id') || position === null || !field('data')) return null
  const extentExpr = field('extent')
  const extent = extentExpr ? kotlinFlowNodeExtentArgs(extentExpr) : null
  if (extentExpr && !extent) host.warn(`createFlow binding \`${flowName}\` addNode(...): node field \`extent\` must be \`'parent'\` or a static [[minX, minY], [maxX, maxY]] tuple on native targets.`)
  const values = inSourceOrder('kotlin', fieldValues(arg))
  const argument = (name: string, label = name, text?: (value: ExprIR) => string): string[] => kotlinFlowArgument(values, field(name), name, label, text)
  const handles = (value: ExprIR): string => kotlinFlowHandlesLiteral(value) ?? host.expr(value, 0)
  const parts = [
    ...['id', 'type'].flatMap((name) => argument(name)),
    ...argument('position', 'position', () => position),
    ...['data', 'width', 'height'].flatMap((name) => argument(name)),
    ...argument('zIndex', 'zIndex', (value) => ktChartDouble(host.expr(value, 0))),
    ...(extent ? extent : []),
    ...['draggable', 'selectable', 'connectable', 'focusable', 'ariaLabel', 'hidden', 'deletable', 'style', 'parentId', 'expandParent', 'group'].flatMap((name) => argument(name)),
    ...argument('class', 'className'),
    ...argument('sourceHandles', 'sourceHandles', handles),
    ...argument('targetHandles', 'targetHandles', handles),
  ]

  return values.call(`PyreonFlowNode(${parts.join(', ')})`)
}

/** `label = value` for a field the literal has, its value marked for the call's evaluation order. */
function kotlinFlowArgument(values: OrderedValues, value: ExprIR | undefined, key: string, label = key, text?: (value: ExprIR) => string): string[] {
  if (value === undefined) return []
  const emitted = text === undefined ? host.expr(value, 0) : text(value)
  const isDouble = text === undefined && DOUBLE_FIELDS.has(key.slice(key.lastIndexOf('.') + 1))

  return [`${label} = ${values.of(key, isDouble ? ktChartDouble(emitted) : emitted)}`]
}

export function kotlinFlowNodeExtentArgs(expr: ExprIR): string[] | null {
  if (expr.kind === 'literal' && expr.value === 'parent') return ['extentParent = true']
  const args = kotlinFlowExtentLiteral(expr)
  return args ? [`extent = PyreonFlowNodeExtent(${args})`] : null
}

export function kotlinFlowParsedHandles(handles: StaticFlowHandle[]): string {
  const positionName = (position: string) => position[0]!.toUpperCase() + position.slice(1)
  return `listOf(${handles.map((h) => `PyreonFlowHandleConfig(${h.id === undefined ? '' : `id = ${kotlinStr(h.id)}, `}type = ${kotlinStr(h.type)}, position = PyreonFlowPosition.${positionName(h.position)}${'offset' in h && typeof h.offset === 'number' ? `, offset = ${ktChartDouble(String(h.offset))}` : ''})`).join(', ')})`
}

/** `addEdge({...})` — the `PyreonFlowEdge` twin of `kotlinFlowNodeLiteral`. */
export function kotlinFlowEdgeLiteral(arg: ExprIR, flowName: string): string | null {
  if (arg.kind !== 'object') return null
  warnDroppedFlowFieldsKt(`createFlow binding \`${flowName}\` addEdge(...)`, 'edge', arg)
  const field = (n: string): ExprIR | undefined => arg.fields.find((f) => f.name === n)?.value
  if (!field('source') || !field('target')) return null
  const pathOptionsExpr = field('pathOptions')
  const markerStartExpr = field('markerStart')
  const markerEndExpr = field('markerEnd')
  const dataExpr = field('data')
  for (const w of addEdgeDropWarnings(flowName, { pathOptions: pathOptionsExpr, markerStart: markerStartExpr, markerEnd: markerEndExpr }, (m) => kotlinFlowMarkerLiteral(m) !== null)) host.warn(w)
  const portableData = dataExpr ? kotlinFlowData(dataExpr) : null
  if (dataExpr && portableData === null) host.warn(`createFlow binding \`${flowName}\` addEdge(...): edge \`data\` must be a static JSON-compatible object to lower natively.`)
  const values = inSourceOrder('kotlin', edgeValues(arg))
  const argument = (name: string, label = name, text?: (value: ExprIR) => string): string[] => kotlinFlowArgument(values, field(name), name, label, text)
  const ends = ['source', 'target'].flatMap((name) => argument(name))
  const handles = ['sourceHandle', 'targetHandle'].flatMap((name) => argument(name))
  const markerStart = markerStartExpr ? kotlinFlowMarkerLiteral(markerStartExpr) : null
  const markerEnd = markerEndExpr ? kotlinFlowMarkerLiteral(markerEndExpr) : null
  const parts = [
    ...(field('id') ? argument('id') : [`id = pyreonFlowEdgeId(${[...ends, ...handles].join(', ')})`]),
    ...ends,
    ...['type', 'label', 'animated'].flatMap((name) => argument(name)),
    ...argument('zIndex', 'zIndex', (value) => ktChartDouble(host.expr(value, 0))),
    ...(portableData ? [`data = ${portableData}`] : []),
    ...(pathOptionsExpr?.kind === 'object'
      ? pathOptionsExpr.fields
          .filter(({ name }) => ['curvature', 'borderRadius', 'offset'].includes(name))
          .flatMap(({ name, value }) => kotlinFlowArgument(values, value, `pathOptions.${name}`, name === 'offset' ? 'pathOffset' : name))
      : []),
    ...(markerStart !== null && markerStart !== 'null' ? argument('markerStart', 'markerStart', () => markerStart) : []),
    ...(markerEnd !== null ? [...argument('markerEnd', 'markerEnd', () => markerEnd), 'markerEndSpecified = true'] : []),
    ...handles,
    ...['focusable', 'ariaLabel', 'hidden', 'deletable', 'reconnectable', 'style'].flatMap((name) => argument(name)),
    ...argument('class', 'className'),
    ...argument('interactionWidth'),
    ...argument('waypoints', 'waypoints', (value) => kotlinFlowPositionsLiteral(value) ?? host.expr(value, 0)),
  ]

  return values.call(`PyreonFlowEdge(${parts.join(', ')})`)
}

export function kotlinFlowNodeListLiteral(arg: ExprIR, flowName: string): string | null {
  if (arg.kind !== 'array') return null
  const nodes = arg.elements.map((item) => kotlinFlowNodeLiteral(item, flowName))
  return nodes.some((node) => node === null) ? null : `listOf(${nodes.join(', ')})`
}

export function kotlinFlowEdgeListLiteral(arg: ExprIR, flowName: string): string | null {
  if (arg.kind !== 'array') return null
  const edges = arg.elements.map((item) => kotlinFlowEdgeLiteral(item, flowName))
  return edges.some((edge) => edge === null) ? null : `listOf(${edges.join(', ')})`
}

export function kotlinFlowPositionsLiteral(arg: ExprIR): string | null {
  if (arg.kind !== 'array') return null
  const values: string[] = []
  for (const item of arg.elements) {
    const value = kotlinFlowPositionLiteral(item)
    if (value === null) return null
    values.push(value)
  }
  return `listOf(${values.join(', ')})`
}

export function kotlinFlowReconnectLiteral(arg: ExprIR): string | null {
  if (arg.kind !== 'object') return null
  const allowed = new Set(['source', 'target', 'sourceHandle', 'targetHandle'])
  if (arg.fields.some((field) => !allowed.has(field.name))) return null
  return arg.fields.map((field) => `, ${field.name} = ${host.expr(field.value, 0)}`).join('')
}

export function kotlinFlowConnectionLiteral(arg: ExprIR): string | null {
  if (arg.kind !== 'object') return null
  const field = (name: string): ExprIR | undefined => arg.fields.find((f) => f.name === name)?.value
  const source = field('source'), target = field('target')
  if (source === undefined || target === undefined) return null
  const values = inSourceOrder('kotlin', fieldValues(arg))
  const parts = ['source', 'target', 'sourceHandle', 'targetHandle'].flatMap((name) => kotlinFlowArgument(values, field(name), name))

  return values.call(`PyreonFlowConnection(${parts.join(', ')})`)
}

export const FLOW_VIEWPORT_KEYS: readonly string[] = ['x', 'y', 'zoom', 'duration']

export const FLOW_SET_CENTER_KEYS: readonly string[] = ['zoom', 'duration']

/**
 * `setViewport` takes `{ x, y, zoom, duration }`; `setCenter(x, y, opts)` takes
 * only `{ zoom, duration }` (its position is the first two arguments, and the
 * native init has no `x`/`y` labels there), so the accepted keys are the
 * caller's.
 */
export function kotlinFlowViewportLiteral(arg: ExprIR, keys: readonly string[] = FLOW_VIEWPORT_KEYS): string | null {
  if (arg.kind !== 'object') return null
  const allowed = new Set(keys)
  if (arg.fields.some((field) => !allowed.has(field.name))) return null
  return arg.fields.map((field) => `${field.name} = ${ktChartDouble(host.expr(field.value, 0))}`).join(', ')
}

export function resolveKotlinStaticFlowValue(arg: ExprIR): ExprIR {
  let value = arg
  const seen = new Set<string>()
  for (;;) {
    while (value.kind === 'paren') value = value.inner
    if (value.kind !== 'identifier' || seen.has(value.name)) return value
    const next = host.component().valueConsts.get(value.name) ?? host.constExpr(value.name)
    if (next === undefined) return value
    seen.add(value.name)
    value = next
  }
}

export function kotlinFlowDurationOption(arg: ExprIR | undefined): string | null | undefined {
  if (arg === undefined) return undefined
  if (arg.kind !== 'object' || arg.fields.some((field) => field.name !== 'duration')) return null
  const duration = arg.fields.find((field) => field.name === 'duration')?.value
  return duration === undefined ? undefined : ktChartDouble(host.expr(duration, 0))
}

export function kotlinFlowLayoutOptions(arg: ExprIR | undefined, indent: number): string | null | undefined {
  if (arg === undefined) return undefined
  if (arg.kind !== 'object' || (arg.spreads?.length ?? 0) > 0) return null
  const supported = new Set(['direction', 'nodeSpacing', 'layerSpacing', 'animate', 'animationDuration'])
  if (arg.fields.some((field) => !supported.has(field.name))) return null
  const fields = arg.fields.map(({ name, value }) => {
    const emitted = host.expr(value, indent)
    return `${name} = ${name === 'direction' || name === 'animate' ? emitted : ktChartDouble(emitted)}`
  })
  return `PyreonFlowLayoutOptions(${fields.join(', ')})`
}

export const FLOW_PATH_HELPERS_KOTLIN = new Set(['getBezierPath', 'getSmoothStepPath', 'getStepPath', 'getStraightPath', 'getWaypointPath'])

export function kotlinFlowPositionExpr(value: ExprIR): string | null {
  if (value.kind === 'member' && value.object.kind === 'identifier' && value.object.name === 'Position') return `PyreonFlowPosition.${value.property}`
  if (value.kind === 'literal' && typeof value.value === 'string' && ['top', 'right', 'bottom', 'left'].includes(value.value)) return `PyreonFlowPosition.${value.value[0]!.toUpperCase()}${value.value.slice(1)}`
  if (value.kind === 'call') return host.expr(value, 0)
  return null
}

export function kotlinFlowGeometryLiteral(arg: ExprIR, fields: readonly string[], typeName: string, indent: number): string | null {
  if (arg.kind !== 'object' || (arg.spreads?.length ?? 0) > 0 || arg.fields.length !== fields.length) return null
  const given = new Map(arg.fields.map((field) => [field.name, field.value]))
  if (fields.some((field) => !given.has(field))) return null
  const values = inSourceOrder('kotlin', fieldValues(arg))

  return values.call(`${typeName}(${fields.map((field) => values.of(field, ktChartDouble(host.expr(given.get(field)!, indent)))).join(', ')})`)
}

/** `typeName(names…)` from the fields, a missing one read from `rest` (the value the literal spreads); else `null`. */
export function kotlinFlowRecord(typeName: string, names: readonly string[], fields: ObjectField[], indent: number, rest?: string): string | null {
  const values = inSourceOrder('kotlin', fieldValues({ kind: 'object', fields }))
  const parts = names.map((name) => {
    const field = fields.find((f) => f.name === name)
    if (field !== undefined) return `${name} = ${values.of(name, ktChartDouble(host.expr(field.value, indent)))}`

    return rest === undefined ? null : `${name} = ${rest}.${name}`
  })

  return parts.includes(null) ? null : values.call(`${typeName}(${parts.join(', ')})`)
}

export function kotlinFlowPathHelper(name: string, arg: ExprIR | undefined, indent: number): string | null {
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
  const values = inSourceOrder('kotlin', fieldValues(arg))
  const required = (key: string): string | null => (fields.has(key) ? values.of(key, ktChartDouble(host.expr(fields.get(key)!, indent))) : null)
  const sx = required('sourceX'), sy = required('sourceY'), tx = required('targetX'), ty = required('targetY')
  if (sx === null || sy === null || tx === null || ty === null) return null
  const position = (key: string, fallback: string): string | null => {
    const value = fields.get(key)
    if (value === undefined) return fallback
    const text = kotlinFlowPositionExpr(value)

    return text === null ? null : values.of(key, text)
  }
  if (name === 'getStraightPath') return values.call(`pyreonStraightPath(${sx}, ${sy}, ${tx}, ${ty})`)
  if (name === 'getWaypointPath') {
    const waypoints = fields.get('waypoints')
    if (waypoints?.kind !== 'array') return null
    const points = waypoints.elements.map((point) => {
      if (point.kind !== 'object') return null
      const x = point.fields.find((field) => field.name === 'x')?.value
      const y = point.fields.find((field) => field.name === 'y')?.value
      if (!x || !y) return null
      const coordinates = inSourceOrder('kotlin', fieldValues(point))

      return coordinates.call(`PyreonFlowPathPoint(${coordinates.of('x', ktChartDouble(host.expr(x, indent)))}, ${coordinates.of('y', ktChartDouble(host.expr(y, indent)))})`)
    })
    if (points.some((point) => point === null)) return null
    return values.call(`pyreonWaypointPath(${sx}, ${sy}, ${tx}, ${ty}, ${values.of('waypoints', `listOf(${points.join(', ')})`)})`)
  }
  const sourcePosition = position('sourcePosition', 'PyreonFlowPosition.Bottom'), targetPosition = position('targetPosition', 'PyreonFlowPosition.Top')
  if (sourcePosition === null || targetPosition === null) return null
  const common = `${sx}, ${sy}, ${sourcePosition}, ${tx}, ${ty}, ${targetPosition}`
  // The keys the helper accepts besides these are refused above (`allowed`).
  const extra = ['curvature', 'borderRadius', 'offset'].flatMap((key) => kotlinFlowArgument(values, fields.get(key), key))
  const helper = name === 'getBezierPath' ? 'pyreonBezierPath' : name === 'getStepPath' ? 'pyreonStepPath' : 'pyreonSmoothStepPath'

  return values.call(`${helper}(${[common, ...extra].join(', ')})`)
}

export function kotlinFlowExtentLiteral(arg: ExprIR): string | null {
  if (arg.kind !== 'array' || arg.elements.length !== 2) return null
  const [minPoint, maxPoint] = arg.elements
  if (minPoint?.kind !== 'array' || maxPoint?.kind !== 'array' || minPoint.elements.length !== 2 || maxPoint.elements.length !== 2) return null
  return `minX = ${ktChartDouble(host.expr(minPoint.elements[0]!, 0))}, minY = ${ktChartDouble(host.expr(minPoint.elements[1]!, 0))}, maxX = ${ktChartDouble(host.expr(maxPoint.elements[0]!, 0))}, maxY = ${ktChartDouble(host.expr(maxPoint.elements[1]!, 0))}`
}

/** `updateNodePosition(id, {x, y})` — the `PyreonXYPosition` twin. */
export function kotlinFlowPositionLiteral(arg: ExprIR): string | null {
  if (arg.kind !== 'object') return null
  const x = arg.fields.find((f) => f.name === 'x')?.value
  const y = arg.fields.find((f) => f.name === 'y')?.value
  if (!x || !y) return null
  const values = inSourceOrder('kotlin', fieldValues(arg))

  return values.call(`PyreonXYPosition(${values.of('x', kotlinFlowCoord(x))}, ${values.of('y', kotlinFlowCoord(y))})`)
}

/** Kotlin refuses Int literals for Double params — `height={200}` must emit `200.0`. */
/**
 * A flow coordinate as a Kotlin Double. `PyreonXYPosition` takes Doubles, and
 * an integer EXPRESSION (`col * 200` in a loop) does not widen implicitly, so
 * `ktChartDouble`'s literal-only rewrite left it an Int argument mismatch. A
 * non-literal is wrapped: `.toDouble()` is identity on a Double, so the wrap
 * needs no type inference to be safe.
 */
export function kotlinFlowCoord(x: ExprIR): string {
  const text = host.expr(x, 0)
  if (isNumericLiteralOrNegation(x)) return ktChartDouble(text.replace(/^\((-\d+L?)\)$/, '$1'))
  return `(${text}).toDouble()`
}

export function ktChartDouble(text: string): string {
  // An integer literal emits with the Long suffix (see KOTLIN_INT); a
  // Double position takes the digits with `.0` instead.
  const m = /^(-?\d+)L?$/.exec(text)
  return m ? `${m[1]}.0` : text
}
