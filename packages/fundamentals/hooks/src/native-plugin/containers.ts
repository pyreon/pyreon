// The stateful native containers `@pyreon/hooks` lowers beyond the plain-service table: each is a hook that holds one runtime
// object for the component's lifetime, but also needs code — an argument read, labelled Swift calls, an object literal lowered
// to a nominal record, a typed generic, or a typed optional on a member or a method's return.
//
//   useWebSocket('wss://…')  → PyreonWebSocket     (the url is baked into `connect()`; a mount-time connect is synthesized)
//   useGeolocation()         → PyreonGeolocation   (its fields are optional; the watch ends with the screen)
//   useClipboard()           → PyreonClipboard     (Compose needs a Context and a scope)
//   useDatabase()            → PyreonDatabase      (`insert('c', { id, fields })` → PyreonRecord; labelled Swift `get`/`delete`/`find`)
//   useSecureStorage()       → PyreonSecureStorage (labelled Swift calls; `read` is optional; `{ accessibility }` → the class)
//   useMap()                 → PyreonMapState      (labelled Swift `moveTo` / `removeMarker`; `selectedMarkerId` is optional)
//   useAuth<User>()          → PyreonAuth<User>    (a typed generic; `error` is optional)
//
// Swift containers are `@Observable` (properties read bare); Compose containers hold `MutableState` (a field read appends
// `.value`). The web reads these fields by calling (`ws.lastMessage()`); `web-accessors.ts` turns that into the property read.

import {
  bindingOf,
  madeIdentifier,
  kotlinStr,
  swiftStr,
  type CallRecognizer,
  type CompilerPlugin,
  type DeclEmitter,
  type DeclIR,
  type EmitContext,
  type EmitPreparation,
  type ExprIR,
  type ExtDecl,
  type KotlinEmitContext,
  type ReceiverLowering,
  type ReceiverSite,
  type SwiftEmitContext,
  type TypeIR,
} from '@pyreon/native-compiler/plugin-api'
import {
  asDouble,
  bothTypes,
  call,
  constructorOptions,
  mapCopy,
  mapValue,
  optionArguments,
  optionDecls,
  optionsSpec,
  plainType,
  readOptions,
  recognizeOptions,
} from './hook-options'
import { passedValue, writtenProperties, writtenValue } from './written-object'

export const WEBSOCKET_TYPE = 'websocket'
export const DATABASE_TYPE = 'database'
export const SECURE_STORAGE_TYPE = 'secureStorage'
export const MAP_TYPE = 'map'
export const AUTH_TYPE = 'auth'
export const GEOLOCATION_TYPE = 'geolocation'
export const CLIPBOARD_TYPE = 'clipboard'

const PLUGIN_NAME = '@pyreon/hooks'

/** A native `Error` — what a container's `error` field holds on both runtimes (and on the web). */
const ERROR_OBJECT: TypeIR = { kind: 'typeRef', name: 'Error', args: [] }
const nullable = (t: TypeIR): TypeIR => ({ kind: 'union', branches: [t, { kind: 'null' }] })
/** What `error()` returns on the web: `undefined` when there is none. */
const OPTIONAL_ERROR: TypeIR = { kind: 'union', branches: [ERROR_OBJECT, { kind: 'undefined' }] }

/** The runtimes' `PyreonRecord`: an id and a string-to-string field bag. */
const DB_RECORD: TypeIR = {
  kind: 'object',
  fields: [
    { name: 'id', type: { kind: 'string' } },
    { name: 'fields', type: { kind: 'map', key: { kind: 'string' }, value: { kind: 'string' } } },
  ],
}

const WEBSOCKET_FIELDS: ReadonlySet<string> = new Set(['lastMessage', 'messages', 'isConnected', 'error'])
const MAP_FIELDS: ReadonlySet<string> = new Set(['camera', 'markers', 'selectedMarkerId'])
const MARKER: TypeIR = { kind: 'typeRef', name: 'PyreonMapMarker', args: [] }

const DOUBLE: TypeIR = { kind: 'number', float: true }
/** The fields of the runtimes' camera and marker, for a value that is read somewhere else than on the map. */
const MAP_VALUES: Readonly<Record<string, Readonly<Record<string, TypeIR>>>> = {
  PyreonMapCamera: { latitude: DOUBLE, longitude: DOUBLE, zoom: DOUBLE },
  PyreonMapMarker: { id: { kind: 'string' }, latitude: DOUBLE, longitude: DOUBLE, title: { kind: 'union', branches: [{ kind: 'string' }, { kind: 'undefined' }] } },
}

