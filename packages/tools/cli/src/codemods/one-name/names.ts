/**
 * One name per concept: every public name that changed in 0.60, as data.
 *
 * Three readers: the `one-name` codemod of `pyreon upgrade` (an app), `scripts/one-name.ts` (this repository) and
 * `scripts/check-one-name.ts` (the gate that refuses a new export with an old name). A name is looked up by the TYPE that
 * declares it (`owner`), never by the word alone, so the same word of another library or of the app itself is not touched.
 */

/** What happens to a name. */
export type NameChange =
  /** An export has a new name, and perhaps a new module (`toPkg`). `hint`: what the new one asks for that the old one did not. */
  | { op: 'export'; pkg: string; from: string; to: string; toPkg?: string; hint?: string }
  /** A member (property, method, option, JSX prop) of `owners` has a new name. */
  | { op: 'member'; pkg: string; owners: readonly string[]; from: string; to: string }
  /** A member that was read as a plain value is an accessor now: `x.from` is `x.to()`. `empty`: and it gives `undefined`, no longer `null`. */
  | { op: 'call'; pkg: string; owners: readonly string[]; from: string; to: string; empty?: true }
  /** The accessor `from` gives `undefined`, no longer `null`, when there is nothing. */
  | { op: 'empty'; pkg: string; owners: readonly string[]; from: string }
  /** An option has a new name and a new unit: the number is multiplied by `factor` (1000: seconds became milliseconds). */
  | { op: 'scale'; pkg: string; owners: readonly string[]; from: string; to: string; factor: number }
  /**
   * Positional arguments became properties of ONE options object: `names[0]` was argument number `at`, and so on. When
   * `into` is set, an options object was already there, at that position of the OLD call.
   */
  | { op: 'args'; pkg: string; fn: string; at: number; names: readonly string[]; into?: number }
  /** A module path (a subpath of a package) has a new name. */
  | { op: 'module'; from: string; to: string }
  /** A CSS custom property (or a whole prefix, ending in `-`). */
  | { op: 'css'; pkg: string; from: string; to: string }

const member = (pkg: string, owners: string, from: string, to: string): NameChange => ({ op: 'member', pkg, owners: owners.split(' '), from, to })
const call = (pkg: string, owners: string, from: string, to = from): NameChange => ({ op: 'call', pkg, owners: owners.split(' '), from, to })
const empty = (pkg: string, owners: string, from = 'error'): NameChange => ({ op: 'empty', pkg, owners: owners.split(' '), from })
const exported = (pkg: string, from: string, to: string, toPkg?: string): NameChange => (toPkg ? { op: 'export', pkg, from, to, toPkg } : { op: 'export', pkg, from, to })
const args = (pkg: string, fn: string, at: number, names: string, into?: number): NameChange => ({ op: 'args', pkg, fn, at, names: names.split(' '), ...(into === undefined ? {} : { into }) })

/** Of @pyreon/code and @pyreon/rich-text. Their `signal` option accepts an object with only `()` and `set`, as before. */
const signalLike = (pkg: string): NameChange => ({
  op: 'export',
  pkg,
  from: 'SignalLike',
  to: 'Signal',
  toPkg: '@pyreon/reactivity',
  hint: 'has `peek` and `update` too: take the type away from an object with only `()` and `set`, the `signal` option accepts it',
})

