import type { StubAugmentation } from '@pyreon/native-compiler/plugin-api'

// The constructor arguments of the containers built with options (`hook-options.ts`), beside the compiler's stubs of the same
// containers. Each text is added only when the generated program passes such an argument, and mirrors the runtime's signature.

const SWIFT: readonly (readonly [RegExp, string])[] = [
  [/\bPyreonWebSocket\(\w/, 'extension PyreonWebSocket { public convenience init(maxMessages: Double?) { self.init() } }'],
  [/\bPyreonClipboard\(\w/, 'extension PyreonClipboard { public convenience init(timeoutMs: Double?) { self.init() } }'],
  [
    /\bPyreonGeolocation\(\w/,
    'extension PyreonGeolocation { public convenience init(enableHighAccuracy: Bool? = nil, timeout: Double? = nil, maximumAge: Double? = nil) { self.init() } }',
  ],
]

const KOTLIN: readonly (readonly [RegExp, string])[] = [
  [/\bPyreonWebSocket\(\w/, 'fun PyreonWebSocket(maxMessages: Double?): PyreonWebSocket = PyreonWebSocket()'],
  [
    /\bPyreonClipboard\(\w+, \w+, \w/,
    'fun PyreonClipboard(context: Context, scope: CoroutineScope, timeoutMs: Double?): PyreonClipboard = PyreonClipboard(context, scope)',
  ],
  [
    /\brememberPyreonGeolocation\(\w/,
    '@Composable\nfun rememberPyreonGeolocation(enableHighAccuracy: Boolean? = null, timeout: Double? = null, maximumAge: Double? = null): PyreonGeolocation = PyreonGeolocation()',
  ],
  [
    /\bPyreonMapState\(\w/,
    'fun PyreonMapState(camera: PyreonMapCamera = PyreonMapCamera(0.0, 0.0, 1.0), markers: List<PyreonMapMarker> = emptyList()): PyreonMapState = PyreonMapState()',
  ],
]

const used = (stubs: readonly (readonly [RegExp, string])[], source: string): string =>
  stubs.flatMap(([call, text]) => (call.test(source) ? [`${text}\n`] : [])).join('')

export const optionStubs: StubAugmentation = {
  swift: (source) => used(SWIFT, source),
  kotlin: (source) => used(KOTLIN, source),
}