const MAP_TYPES: ReadonlyMap<string, TypeIR> = new Map([
  ['camera', { kind: 'typeRef', name: 'PyreonMapCamera', args: [] }],
  ['markers', { kind: 'array', element: MARKER }],
  ['selectedMarker', nullable(MARKER)],
  ['selectedMarkerId', nullable({ kind: 'string' })],
])

const AUTH_FIELDS: ReadonlySet<string> = new Set(['status', 'user', 'error'])
const GEOLOCATION_FIELDS: ReadonlySet<string> = new Set(['latitude', 'longitude', 'accuracy', 'isAuthorized', 'error'])

const urlOf = (d: ExtDecl): string => (d.payload as { url: string }).url

// ---------------------------------------------------------------------------------------------------------------------
// recognizers
// ---------------------------------------------------------------------------------------------------------------------

/** When a socket connects on mount: always, never, or when the expression is not `false`. */
type AutoConnect = boolean | ExprIR

/**
 * `useWebSocket('wss://…', options?)`: the url must be a string literal so it can be baked into the emitted connect call.
 * `autoConnect` decides about the connect on mount, as on the web: `false` leaves it out, another expression is tested there.
 */
export const recognizeWebSocket: CallRecognizer = (_call, ctx) => {
  const url = ctx.stringLiteralArg(0)
  if (url === undefined) {
    ctx.warn(`useWebSocket url argument must be a string literal; got ${(ctx.args[0] as { type?: string } | undefined)?.type ?? 'nothing'}.`)
    return null
  }
  const options = readOptions('useWebSocket', ctx.args[1], ctx)
  const written = options.autoConnect
  const value = writtenValue(written, ctx)
  const autoConnect: AutoConnect =
    written === undefined ? true : value?.type === 'Literal' && typeof value.value === 'boolean' ? value.value : ctx.expr(written)

  return optionsSpec(WEBSOCKET_TYPE, 'useWebSocket', constructorOptions('useWebSocket', options, ctx), { hook: 'useWebSocket', url, autoConnect } as unknown as Record<string, never>)
}

/** `useDatabase({ perUser: false })` is what both runtimes do: a native record belongs to the app, not to a user. */
export const recognizeDatabase: CallRecognizer = (_call, ctx) => {
  const { perUser } = readOptions('useDatabase', ctx.args[0], ctx)
  const value = writtenValue(perUser, ctx)
  if (perUser !== undefined && (value?.type !== 'Literal' || value.value !== false)) {
    return ctx.fail(
      `useDatabase() \`${ctx.declName}\`: on iOS and Android the option \`perUser\` can only be \`false\`. Their records stay when \`resetScope('user')\` runs, so delete them in the app's own sign-out.`,
    )
  }

  return { type: DATABASE_TYPE }
}

/** The `accessibility` values of `useSecureStorage` — the Swift `PyreonSecureAccessibility` cases and the Kotlin enum entries. */
export const SECURE_ACCESSIBILITY: ReadonlySet<string> = new Set([
  'afterFirstUnlock',
  'afterFirstUnlockThisDeviceOnly',
  'whenUnlocked',
  'whenUnlockedThisDeviceOnly',
  'whenPasscodeSetThisDeviceOnly',
])

type RecognizerCtx = Parameters<CallRecognizer>[1]

/** The `accessibility` literal of a `useSecureStorage` options argument: the class, `undefined` for the default, or `null` when it cannot be read. */
function readAccessibility(arg: unknown, ctx: RecognizerCtx): string | undefined | null {
  const opts = passedValue(arg, ctx)
  if (opts === undefined) return undefined
  if (opts.type !== 'ObjectExpression') return null
  const props = writtenProperties(opts, call('useSecureStorage', ctx.declName), 'option', ctx)
  if (props.some((p) => ctx.propKey(p) !== 'accessibility')) return null
  const value = passedValue(props[0]?.value, ctx)
  // Absent, or `{ accessibility: undefined }`: the default, as on the web.
  if (value === undefined) return undefined
  const literal = value.type === 'Literal' && typeof value.value === 'string' ? value.value : undefined

  return literal !== undefined && SECURE_ACCESSIBILITY.has(literal) ? literal : null
}

/**
 * `useSecureStorage({ accessibility? })`: the class must be one of the string literals, so it can be written into the
 * native constructor. A class that the compiler cannot read stops the build: the secret would be stored with another one than its
 * author asked for.
 */