export const NAME_CHANGES: readonly NameChange[] = [
  // ---- pending(): something is on its way ----
  member('@pyreon/hooks', 'UseFetchResult', 'isPending', 'pending'),
  member('@pyreon/reactivity', 'Resource', 'loading', 'pending'),
  member('@pyreon/router', 'Router', 'loading', 'pending'),
  member('@pyreon/i18n', 'I18nInstance', 'isLoading', 'pending'),
  member('@pyreon/form', 'FormState FormStateSummary', 'isSubmitting', 'pending'),
  member('@pyreon/upload', 'Uploader', 'isUploading', 'pending'),
  member('@pyreon/upload', 'FileIntakeProps', 'busy', 'pending'),
  member('@pyreon/hooks', 'UseInfiniteScrollOptions', 'loading', 'pending'),
  call('@pyreon/hooks', 'UseAuthResult', 'isSigningIn', 'pending'),
  member('@pyreon/feature', 'FeatureFormState', 'isLoading', 'record.pending'),

  // ---- error(): what went wrong, `undefined` when nothing did ----
  member('@pyreon/form', 'FormState FormStateSummary', 'submitError', 'error'),
  member('@pyreon/feature', 'FeatureFormState', 'loadError', 'record.error'),
  empty('@pyreon/query', 'UseQueryResult UseInfiniteQueryResult UseMutationResult UseSSEResult'),
  empty('@pyreon/query', 'UseSSEResult', 'data'),
  empty('@pyreon/upload', 'UploadFile'),
  empty('@pyreon/auth', 'Auth SignOutResult UseOidcResult'),
  { op: 'call', pkg: '@pyreon/hooks', owners: ['UseAuthResult', 'UseGeolocationResult', 'UsePaymentsResult', 'UsePushResult', 'UseWebSocketResult'], from: 'error', to: 'error', empty: true },
  // The other plain getters of the hooks: one way to read a hook's state.
  call('@pyreon/hooks', 'UseAuthResult', 'status'),
  call('@pyreon/hooks', 'UseAuthResult', 'user'),
  call('@pyreon/hooks', 'UseAuthResult', 'isAuthenticated'),
  call('@pyreon/hooks', 'UseGeolocationResult', 'latitude'),
  call('@pyreon/hooks', 'UseGeolocationResult', 'longitude'),
  call('@pyreon/hooks', 'UseGeolocationResult', 'accuracy'),
  call('@pyreon/hooks', 'UseGeolocationResult', 'isTracking'),
  call('@pyreon/hooks', 'UsePaymentsResult', 'products'),
  call('@pyreon/hooks', 'UsePaymentsResult', 'ownedProductIds'),
  call('@pyreon/hooks', 'UsePaymentsResult', 'purchasing'),
  call('@pyreon/hooks', 'UsePushResult', 'token'),
  call('@pyreon/hooks', 'UsePushResult', 'lastNotification'),
  call('@pyreon/hooks', 'UsePushResult', 'notifications'),
  call('@pyreon/hooks', 'UsePushResult', 'isAuthorized'),
  call('@pyreon/hooks', 'UsePushResult', 'isRegistered'),
  call('@pyreon/hooks', 'UseWebSocketResult', 'lastMessage'),
  call('@pyreon/hooks', 'UseWebSocketResult', 'messages'),
  call('@pyreon/hooks', 'UseWebSocketResult', 'isConnected'),
  call('@pyreon/hooks', 'UseBackgroundTasksResult', 'runs'),
  call('@pyreon/hooks', 'UseBackgroundTasksResult', 'lastRun'),
  call('@pyreon/hooks', 'UseCrashReporterResult', 'lastCrash'),
  call('@pyreon/hooks', 'UseCrashReporterResult', 'hadCrash'),
  call('@pyreon/hooks', 'UseMapResult', 'camera'),
  call('@pyreon/hooks', 'UseMapResult', 'markers'),
  call('@pyreon/hooks', 'UseMapResult', 'selectedMarkerId'),
  call('@pyreon/hooks', 'UseMapResult', 'selectedMarker'),

  // ---- a number of milliseconds is `…Ms` ----
  member('@pyreon/http', 'RequestOptions EndpointOptions EndpointCallOptions', 'timeout', 'timeoutMs'),
  member('@pyreon/http', 'TimeoutError', 'timeout', 'timeoutMs'),
  member('@pyreon/http', 'ReconnectPolicy MockRoute', 'delay', 'delayMs'),
  member('@pyreon/http', 'ReconnectPolicy RetryOptions', 'maxDelay', 'maxDelayMs'),
  member('@pyreon/upload', 'XhrTransportOptions TusTransportOptions ChunkedTransportOptions', 'timeout', 'timeoutMs'),
  member('@pyreon/upload', 'ResumeStoreOptions', 'maxAge', 'maxAgeMs'),
  member('@pyreon/upload', 'UploadError', 'retryAfter', 'retryAfterMs'),
  member('@pyreon/upload', 'UploadFile', 'remaining', 'remainingMs'),
  member('@pyreon/a11y', 'AnnounceOptions RouteAnnouncerOptions', 'clearAfter', 'clearAfterMs'),
  member('@pyreon/command', 'PaletteOptions', 'debounce', 'debounceMs'),
  member('@pyreon/elements', 'UseOverlayProps', 'throttleDelay', 'throttleMs'),
  member('@pyreon/elements', 'UseOverlayProps', 'hoverDelay', 'hoverDelayMs'),
  member(
    '@pyreon/kinetic',
    'KineticTransitionProps KineticCollapseProps KineticGroupProps KineticStaggerProps TransitionConfigOpts CollapseConfigOpts GroupConfigOpts StaggerConfigOpts UseAnimationEnd',
    'timeout',
    'timeoutMs',
  ),
  member('@pyreon/kinetic', 'KineticStaggerProps StaggerConfigOpts KineticChain.stagger', 'interval', 'intervalMs'),
  member('@pyreon/hooks', 'useClipboard', 'timeout', 'timeoutMs'),
  member('@pyreon/hooks', 'UseTimeAgoOptions', 'interval', 'intervalMs'),
  member('@pyreon/query', 'UseSubscriptionOptions UseSSEOptions', 'reconnectDelay', 'reconnectDelayMs'),
  member('@pyreon/query', 'UseSubscriptionOptions UseSSEOptions', 'maxReconnectDelay', 'maxReconnectDelayMs'),
  member('@pyreon/sync', 'WebSocketTransportOptions', 'maxBackoffMs', 'maxReconnectDelayMs'),
  { op: 'scale', pkg: '@pyreon/zero', owners: ['RateLimitConfig'], from: 'window', to: 'windowMs', factor: 1000 },

  // ---- dispose(): an object that holds something lets go of it ----
  member('@pyreon/router', 'Blocker', 'remove', 'dispose'),
  member('@pyreon/reactivity', 'EffectScope', 'stop', 'dispose'),
  member('@pyreon/sync', 'CrdtDoc FakeCrdtDoc PyreonCrdtDoc YjsCrdtDoc NativeSyncHost YjsPersistence', 'destroy', 'dispose'),

  // ---- by: which item is which ----
  member('@pyreon/elements', 'IteratorSimpleProps IteratorObjectProps IteratorChildrenProps IteratorLooseProps SimpleProps ObjectProps ChildrenProps LooseProps', 'itemKey', 'by'),
  member('@pyreon/runtime-dom', 'TransitionGroupProps', 'keyFn', 'by'),
  member('@pyreon/vue-compat', 'TransitionGroupImpl', 'keyFn', 'by'),
  member('@pyreon/zero', 'RateLimitConfig', 'keyFn', 'key'),

  // ---- one name for one option ----
  member('@pyreon/storage', 'StorageOptions', 'serializer', 'serialize'),
  member('@pyreon/storage', 'StorageOptions', 'deserializer', 'deserialize'),
  member('@pyreon/command', 'RankerOptions', 'cacheSize', 'maxCacheSize'),
  member('@pyreon/hooks', 'UseFocusTrapOptions UseInertOthersOptions', 'active', 'enabled'),
  member('@pyreon/hooks', 'UseBiometricsResult UseCameraResult UseFilePickerResult UseImagePickerResult', 'isAvailable', 'supported'),
  member('@pyreon/hooks', 'UseBluetoothResult', 'available', 'supported'),

  // ---- types and functions that were a second name ----
  exported('@pyreon/http', 'getRequest', 'getAmbientRequest', '@pyreon/http'),
  exported('@pyreon/document', 'TableColumn', 'DocTableColumn'),
  exported('@pyreon/ui-core', 'ThemeMode', 'ColorMode', '@pyreon/core'),
  exported('@pyreon/ui-core', 'ThemeModeInput', 'ColorModeInput', '@pyreon/core'),
  exported('@pyreon/charts', 'ChartThemeMode', 'ColorMode', '@pyreon/core'),
  exported('@pyreon/atlas', 'ThemeMode', 'ColorMode', '@pyreon/core'),
  signalLike('@pyreon/code'),
  signalLike('@pyreon/rich-text'),
  exported('@pyreon/primitives', 'ValueOrSignal', 'MaybeAccessor', '@pyreon/reactivity'),
  exported('@pyreon/validate', 'ReactiveSource', 'ReadonlySignal', '@pyreon/reactivity'),
  exported('@pyreon/rx', 'ReadableSignal', 'ReadonlySignal', '@pyreon/reactivity'),
  exported('@pyreon/form', 'Accessor', 'ReadonlySignal', '@pyreon/reactivity'),
  exported('@pyreon/zero', 'Theme', 'ColorModeInput', '@pyreon/core'),
  exported('@pyreon/zero', 'theme', 'colorMode'),
  exported('@pyreon/zero', 'setTheme', 'setColorMode'),
  exported('@pyreon/zero', 'toggleTheme', 'toggleColorMode'),
  exported('@pyreon/zero', 'resolvedTheme', 'resolvedColorMode'),
  exported('@pyreon/zero', 'initTheme', 'initColorMode'),
  exported('@pyreon/zero', 'setSSRThemeDefault', 'setSSRColorModeDefault'),
  exported('@pyreon/zero', 'ThemeToggle', 'ColorModeToggle'),
  exported('@pyreon/zero', 'themeScript', 'colorModeScript'),
  exported('@pyreon/zero', 'themeScriptCspHash', 'colorModeScriptCspHash'),
  member('@pyreon/zero', 'ZeroConfig', 'theme', 'colorMode'),
  { op: 'module', from: '@pyreon/zero/theme', to: '@pyreon/zero/color-mode' },

  // ---- options are one object ----
  args('@pyreon/hooks', 'useIdle', 0, 'timeoutMs', 1),
  args('@pyreon/hooks', 'useWindowResize', 0, 'debounceMs'),
  args('@pyreon/hooks', 'useEventListener', 3, 'target', 2),
  args('@pyreon/router', 'useIsActive', 1, 'exact'),
  args('@pyreon/zero', 'ogImagePath', 1, 'locale outDir format'),
  member('@pyreon/zero-content', 'UseSearchOptions', 'fetchFn', 'fetch'),
  args('@pyreon/zero-content', 'loadSearchIndex', 1, 'fetch'),
  args('@pyreon/auth', 'discover', 1, 'fetch', 2),
  args('@pyreon/auth', 'exchangeCode', 4, 'fetch', 5),
  args('@pyreon/auth', 'refreshTokens', 3, 'fetch', 4),
  args('@pyreon/auth', 'createJwksCache', 1, 'fetch', 2),
  args('@pyreon/auth', 'beginAuthorization', 3, 'now'),
  args('@pyreon/auth', 'parseCallback', 4, 'now'),
  args('@pyreon/auth', 'signSession', 2, 'now', 1),
  args('@pyreon/auth', 'verifySession', 2, 'now', 1),
  args('@pyreon/auth', 'sessionCookie', 2, 'maxAge'),

  // ---- CSS custom properties are `--pyreon-<package>-…` ----
  { op: 'css', pkg: '@pyreon/calendar', from: '--pcal-', to: '--pyreon-calendar-' },
  { op: 'css', pkg: '@pyreon/command', from: '--pcmd-', to: '--pyreon-command-' },
  { op: 'css', pkg: '@pyreon/kinetic', from: '--stagger-index', to: '--pyreon-kinetic-index' },
  { op: 'css', pkg: '@pyreon/kinetic', from: '--stagger-interval', to: '--pyreon-kinetic-interval' },
  { op: 'css', pkg: '@pyreon/kinetic', from: '--kinetic-delay', to: '--pyreon-kinetic-delay' },
  { op: 'css', pkg: '@pyreon/kinetic', from: '--kinetic-leave-delay', to: '--pyreon-kinetic-leave-delay' },
]
