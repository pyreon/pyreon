// What a framework call's RESULT lowers to natively, for every call a first-party lowering recognizes. The ownership
// check (`value-alias.ts`) exempts a write only through a `reference`: what a write or a method call through it
// changes is one shared native object on every target, as on the web. That is a runtime CLASS (`PyreonLatest`,
// `PyreonFlowState`), or a handle that holds no state of its own and forwards each method to one (the router
// handle: `router.push('/x')` navigates, it does not append to an array). A `value` is a struct, an array, a
// dictionary, an accessor or a function natively (or the call lowers to its argument, as `untrack(() => v)` and
// `batch(() => v)` do), so a write through it is judged like any other. A call missing from the table is a `value`;
// `framework-calls.test.ts` fails when a lowering adds a call without classifying it here.
//
// Being imported from a `@pyreon/*` package says nothing about the result: decide by the lowered type.

export type LoweredResult = 'reference' | 'value'

export const FRAMEWORK_CALL_RESULTS: Readonly<Record<string, LoweredResult>> = Object.freeze({
  // @pyreon/reactivity (lowered by the compiler itself): a signal or a computed is read and written through calls,
  // and `untrack` / `batch` lower to the value their callback returns.
  signal: 'value',
  computed: 'value',
  untrack: 'value',
  batch: 'value',
  // @pyreon/hooks
  useLatest: 'reference', // `PyreonLatest<T>` (a final class on Swift, a class on Kotlin)
  useFetch: 'value',
  useWebSocket: 'value',
  useDatabase: 'value',
  useSecureStorage: 'value',
  useMap: 'value',
  useAuth: 'value',
  useClipboard: 'value',
  useGeolocation: 'value',
  useToggle: 'value',
  useCounter: 'value',
  useDebouncedValue: 'value',
  useDebouncedCallback: 'value',
  useThrottledCallback: 'value',
  usePrevious: 'value',
  useColorScheme: 'value',
  useSizeClass: 'value',
  useMediaQuery: 'value',
  useInterval: 'value',
  useTimeout: 'value',
  useUpdateEffect: 'value',
  useKeyboard: 'value',
  // @pyreon/flow
  createFlow: 'reference', // `PyreonFlowState<T>` (a final class on Swift, a class on Kotlin)
  useFlow: 'reference',
  // @pyreon/router: `PyreonRouterHandle` (a stateless struct on Swift forwarding to the environment's router, a class
  // holding the router on Kotlin). Its `push` / `replace` / `back` navigate the one router.
  useRouter: 'reference',
  // Every other first-party lowering: not classified as a class, so its writes are judged.
  useForm: 'value',
  useFieldArray: 'value',
  useWatch: 'value',
  useFormState: 'value',
  useHotkey: 'value',
  useColorMode: 'value',
  useNavigate: 'value',
  useParams: 'value',
  useLoaderData: 'value',
  useNativeModule: 'value',
  createChartHandle: 'value',
  createMachine: 'value',
  useQuery: 'value',
  useStream: 'value',
  useMutation: 'value',
  useInfiniteQuery: 'value',
  QueryClient: 'value',
  useQueryClient: 'value',
  withField: 'value',
  zodSchema: 'value',
  valibotSchema: 'value',
  arktypeSchema: 'value',
  zodField: 'value',
  valibotField: 'value',
  arktypeField: 'value',
  createI18n: 'value',
  useHead: 'value',
  createTableState: 'value',
  useSortable: 'value',
  useDraggable: 'value',
  useDroppable: 'value',
  PyreonCrdtDoc: 'value',
  syncedSignal: 'value',
  connectPyreonSync: 'value',
  usePermissions: 'value',
  useOidc: 'value',
  useUrlState: 'value',
  useStorage: 'value',
  useSessionStorage: 'value',
  useMemoryStorage: 'value',
})

/** Whether `name`, called, lowers to a runtime class natively. */
export function lowersToReference(name: string): boolean {
  return FRAMEWORK_CALL_RESULTS[name] === 'reference'
}