export const recognizeSecureStorage: CallRecognizer = (_call, ctx) => {
  const accessibility = readAccessibility(ctx.args[0], ctx)
  if (accessibility === null) {
    return ctx.fail(
      `${call('useSecureStorage', ctx.declName)}: write \`{ accessibility: '<class>' }\` in the call or as a constant of this file, with one of ${[...SECURE_ACCESSIBILITY].map((a) => `'${a}'`).join(', ')}. iOS and Android must know at build time how a secret is stored.`,
    )
  }

  return accessibility === undefined ? { type: SECURE_STORAGE_TYPE } : { type: SECURE_STORAGE_TYPE, payload: { accessibility } }
}

export const recognizeMap = recognizeOptions(MAP_TYPE, 'useMap')
export const recognizeGeolocation = recognizeOptions(GEOLOCATION_TYPE, 'useGeolocation')
export const recognizeClipboard = recognizeOptions(CLIPBOARD_TYPE, 'useClipboard')

/** `useAuth<User>()`: generic over the app's user type. The no-generic form falls back to a placeholder type the emit handles. */
export const recognizeAuth: CallRecognizer = (_call, ctx) => ({
  type: AUTH_TYPE,
  payload: { userType: ctx.typeArg() } as unknown as Record<string, never>,
})

// ---------------------------------------------------------------------------------------------------------------------
// declarations
// ---------------------------------------------------------------------------------------------------------------------

const kotlinCtxDecl = (d: ExtDecl, ctx: { ident(name: string): string }, container: string): readonly string[] => {
  const id = ctx.ident(d.name)
  return [`val ${id}Ctx = LocalContext.current`, `val ${id} = remember { ${container}(${id}Ctx) }`]
}

const websocketDecls = optionDecls(WEBSOCKET_TYPE, 'PyreonWebSocket', {
  legacyKind: 'websocket',
  kotlin: (d, ctx) => `val ${ctx.ident(d.name)} = remember { PyreonWebSocket(${optionArguments(d, ctx).join(', ')}) }`,
  typing: { member: (_d, property) => (property === 'lastMessage' ? nullable({ kind: 'string' }) : property === 'error' ? OPTIONAL_ERROR : undefined) },
})

const GEOLOCATION_TYPES: Readonly<Record<string, TypeIR>> = {
  latitude: nullable({ kind: 'number' }),
  longitude: nullable({ kind: 'number' }),
  accuracy: nullable({ kind: 'number' }),
  error: OPTIONAL_ERROR,
}

/**
 * Permission-gated, so `start()` stays the app's own call; a watch it started ends with the screen, as the web hook's cleanup
 * ends it (`.onDisappear` on iOS, the factory's own disposal on Android). Android's factory installs the platform's
 * LocationManager source; a source the app registered wins.
 */
const geolocationDecls = optionDecls(GEOLOCATION_TYPE, 'PyreonGeolocation', {
  legacyKind: 'geolocation',
  kotlin: (d, ctx) => `val ${ctx.ident(d.name)} = rememberPyreonGeolocation(${optionArguments(d, ctx).join(', ')})`,
  // `tailOrder` below the data libraries': after the platform services, where this modifier has always been.
  lifecycle: { stableHost: true, tailOrder: 0, swift: (d, ctx) => [`.onDisappear { ${ctx.ident(d.name)}.stop() }`] },
  typing: { member: (_d, property) => (Object.hasOwn(GEOLOCATION_TYPES, property) ? GEOLOCATION_TYPES[property] : undefined) },
})

/**
 * Compose's clipboard needs a Context and a scope bound to the composition: `rememberCoroutineScope()` cancels the reset of
 * `copied` when the screen goes. Neither can be read inside `remember { }`, so both are values beside it.
 */
const clipboardDecls = optionDecls(CLIPBOARD_TYPE, 'PyreonClipboard', {
  legacyKind: 'clipboard',
  kotlin: (d, ctx) => {
    const id = ctx.ident(d.name)

    return [
      `val ${id}Ctx = LocalContext.current`,
      `val ${id}Scope = rememberCoroutineScope()`,
      `val ${id} = remember { PyreonClipboard(${[`${id}Ctx`, `${id}Scope`, ...optionArguments(d, ctx)].join(', ')}) }`,
    ]
  },
})

const DATABASE_RETURNS: ReadonlyMap<string, TypeIR> = new Map([
  ['get', nullable(DB_RECORD)],
  ['all', { kind: 'array', element: DB_RECORD }],
  ['find', { kind: 'array', element: DB_RECORD }],
  ['insert', { kind: 'boolean' }],
  ['delete', { kind: 'boolean' }],
])

