// What a `use…` of Pyreon makes lasts as long as its component, in every layer.
//
// The body of a component runs once. In an app that comes from React or Preact it runs again with every state change, and in
// one from Vue, Solid or Svelte with some. A hook that makes something there (a signal, an effect, a listener with a memory, a
// request) makes it again in each run: a form forgets what was typed, a query asks without end. So such a hook makes a part that
// lasts: `_lasting`, `_lastingWith` or `_lastingOn` from `@pyreon/reactivity/internal`.
//
// This gate fails on an exported `use…` of core, fundamentals, ui-system or zero that makes no lasting part and is not listed
// here with the reason. It also fails
//   - when a hook that is listed as one that only reads begins to make something;
//   - on an entry whose hook is gone, or makes a lasting part by now.
//
// Static, with comments removed: it runs in `validate-fast` in milliseconds. What the hooks do in a body that runs again is in
// `packages/tools/react-compat/src/tests/pyreon-hooks-last*.test.ts`: a new hook with a lasting part gets a row there.

import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { scannedFiles } from './check-vnode-shape-tests'

const REPO = join(import.meta.dirname, '..')
const SCANNED = /^packages\/(?:core|fundamentals|ui-system|zero)\/([^/]+)\/src\//
/** The hooks of React and Preact themselves, and the examples in the text of a manifest. */
const hasNoHooks = (path: string): boolean =>
  path.startsWith('packages/core/runtime-dom/src/compat-') || /\/manifest[^/]*\.ts$/.test(path)

/** They look something up (a context, a registry, the page), or work something out of it. Nothing there can be lost. */
const ONLY_READS: Readonly<Record<string, readonly string[]>> = {
  charts: ['useChartTheme'],
  command: ['useCommands', 'usePalette'],
  core: ['useColorMode', 'useContext', 'useLocaleSource', 'useProvidedColorMode'],
  elements: ['useOverlayContext'],
  form: ['useField', 'useFormContext', 'useFormState', 'useWatch'],
  format: ['useRelativeTime'],
  hooks: ['useBiometrics', 'useDatabase', 'useHaptics', 'useLinking', 'useMergedRef', 'useNotifications', 'useReducedMotion', 'useSecureStorage', 'useShare'],
  i18n: ['useI18n'],
  permissions: ['usePermissions'],
  primitives: ['useNativeModule'],
  query: ['useIsRestoring', 'usePrefetchInfiniteQuery', 'usePrefetchQuery', 'useQueryClient', 'useQueryErrorResetBoundary'],
  rocketstyle: ['useLocalContext'],
  router: ['useIsActive', 'useLink', 'useLoaderData', 'useMiddlewareData', 'useNavigate', 'useParams', 'useRoute', 'useRouter', 'useTransition'],
  schedule: ['useNextOccurrence', 'useOccursToday'],
  server: ['useIslandLocals', 'useRequestLocals'],
  styler: ['useCSS', 'useTheme', 'useThemeAccessor'],
  time: ['useCountdown', 'useElapsed', 'useRelative', 'useToday'],
  'ui-core': ['useRootSize', 'useSpacing', 'useThemeValue'],
  zero: ['useDnsPrefetch', 'useLocale', 'useNoOptimize', 'useNonce', 'usePreconnect', 'usePreload', 'usePreloadFont', 'useServiceWorkerUpdate', 'useSession', 'useSubmission'],
}

const PER_KEY = 'one signal for each key, which the next run takes before the last one gives it back'
const OWN_COMPONENTS = 'only the components of Pyreon call it, and their body runs once'

/** They make something, and lose nothing when the next run makes it again. */
const STARTS_OVER: Readonly<Record<string, string>> = {
  'ambient useNow': 'its tickers are shared, and a new reader has the time of the one before',
  'calendar useOccurrences': OWN_COMPONENTS,
  'calendar useOneCalendar': OWN_COMPONENTS,
  'calendar usePointer': OWN_COMPONENTS,
  'hooks useClickOutside': 'a listener without a memory: each run binds the newest handler',
  'hooks useKeyboard': 'a listener without a memory: each run binds the newest handler',
  'hotkeys useHotkeyScope': 'scopes are counted, and the next run takes one before the last run gives it back',
  'kinetic useReducedMotion': OWN_COMPONENTS,
  'storage useCookie': PER_KEY,
  'storage useIndexedDB': PER_KEY,
  'storage useMemoryStorage': PER_KEY,
  'storage useSessionStorage': PER_KEY,
  'storage useStorage': PER_KEY,
  'upload useIntake': OWN_COMPONENTS,
  'url-state useUrlState': 'its state is the address, and what is not written yet is with the router',
  'zero useInstallPrompt': 'what the browser has offered is held for the page, and counted',
  'zero useIntersectionObserver': OWN_COMPONENTS,
  'zero-content useDrawn': OWN_COMPONENTS,
}

