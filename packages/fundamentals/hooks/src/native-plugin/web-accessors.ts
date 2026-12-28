// The web reads a hook by calling (`auth.user()`, `auth.pending()`); the native containers hold properties, some with the
// platform's own name (`auth.user`, `auth.isSigningIn`). This pass writes the native read into the IR once, so the types, the
// optional handling and the emitters know one form.

import type { CompilerModule, DeclIR, ExprIR } from '@pyreon/native-compiler/plugin-api'
import { AUTH_TYPE, CLIPBOARD_TYPE, GEOLOCATION_TYPE, MAP_TYPE, WEBSOCKET_TYPE } from './containers'
import { plainType } from './hook-options'

/** The native member of a web accessor: a property, or a method that stays a call. */
type Native = { property: string } | { method: string }

const properties = (names: string): Record<string, Native> => Object.fromEntries(names.split(' ').map((n) => [n, { property: n }]))
const supported = (method: string): Record<string, Native> => ({ supported: { method } })

/** By the type of the plugin's declaration, or the hook of a service. */
const READS: Readonly<Record<string, Readonly<Record<string, Native>>>> = {
  [WEBSOCKET_TYPE]: properties('lastMessage messages isConnected error'),
  [MAP_TYPE]: properties('camera markers selectedMarkerId selectedMarker'),
  [AUTH_TYPE]: { ...properties('status user isAuthenticated error'), pending: { property: 'isSigningIn' } },
  [GEOLOCATION_TYPE]: properties('latitude longitude accuracy isTracking error'),
  [CLIPBOARD_TYPE]: properties('copied text'),
  usePayments: properties('products ownedProductIds purchasing error'),
  usePush: properties('token lastNotification notifications isAuthorized isRegistered error'),
  useBackgroundTasks: properties('runs lastRun'),
  useCrashReporter: properties('lastCrash hadCrash'),
  useBiometrics: supported('isAvailable'),
  useCamera: supported('isAvailable'),
  useFilePicker: supported('isAvailable'),
  useImagePicker: supported('isAvailable'),
  useBluetooth: { supported: { property: 'available' } },
}

function readsOf(d: DeclIR): Readonly<Record<string, Native>> | undefined {
  if (d.kind === 'service') return READS[d.hook]

  return d.kind === 'ext' && d.plugin === '@pyreon/hooks' ? READS[plainType(d.type)] : undefined
}

/** The native read a call stands for, or `undefined` when it is another call. */
function nativeRead(node: unknown, bindings: ReadonlyMap<string, Readonly<Record<string, Native>>>): ExprIR | undefined {
  const call = node as Extract<ExprIR, { kind: 'call' }>
  if (call.kind !== 'call' || call.args.length > 0 || call.callee.kind !== 'member' || call.callee.object.kind !== 'identifier') return undefined
  const reads = bindings.get(call.callee.object.name)
  const native = reads && Object.hasOwn(reads, call.callee.property) ? reads[call.callee.property] : undefined
  if (native === undefined) return undefined
  if ('property' in native) return { ...call.callee, property: native.property }

  return { ...call, callee: { ...call.callee, property: native.method } }
}

function rewrite(value: unknown, bindings: ReadonlyMap<string, Readonly<Record<string, Native>>>): void {
  if (value === null || typeof value !== 'object') return
  const parent = value as Record<string, unknown>
  for (const [key, child] of Object.entries(parent)) {
    if (child === null || typeof child !== 'object') continue
    const native = nativeRead(child, bindings)
    if (native) parent[key] = native
    else rewrite(child, bindings)
  }
}

export function readNatively(module: CompilerModule): void {
  for (const component of module.components) {
    const bindings = new Map(component.decls.flatMap((d) => ('name' in d && typeof d.name === 'string' && readsOf(d) ? [[d.name, readsOf(d)!] as const] : [])))
    if (bindings.size > 0) rewrite(component, bindings)
  }
}