export const databaseDecl: DeclEmitter = {
  legacyKind: 'database',
  swift: (d, ctx) => `@State private var ${ctx.ident(d.name)} = PyreonDatabase()`,
  // `PyreonDatabase(context)` — NOT the bare `PyreonDatabase()` this emitted until 2026-07: the bare form resolved to the in-memory
  // backend, so a `useDatabase()` app lost every record on relaunch, silently. Android needs a Context to find app-private storage,
  // so it is threaded here exactly as `useNativeModule` does. (Swift needs no equivalent: Foundation resolves Application Support
  // unaided, so `PyreonDatabase()` persists there on its own.)
  kotlin: (d, ctx) => kotlinCtxDecl(d, ctx, 'PyreonDatabase'),
  // `db.get(collection, id)` returns an optional RECORD on both runtimes, which makes the most common database shape — read a row,
  // branch on whether it exists — fail on both targets without this ("optional type cannot be used as a boolean"). The branch is
  // A RECORD type — `{ id, fields: Record<string, string> }`, the runtimes' `PyreonRecord` — so a field read through the record
  // (`rec.fields.title`) is typed: it lowers to a dictionary / map subscript. Typed `unknown`, it was emitted verbatim as
  // `.fields.title`, which neither runtime has, and failed both builds with no warning.
  // `insert` and `delete` say whether the change is saved: a function of the app that returns the answer gets its type from here.
  typing: { methodReturn: (_d, method) => DATABASE_RETURNS.get(method) },
}

const accessibilityOf = (d: ExtDecl): string | undefined => (d.payload as { accessibility?: string } | undefined)?.accessibility

const SECURE_STORAGE_RETURNS: ReadonlyMap<string, TypeIR> = new Map([
  ['read', nullable({ kind: 'string' })],
  ['write', { kind: 'boolean' }],
  ['remove', { kind: 'boolean' }],
  ['contains', { kind: 'boolean' }],
])

export const secureStorageDecl: DeclEmitter = {
  legacyKind: 'secureStorage',
  // Keychain-backed default (`KeychainSecureBackend`) — persists across relaunches on its own; no Context equivalent on iOS.
  // An explicit class is the `PyreonSecureAccessibility` case of the same name.
  swift: (d, ctx) => {
    const accessibility = accessibilityOf(d)
    return `@State private var ${ctx.ident(d.name)} = PyreonSecureStorage(${accessibility === undefined ? '' : `accessibility: .${accessibility}`})`
  },
  // `PyreonSecureStorage(context)` — the KeystoreSecureBackend factory (AndroidKeyStore AES-GCM over app-private storage). A bare
  // constructor deliberately does not exist: a secret store must never silently fall back to memory.
  kotlin: (d, ctx) => {
    const accessibility = accessibilityOf(d)
    if (accessibility === undefined) return kotlinCtxDecl(d, ctx, 'PyreonSecureStorage')
    const id = ctx.ident(d.name)

    return [`val ${id}Ctx = LocalContext.current`, `val ${id} = remember { PyreonSecureStorage(${id}Ctx, PyreonSecureAccessibility.${accessibility}) }`]
  },
  // `PyreonSecureStorage.read` is `String?` on both targets: typed so `if (token) { … }` classifies for the optional-condition lowering.
  typing: { methodReturn: (_d, method) => SECURE_STORAGE_RETURNS.get(method) },
}

const mapDecls = optionDecls(MAP_TYPE, 'PyreonMapState', {
  legacyKind: 'map',
  kotlin: (d, ctx) => `val ${ctx.ident(d.name)} = remember { PyreonMapState(${optionArguments(d, ctx).join(', ')}) }`,
  // No `error`: `PyreonMapState` holds camera / markers / selection, performs no I/O and cannot fail.
  typing: {
    member: (_d, property) => MAP_TYPES.get(property),
    resultTypes: Object.entries(MAP_VALUES).map(([name, fields]) => ({ name, member: (_args, property) => (Object.hasOwn(fields, property) ? fields[property] : undefined) })),
  },
})

export const authDecl: DeclEmitter = {
  legacyKind: 'auth',
  swift: (d, ctx) => `@State private var ${ctx.ident(d.name)} = PyreonAuth<${ctx.typeText((d.payload as unknown as { userType: TypeIR }).userType)}>()`,
  kotlin: (d, ctx) => `val ${ctx.ident(d.name)} = remember { PyreonAuth<${ctx.typeText((d.payload as unknown as { userType: TypeIR }).userType)}>() }`,
  // `error: Error?` on Swift and `Throwable?` on Kotlin: `{auth.error}` compiled and rendered `Optional("boom")` at runtime, and the
  // `{auth.error ?? ''}` an author would reach for does NOT compile.
  // `user` is optional on both runtimes too: untyped, `if (auth.user !== null) … auth.user.name` had no `if let` on iOS and did not build.
  typing: { member: (d, property) => (property === 'error' ? OPTIONAL_ERROR : property === 'user' ? nullable((d.payload as unknown as { userType: TypeIR }).userType) : undefined) },
}