const DECLARATION = /^export (?:async )?(?:function|const) (use[A-Z]\w*)/gm
const LASTS = /\b_lasting(?:With|On)?\s*[<(]/
const MAKES = /\b(?:signal|effect|watch|onMount|onUnmount|onCleanup|onScopeDispose|onHookCleanup|create[A-Z]\w*)\s*(?:<[^()]*>)?\(/

export interface Hook {
  /** `<package folder> <name>`. */
  readonly name: string
  readonly file: string
  readonly lasts: boolean
  /** The call that makes something, when there is one. */
  readonly makes: string | undefined
}

/** The hooks that one file exports. Pure: unit-tested. */
export function hooksOf(file: string, source: string): Hook[] {
  const pkg = SCANNED.exec(file)?.[1]
  if (!pkg || hasNoHooks(file)) return []
  const code = source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|\s)\/\/.*$/gm, '$1')
  // The last one of a name is the implementation, after its overloads.
  const starts = new Map([...code.matchAll(DECLARATION)].map((match) => [match[1]!, match.index]))

  return [...starts].map(([name, start]) => {
    const rest = code.slice(start)
    const next = rest.slice(1).search(/^(?:export|function|const|let|class|interface|type) /m)
    const body = next < 0 ? rest : rest.slice(0, next + 1)

    return { name: `${pkg} ${name}`, file, lasts: LASTS.test(body), makes: MAKES.exec(body)?.[0].slice(0, -1) }
  })
}

/** What is wrong with these hooks. Pure: unit-tested. */
export function findProblems(
  hooks: readonly Hook[],
  onlyReads: Readonly<Record<string, readonly string[]>> = ONLY_READS,
  startsOver: Readonly<Record<string, string>> = STARTS_OVER,
): string[] {
  const reads = new Set(Object.entries(onlyReads).flatMap(([pkg, names]) => names.map((name) => `${pkg} ${name}`)))
  const known = new Map(hooks.map((hook) => [hook.name, hook]))
  const problems: string[] = []
  for (const { name, file, lasts, makes } of hooks) {
    if (lasts) continue
    if (reads.has(name)) {
      if (makes) problems.push(`${file}: "${name}" is listed as a hook that only reads, and calls ${makes}().`)
    } else if (!(name in startsOver)) problems.push(`${file}: "${name}" makes no part that lasts, and is not listed with a reason.`)
  }
  for (const name of [...reads, ...Object.keys(startsOver)]) {
    const hook = known.get(name)
    if (!hook) problems.push(`The list has "${name}", which no package exports. Remove the entry.`)
    else if (hook.lasts) problems.push(`The list has "${name}", which makes a part that lasts. Remove the entry.`)
  }

  return problems
}

function main(): void {
  const hooks = scannedFiles().flatMap((file) => hooksOf(file, readFileSync(join(REPO, file), 'utf8')))
  const lasting = hooks.filter((hook) => hook.lasts).length
  if (lasting === 0) {
    console.error('[check-lasting-hooks] found NO hook with a lasting part: the scan is broken, not clean')
    process.exit(1)
  }
  const problems = findProblems(hooks)
  if (problems.length === 0) {
    console.log(`[check-lasting-hooks] OK: ${hooks.length} hooks, ${lasting} with a part that lasts`)

    return
  }
  console.error('[check-lasting-hooks] In an app that comes from React, a body runs again with every state change:')
  for (const problem of problems) console.error(`  ${problem}`)
  console.error(
    'Fix: make what the hook holds in `_lastingWith(useIt, options, make)` (or `_lasting`, `_lastingOn`) of ' +
      '`@pyreon/reactivity/internal`, and add a row to packages/tools/react-compat/src/tests/pyreon-hooks-last.test.ts. A hook ' +
      'that has nothing to lose goes into a list of this script: ONLY_READS, or STARTS_OVER with the reason.',
  )
  process.exit(1)
}

if (import.meta.main) main()