// ---------------------------------------------------------------------------------------------------------------------
// receivers
// ---------------------------------------------------------------------------------------------------------------------

/** The property of a `<binding>.<prop>` read on the receiver, or `undefined`. */
function fieldOf(site: ReceiverSite, fields: ReadonlySet<string>): string | undefined {
  if (site.kind === 'call' || site.expr.object.kind !== 'identifier') return undefined

  return fields.has(site.expr.property) ? site.expr.property : undefined
}

/** A zero-argument `<binding>.<method>()` call, or `undefined`. */
const zeroArgMethodOf = (site: ReceiverSite): string | undefined => {
  if (site.kind !== 'call' || site.expr.args.length !== 0 || site.expr.callee.kind !== 'member') return undefined
  return site.expr.callee.property
}

/** The method of a `<binding>.<method>(…args)` call, or `undefined`. */
const methodOf = (site: ReceiverSite): string | undefined =>
  site.kind === 'call' && site.expr.callee.kind === 'member' && site.expr.callee.object.kind === 'identifier' ? site.expr.callee.property : undefined

/**
 * The Swift signature LABELS arguments the shared TS surface passes positionally (`db.delete('tx', id)` → `delete("tx", id: id)`;
 * `swiftc -parse` waves the positional form through, so it shipped unnoticed until the emit was type-checked). Kotlin needs no
 * equivalent: named arguments are optional there. `null` = that position is unlabelled.
 */
type Labels = Readonly<Record<string, readonly (string | null)[]>>

/** Labels cover EVERY argument position. `<=`, not `===`: a defaulted trailing parameter (`moveTo`'s `zoom`) makes several arities legal. */
function labelledCall(site: ReceiverSite, ctx: SwiftEmitContext, labels: Labels, exactAfterCollection = false): string | undefined {
  const method = methodOf(site)
  if (method === undefined || site.kind !== 'call') return undefined
  const table = labels[method]
  if (table === undefined) return undefined
  const args = site.expr.args
  // The database's table lists the labels AFTER its leading unlabelled collection, and only rewrites when the arity matches the
  // declared surface exactly; anything else falls through to the generic emit so a genuinely wrong call still surfaces as a
  // compiler error rather than being papered over.
  if (exactAfterCollection ? args.length !== table.length + 1 : args.length > table.length) return undefined
  const labelled = args.map((a, i) => {
    const src = ctx.expr(a)
    const label = exactAfterCollection ? (i === 0 ? null : table[i - 1]) : table[i]
    return label === null || label === undefined ? src : `${label}: ${src}`
  })

  return `${ctx.ident(site.receiver.name)}.${method}(${labelled.join(', ')})`
}

const DATABASE_LABELS: Labels = { get: ['id'], delete: ['id'], find: ['field', 'equals'] }
const SECURE_STORAGE_LABELS: Labels = { write: ['key', 'value'], read: ['key'], remove: ['key'], contains: ['key'] }
const MAP_LABELS: Labels = { moveTo: ['latitude', 'longitude', 'zoom'], removeMarker: ['id'] }

/**
 * `db.insert('todos', { id, fields })` is the primary write, and the object literal was lowered by the generic path into an
 * anonymous TUPLE (Swift) / invalid expression (Kotlin) — not a `PyreonRecord`, so the call never compiled. Field values are
 * emitted AS WRITTEN: `fields` is a `[String: String]`, and silently wrapping a number would hide a real mistake behind a coercion.
 * Anything but the `{ id, fields }` shape warns (no struct synthesized can satisfy a nominal parameter) and falls through.
 */
function insertRecord(site: ReceiverSite, ctx: SwiftEmitContext | KotlinEmitContext, swift: boolean): string | undefined {
  if (methodOf(site) !== 'insert' || site.kind !== 'call') return undefined
  const args = site.expr.args
  if (args.length !== 2 || args[1]?.kind !== 'object') return undefined
  const lit = args[1] as Extract<ExprIR, { kind: 'object' }>
  const idField = lit.fields.find((f) => f.name === 'id')
  const fieldsField = lit.fields.find((f) => f.name === 'fields')
  const unknown = lit.fields.filter((f) => f.name !== 'id' && f.name !== 'fields')
  if (idField && unknown.length === 0) {
    const parts = [swift ? `id: ${ctx.expr(idField.value)}` : ctx.expr(idField.value)]
    if (fieldsField) {
      if (fieldsField.value.kind === 'object') {
        const entries = fieldsField.value.fields
          .map((f) => (swift ? `${swiftStr(f.name)}: ${ctx.expr(f.value)}` : `${kotlinStr(f.name)} to ${ctx.expr(f.value)}`))
          .join(', ')
        parts.push(swift ? `fields: [${entries === '' ? ':' : entries}]` : entries === '' ? 'emptyMap()' : `mapOf(${entries})`)
      } else {
        // A variable holding the dictionary — pass it through.
        parts.push(swift ? `fields: ${ctx.expr(fieldsField.value)}` : ctx.expr(fieldsField.value))
      }
    }

    return `${ctx.ident(site.receiver.name)}.insert(${ctx.expr(args[0]!)}, PyreonRecord(${parts.join(', ')}))`
  }
  warnInsertShape(ctx, site.receiver.name, lit.fields)

  return undefined
}

function warnInsertShape(ctx: SwiftEmitContext | KotlinEmitContext, dbName: string, fields: { name: string; value: ExprIR }[]): void {
  const hasId = fields.some((f) => f.name === 'id')
  const unknown = fields.filter((f) => f.name !== 'id' && f.name !== 'fields')
  const given = fields.map((f) => f.name).join(', ') || '(empty)'
  const reasons: string[] = []
  if (!hasId) reasons.push('no `id` field')
  if (unknown.length > 0) {
    const names = unknown.map((f) => `\`${f.name}\``).join(', ')
    const plural = unknown.length === 1 ? ['is', 'it'] : ['are', 'them']
    reasons.push(`${names} ${plural[0]} not \`id\`/\`fields\` — nest ${plural[1]} under \`fields: { ... }\``)
  }
  ctx.warn(
    `${dbName}.insert(...) argument { ${given} } is not the { id, fields } shape 'PyreonRecord' requires ` +
      `(${reasons.join('; ')}). No struct synthesized here can satisfy insert's PyreonRecord parameter — ` +
      `Swift/Kotlin are nominally typed, so this will NOT compile. Write ` +
      `\`db.insert(collection, { id, fields: { ...columns } })\`.`,
  )
}

export const websocketReceiver: ReceiverLowering = {
  swift: {
    // `ws.connect()` — the TS hook surface is 0-arg (the url is baked); the Swift runtime's signature is `connect(to: URL)`.
    expr: (site, ctx) =>
      zeroArgMethodOf(site) === 'connect' ? `${ctx.ident(site.receiver.name)}.connect(to: URL(string: ${swiftStr(urlOf(site.receiver))})!)` : undefined,
  },
  kotlin: {
    // Compose `MutableState` fields read `.value`; `ws.connect()` → the OkHttp transport extension
    // `PyreonWebSocket.connect(url)` shipped in `@pyreon/native-runtime-kotlin`, threading the registered url.
    expr(site, ctx) {
      const field = fieldOf(site, WEBSOCKET_FIELDS)
      if (field !== undefined) return `${ctx.ident(site.receiver.name)}.${ctx.ident(field)}.value`
      if (zeroArgMethodOf(site) === 'connect') return `${ctx.ident(site.receiver.name)}.connect(${kotlinStr(urlOf(site.receiver))})`

      return undefined
    },
  },
}

export const databaseReceiver: ReceiverLowering = {
  swift: { expr: (site, ctx) => insertRecord(site, ctx, true) ?? labelledCall(site, ctx, DATABASE_LABELS, true) },
  kotlin: { expr: (site, ctx) => insertRecord(site, ctx, false) },
}

export const secureStorageReceiver: ReceiverLowering = {
  swift: { expr: (site, ctx) => labelledCall(site, ctx, SECURE_STORAGE_LABELS) },
}

const stateFieldsReceiver = (fields: ReadonlySet<string>, labels?: Labels): ReceiverLowering => ({
  ...(labels === undefined ? {} : { swift: { expr: (site: ReceiverSite, ctx: SwiftEmitContext) => labelledCall(site, ctx, labels) } }),
  kotlin: {
    expr(site, ctx) {
      const field = fieldOf(site, fields)
      return field === undefined ? undefined : `${ctx.ident(site.receiver.name)}.${ctx.ident(field)}.value`
    },
  },
})

/** Whether `value` has a type that the app declares, or is a copy of such a value (`{ ...PRAGUE, zoom: 9 }`): never one of the runtime's. */
function isOfTheApp(value: ExprIR, ctx: EmitContext): boolean {
  const held = value.kind === 'paren' ? value.inner : value
  if (held.kind === 'object') return (held.spreads ?? []).some((spread) => isOfTheApp(spread, ctx))
  const constant = held.kind !== 'identifier' ? undefined : bindingOf(held)?.kind === 'app' ? ctx.constExpr(held.name) : ctx.component().valueConsts.get(held.name)
  if (constant?.kind === 'object') return true
  const type = ctx.inferType(held)

  return type.kind === 'object' || (type.kind === 'typeRef' && ctx.rowFields(type).length > 0)
}

/**
 * `map.setCamera({ … })`, `map.addMarker({ … })`, `map.setMarkers([{ … }])` and `map.moveTo(lat, lng, zoom)`. The object
 * literals used to go down the generic path, which synthesizes an anonymous struct — never the runtime's nominal
 * `PyreonMapCamera` / `PyreonMapMarker`, so the call compiled on neither target, with no warning. They are built here,
 * field by field; every coordinate and zoom is a `Double` on both runtimes, so a whole-number literal (`zoom: 13`) is
 * spelled as one (Kotlin rejects a `Long` there). A field the runtime type does not have is named, and the call declines.
 */
function mapCall(site: ReceiverSite, ctx: SwiftEmitContext | KotlinEmitContext, swift: boolean): string | undefined {
  const unknown = (type: string, names: string): void => ctx.warn(`${type} has no field ${names}; the map call is left as written and will not compile.`)
  if (site.kind !== 'call') return undefined
  const method = methodOf(site)
  const args = site.expr.args
  const name = ctx.ident(site.receiver.name)
  if ((method === 'setCamera' || method === 'addMarker') && args.length === 1) {
    const shape = method === 'setCamera' ? 'camera' : 'marker'
    const written = mapValue(shape, args[0]!, ctx, unknown)
    if (written === undefined && isOfTheApp(args[0]!, ctx)) {
      const fields = shape === 'camera' ? '`latitude`, `longitude` and `zoom`' : '`id`, `latitude`, `longitude` and `title`'
      throw new Error(`[Pyreon] ${site.receiver.name}.${method}(): write ${fields} in the call. An object of the app, or a copy of one, is no ${shape} on iOS and Android.`)
    }

    const value = written ?? mapCopy(shape, args[0]!, ctx)

    return value === undefined ? undefined : `${name}.${method}(${value})`
  }
  if (method === 'setMarkers' && args.length === 1 && args[0]!.kind === 'array') {
    const items = (args[0] as Extract<ExprIR, { kind: 'array' }>).elements.map((el) => mapValue('marker', el, ctx, unknown) ?? (isOfTheApp(el, ctx) ? undefined : mapCopy('marker', el, ctx)))
    if (items.some((i) => i === undefined)) return undefined

    return swift ? `${name}.setMarkers([${items.join(', ')}])` : `${name}.setMarkers(listOf(${items.join(', ')}))`
  }
  if (method === 'moveTo' && args.length >= 2 && args.length <= 3) {
    const labels = swift ? ['latitude: ', 'longitude: ', 'zoom: '] : ['', '', '']
    // A Swift number literal is a `Double` already.
    const value = (a: ExprIR): string => (swift && a.kind === 'literal' ? ctx.expr(a) : asDouble(a, ctx))

    return `${name}.moveTo(${args.map((a, i) => `${labels[i]}${value(a)}`).join(', ')})`
  }

  return undefined
}

const mapFields = stateFieldsReceiver(MAP_FIELDS, MAP_LABELS)

export const mapReceiver: ReceiverLowering = {
  swift: { expr: (site, ctx) => mapCall(site, ctx, true) ?? mapFields.swift?.expr?.(site, ctx) },
  kotlin: { expr: (site, ctx) => mapCall(site, ctx, false) ?? mapFields.kotlin?.expr?.(site, ctx) },
}

export const authReceiver = stateFieldsReceiver(AUTH_FIELDS)
export const geolocationReceiver = stateFieldsReceiver(GEOLOCATION_FIELDS)

/** `clip.text()` and `clip.copied()` are plain properties of both containers. Until here they stay calls, which an effect watches. */
const clipboardRead = (site: ReceiverSite, ctx: SwiftEmitContext | KotlinEmitContext): string | undefined => {
  const read = zeroArgMethodOf(site)

  return read === 'text' || read === 'copied' ? `${ctx.ident(site.receiver.name)}.${read}` : undefined
}

export const clipboardReceiver: ReceiverLowering = { swift: { expr: clipboardRead }, kotlin: { expr: clipboardRead } }

// ---------------------------------------------------------------------------------------------------------------------
// the implicit connect
// ---------------------------------------------------------------------------------------------------------------------

/** The lifecycle declarations this preparation added, so a second run over the same IR adds none. */
const syntheticLifecycle = new WeakSet<DeclIR>()

type Statement = Extract<DeclIR, { kind: 'on-mount' }>['body'][number]

const wsCall = (name: string, method: 'connect' | 'close'): Statement => ({
  kind: 'expr',
  expr: { kind: 'call', callee: { kind: 'member', object: madeIdentifier(name), property: method }, args: [] },
})

/** The mount body: the connect, tested first when `autoConnect` is an expression (only `false` turns it off, as on the web). */
function connectStatements(name: string, auto: AutoConnect): Statement[] {
  if (auto === false) return []
  const connect = wsCall(name, 'connect')
  if (auto === true) return [connect]

  const isOn: ExprIR = { kind: 'comparison', op: '!=', left: auto, right: { kind: 'literal', value: false }, strict: true }

  // oxlint-disable-next-line unicorn/no-thenable -- `then` is what the compiler calls the branch of an `if`
  return [{ kind: 'if', cond: isOn, then: [connect] }]
}

/**
 * The web `useWebSocket(url)` connects during setup unless `autoConnect: false`, and closes the socket when the component
 * unmounts (`onHookCleanup(close)`). The native container does neither on its own, so each socket gets a synthetic
 * `on-mount` declaration: `ws.connect()` on mount (unless `autoConnect: false`) and `ws.close()` as its cleanup. That reuses
 * the mount harness (SwiftUI `.onAppear` / `.onDisappear` on the stable host, Compose `DisposableEffect`) and the
 * url-threading receiver above.
 *
 * An explicit `ws.connect()` elsewhere does NOT replace the mount connect: on the web it is a no-op while the socket is
 * open, and both runtimes guard `connect` the same way. (Before, any explicit call — even a reconnect button — turned
 * the mount connect off, so the socket stayed closed until the button was pressed.)
 */
export const connectOnMount: EmitPreparation = (input) => {
  for (const c of input.components) {
    if (c.decls.some((d) => syntheticLifecycle.has(d))) continue
    for (const d of c.decls) {
      if (d.kind !== 'ext' || d.plugin !== PLUGIN_NAME || plainType(d.type) !== WEBSOCKET_TYPE) continue
      const auto = (d.payload as unknown as { autoConnect: AutoConnect }).autoConnect
      const lifecycle: DeclIR = {
        kind: 'on-mount',
        body: connectStatements(d.name, auto),
        cleanup: [wsCall(d.name, 'close')],
      }
      syntheticLifecycle.add(lifecycle)
      c.decls.push(lifecycle)
    }
  }
}

/** The container lowerings as the pieces a plugin spreads into its members. */
export const containerPlugin = {
  calls: {
    useWebSocket: recognizeWebSocket,
    useDatabase: recognizeDatabase,
    useSecureStorage: recognizeSecureStorage,
    useMap: recognizeMap,
    useAuth: recognizeAuth,
    useGeolocation: recognizeGeolocation,
    useClipboard: recognizeClipboard,
  },
  destructureCalls: ['useWebSocket', 'useSecureStorage', 'useDatabase', 'useMap', 'useAuth', 'useGeolocation', 'useClipboard'],
  decls: {
    ...websocketDecls,
    [DATABASE_TYPE]: databaseDecl,
    [SECURE_STORAGE_TYPE]: secureStorageDecl,
    ...mapDecls,
    [AUTH_TYPE]: authDecl,
    ...geolocationDecls,
    ...clipboardDecls,
  },
  receivers: {
    ...bothTypes(WEBSOCKET_TYPE, websocketReceiver),
    [DATABASE_TYPE]: databaseReceiver,
    [SECURE_STORAGE_TYPE]: secureStorageReceiver,
    ...bothTypes(MAP_TYPE, mapReceiver),
    [AUTH_TYPE]: authReceiver,
    ...bothTypes(GEOLOCATION_TYPE, geolocationReceiver),
    ...bothTypes(CLIPBOARD_TYPE, clipboardReceiver),
  },
  prepareEmit: connectOnMount,
} satisfies Pick<CompilerPlugin, 'calls' | 'destructureCalls' | 'decls' | 'receivers' | 'prepareEmit'>
