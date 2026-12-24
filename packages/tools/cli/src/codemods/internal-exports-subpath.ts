/* oxlint-disable complexity -- one pass over import/export declarations; each branch is a syntax shape the rewrite must preserve */
import { loadTs } from '../typescript'
import { endOfLineTrivia, readSpecifierList } from './partition-list'
import type { ByHand, Codemod } from './types'

/** One entry point's moved names: each name in `names` left `from` for `to`. */
export interface ExportMove {
  from: string
  to: string
  names: readonly string[]
}

/**
 * Every export the 1.0 API freeze moved off a public entry (0.55.0). `_`
 * helpers that are not compiler ABI went to each package's `./internal`
 * (`./internal-server` for the Node-only ones of zero and zero-content), and
 * the compat-layer plumbing of `@pyreon/core` went to `@pyreon/core/compat`.
 * (The `@pyreon/ambient/testing` hooks renamed in the same release are a clean
 * break: imports of `_resetClockState` / `_resetLocaleState` must be renamed
 * by hand.)
 */
export const EXPORT_MOVES: readonly ExportMove[] = [
  {
    from: '@pyreon/core',
    to: '@pyreon/core/internal',
    names: [
      '_IslandIds',
      '_childText',
      '_copyProp',
      '_devMarkOwnerAlias',
      '_isStructuralChild',
      '_isVNodeLike',
      '_mergePropsExcept',
      '_mergePropsOmit',
      '_nextIslandIdPrefix',
      '_pickProps',
      '_requestIdFrame',
      '_resetAsyncWarning',
      '_resetIdCounter',
      '_runHooked',
      '_setSuspenseHydrating',
      '_takeHooks',
    ],
  },
  {
    from: '@pyreon/core',
    to: '@pyreon/core/compat',
    names: ['_compatProps', 'NATIVE_COMPAT_MARKER', 'isNativeCompat', 'shallowEqualProps'],
  },
  {
    from: '@pyreon/reactivity',
    to: '@pyreon/reactivity/internal',
    names: [
      '__resetReactiveDevtoolsForTesting',
      '_abortOwnerFrame',
      '_captureRun',
      '_claimContextOwner',
      '_closeOwnerFrame',
      '_currentScope',
      '_devOwner',
      '_enterCleanupFrame',
      '_exitCleanupFrame',
      '_frameReads',
      '_hasSubscribers',
      '_noopDispose',
      '_openOwnerFrame',
      '_rdCloseBindingFrame',
      '_rdDropBinding',
      '_rdLabelBinding',
      '_rdLabelDirect',
      '_rdLabelSubscribers',
      '_rdNodeId',
      '_rdNoteTarget',
      '_rdOpenBindingFrame',
      '_rdPreview',
      '_rdRegistrySize',
      '_rdScopeNodes',
      '_releaseRun',
      '_renderBind',
      '_replayReads',
      '_resetSentinel',
      '_resumeSoleSubscriber',
      '_resumeSubscriber',
      '_sampleReads',
      '_setRequestOwnerReader',
      '_suspendSoleSubscriber',
      '_suspendSubscriber',
      '_swapPendingOwner',
    ],
  },
  { from: '@pyreon/runtime-dom', to: '@pyreon/runtime-dom/internal', names: ['_declareRootDecoration'] },
  { from: '@pyreon/runtime-server', to: '@pyreon/runtime-server/internal', names: ['_setStreamFlushBytes'] },
  { from: '@pyreon/server', to: '@pyreon/server/internal', names: ['_resetServerIslands'] },
  { from: '@pyreon/form/devtools', to: '@pyreon/form/internal', names: ['_resetDevtools'] },
  { from: '@pyreon/zero', to: '@pyreon/zero/internal', names: ['_registerI18nConfig'] },
  // `_setLocaleStoreReader` is gone (#5086: no per-request locale store), so
  // the codemod no longer moves it to an import that would not resolve.
  { from: '@pyreon/zero/i18n-routing', to: '@pyreon/zero/internal', names: ['_registerI18nConfig'] },
  { from: '@pyreon/zero/theme', to: '@pyreon/zero/internal', names: ['_resetInitThemeForTests'] },
  { from: '@pyreon/zero/rate-limit', to: '@pyreon/zero/internal', names: ['_resetRateLimitWarning'] },
  {
    from: '@pyreon/zero/actions',
    to: '@pyreon/zero/internal',
    names: [
      '_actionDeclaringRoute',
      '_actionStub',
      '_defineActionWithId',
      '_getAction',
      '_isKnownAction',
      '_registerActionModules',
      '_registerActionRoutes',
      '_resetActions',
      '_resetSubmissions',
      '_resolveAction',
      '_setActionSnapshotReader',
    ],
  },
  { from: '@pyreon/zero/server', to: '@pyreon/zero/internal-server', names: ['_resetVercelRevalidateHandlerCache'] },
  {
    from: '@pyreon/zero-content',
    to: '@pyreon/zero-content/internal',
    names: [
      '_exampleCount',
      '_exampleKeys',
      '_getRegistry',
      '_hasSharedSignal',
      '_listCollections',
      '_resetExampleRegistry',
      '_resetRegistryForTesting',
      '_resetSearchForTesting',
      '_setRegistry',
      '_sharedSignalCount',
    ],
  },
  {
    from: '@pyreon/zero-content/plugin',
    to: '@pyreon/zero-content/internal-server',
    names: ['_resetCompileCacheForTesting', '_setResolvedRootForPaths'],
  },
  { from: '@pyreon/primitives', to: '@pyreon/primitives/internal', names: ['_resetNativeModules'] },
  { from: '@pyreon/solid-compat', to: '@pyreon/solid-compat/internal', names: ['_STORE_SIGNAL_CACHE'] },
  {
    from: '@pyreon/vite-plugin',
    to: '@pyreon/vite-plugin/internal',
    names: [
      '_collectImportedNames',
      '_compatAliasTable',
      '_computeLineStarts',
      '_getCompatTarget',
      '_handleSsrRequest',
      '_isPyreonWorkspaceFile',
      '_isTruthyEnv',
      '_isUnaliasedFrameworkImport',
      '_maskComments',
      '_maskCommentsAndStrings',
      '_maskStringsAndComments',
      '_offsetToLineCol',
      '_requestUrlFromTarget',
      '_unaliasedImportWarning',
    ],
  },
  { from: '@pyreon/lint', to: '@pyreon/lint/internal', names: ['_workerEntry'] },
  { from: '@pyreon/store', to: '@pyreon/store/internal', names: ['__clearStoreHydrationForTesting'] },
  { from: '@pyreon/store/devtools', to: '@pyreon/store/internal', names: ['_notifyChange'] },
  { from: '@pyreon/i18n/devtools', to: '@pyreon/i18n/internal', names: ['_resetDevtools'] },
  { from: '@pyreon/state-tree/devtools', to: '@pyreon/state-tree/internal', names: ['_resetDevtools'] },
  { from: '@pyreon/command', to: '@pyreon/command/internal', names: ['_resetDefaultCommands'] },
  { from: '@pyreon/http/server', to: '@pyreon/http/internal', names: ['_resetRequestSource'] },
  { from: '@pyreon/http/json', to: '@pyreon/http/internal', names: ['_setSourceTextSupport'] },
  {
    from: '@pyreon/storage',
    to: '@pyreon/storage/internal',
    names: ['_resetDBCache', '_resetRegistry', '_resetStorageListener'],
  },
  { from: '@pyreon/document', to: '@pyreon/document/internal', names: ['_resetRenderers'] },
  { from: '@pyreon/hotkeys', to: '@pyreon/hotkeys/internal', names: ['_resetHotkeys'] },
  { from: '@pyreon/toast', to: '@pyreon/toast/internal', names: ['_reset'] },
  { from: '@pyreon/ambient/testing', to: '@pyreon/ambient/internal', names: ['_fireAll', '_tickerStats'] },
]

/** Comments that tell a tool to skip the line they are on, or the next one. */
const LINE_DIRECTIVE =
  /@ts-(?:expect-error|ignore)\b|(?:-|tslint:)disable-(?:next-)?line\b|\b(?:biome|prettier|oxfmt)-ignore\b|\bdeno-lint-ignore\b(?!-file)/

/** `from` specifier → exported name → the specifier it moved to. */
function indexMoves(moves: readonly ExportMove[]): Map<string, Map<string, string>> {
  const out = new Map<string, Map<string, string>>()
  for (const m of moves) {
    let byName = out.get(m.from)
    if (byName === undefined) out.set(m.from, (byName = new Map()))
    for (const n of m.names) byName.set(n, m.to)
  }

  return out
}

interface Analysis {
  edits: { start: number; end: number; text: string }[]
  byHand: ByHand[]
}

const NONE: Analysis = { edits: [], byHand: [] }

/**
 * Build the codemod for a move table; `id` names it when `typescript` is
 * missing. Shared with `native-compiler-validators`, and exported so the tests
 * can drive the rewrite logic with a small table of their own.
 */
export function createExportMoveCodemod(
  moves: readonly ExportMove[],
  id = 'internal-exports-subpath',
): Required<Pick<Codemod, 'transform' | 'byHand'>> {
  const index = indexMoves(moves)

  return {
    transform(source, relPath) {
      const { edits, byHand } = analyse(index, source, relPath, id)
      if (edits.length === 0 || byHand.length > 0) return null
      let out = source
      for (const e of edits.sort((a, b) => b.start - a.start)) out = out.slice(0, e.start) + e.text + out.slice(e.end)

      return out
    },
    byHand: (source, relPath) => analyse(index, source, relPath, id).byHand,
  }
}

/** The edits of one file, and the imports only its author can split. */
function analyse(index: ReturnType<typeof indexMoves>, source: string, relPath: string, id: string): Analysis {
  if (!source.includes('@pyreon/')) return NONE
  let candidate = false
  for (const from of index.keys()) {
    if (source.includes(`'${from}'`) || source.includes(`"${from}"`)) candidate = true
  }
  if (!candidate) return NONE

  const ts = loadTs(id)
  const kind = /\.[mc]?tsx$|\.jsx$/.test(relPath) ? ts.ScriptKind.TSX : ts.ScriptKind.TS
  const sf = ts.createSourceFile(relPath, source, ts.ScriptTarget.ESNext, true, kind)
  const edits: Analysis['edits'] = []
  const sites: Site[] = []

  for (const st of sf.statements) {
    const isImport = ts.isImportDeclaration(st)
    if (!isImport && !ts.isExportDeclaration(st)) continue
    const spec = st.moduleSpecifier
    if (spec === undefined || !ts.isStringLiteral(spec)) continue
    const byName = index.get(spec.text)
    if (byName === undefined) continue

    let braces: import('typescript').NamedImports | import('typescript').NamedExports
    let hasDefault = false
    let declTypeOnly: boolean
    if (isImport) {
      const clause = st.importClause
      const nb = clause?.namedBindings
      if (clause === undefined || nb === undefined || !ts.isNamedImports(nb)) continue
      braces = nb
      hasDefault = clause.name !== undefined
      declTypeOnly = clause.isTypeOnly
    } else {
      const ec = st.exportClause
      if (ec === undefined || !ts.isNamedExports(ec)) continue
      braces = ec
      declTypeOnly = st.isTypeOnly
    }

    const stay: number[] = []
    const moved = new Map<string, number[]>()
    braces.elements.forEach((el, position) => {
      const to = byName.get((el.propertyName ?? el.name).text)
      if (to === undefined) {
        stay.push(position)
        return
      }
      let list = moved.get(to)
      if (list === undefined) moved.set(to, (list = []))
      list.push(position)
    })
    if (moved.size === 0) continue
    const { line } = sf.getLineAndCharacterOfPosition(st.getStart(sf))
    const site: Site = { line: line + 1, keyword: isImport ? 'import' : 'export', moves: [] }
    sites.push(site)

    // Every list is printed from the declaration's own text, so a multi-line `{ … }` stays multi-line and each
    // comment goes with the name it is written next to.
    const list = readSpecifierList(ts, source, sf, braces)
    const quote = source[spec.getStart(sf)] === '"' ? '"' : "'"
    const semi = st.getText(sf).trimEnd().endsWith(';') ? ';' : ''
    const keyword = `${isImport ? 'import' : 'export'}${declTypeOnly ? ' type' : ''}`
    const rest = [...moved]
    site.moves = rest.map(([to, positions]) => `${positions.map((i) => braces.elements[i]!.getText(sf)).join(', ')} from ${quote}${to}${quote}`)
    const [firstTo, firstNames] = rest[0]!
    const bracesStart = braces.getStart(sf)
    const reuse = stay.length === 0 && !hasDefault
    if (reuse) {
      // Nothing left on the old specifier: the declaration itself becomes the first new one.
      rest.shift()
      if (rest.length > 0) edits.push({ start: bracesStart, end: braces.getEnd(), text: list.print(firstNames, true) })
      edits.push({ start: spec.getStart(sf), end: spec.getEnd(), text: `${quote}${firstTo}${quote}` })
    } else if (stay.length === 0) {
      // A default import left on its own drops the `, { … }`, but not a comment written before the brace.
      const start = (st as import('typescript').ImportDeclaration).importClause!.name!.getEnd()
      const scanner = ts.createScanner(ts.ScriptTarget.ESNext, true, ts.LanguageVariant.Standard, source, undefined, start)
      scanner.scan()
      const between = source.slice(start, scanner.getTokenStart()) + source.slice(scanner.getTokenEnd(), bracesStart)
      edits.push({ start, end: braces.getEnd(), text: between.trim() === '' ? '' : between.replace(/[ \t]+$/, '') })
    } else {
      edits.push({ start: bracesStart, end: braces.getEnd(), text: list.print(stay, true) })
    }
    if (rest.length === 0) continue
    // The comments before the closing brace belong to no name; they stay, or move when the whole list does.
    const orphaned = stay.length === 0 && hasDefault
    const added = rest.map(
      ([to, names], i) => `\n${keyword} ${list.print(names, orphaned && i === 0)} from ${quote}${to}${quote}${semi}`,
    )
    const at = endOfLineTrivia(ts, source, st.getEnd())
    // One line becomes two, and only its author knows which of them the directive is for: a copied
    // `@ts-expect-error` is an error itself on the half that is fine.
    const around = [
      ...(ts.getLeadingCommentRanges(source, st.getFullStart()) ?? []).map((r) => source.slice(r.pos, r.end)),
      source.slice(st.getEnd(), at),
    ]
    site.directive = around.find((comment) => LINE_DIRECTIVE.test(comment))?.trim()
    edits.push({ start: at, end: at, text: added.join('') })
  }

  return { edits, byHand: placesOf(sites) }
}

/** An import or re-export that names a moved export. */
interface Site {
  line: number
  keyword: 'import' | 'export'
  /** `a, b from 'x/internal'`, one for each module the names moved to. */
  moves: string[]
  /** The comment that keeps the codemod from splitting it. */
  directive?: string | undefined
}

/** Every site of a file in which one is left to the author: the file stays as it is, so all of them are. */
function placesOf(sites: readonly Site[]): ByHand[] {
  if (!sites.some((s) => s.directive !== undefined)) return []

  return sites.map(({ line, keyword, moves, directive }) => ({
    line,
    message: `${keyword} ${moves.join(' and ')}. ${
      directive === undefined
        ? 'The codemod leaves the whole file to you, because one of its imports needs a decision'
        : `The ${keyword} splits in two, and \`${directive}\` belongs to one of them`
    }`,
  }))
}

/**
 * The 1.0 API freeze (0.55.0) moved every `_` export that is not compiler ABI
 * off the public entries, to each package's `./internal` subpath, and the
 * compat-layer plumbing of `@pyreon/core` to `@pyreon/core/compat`. This
 * rewrites the import and re-export specifiers that name a moved export; the
 * imported bindings keep their local names, so no other code changes.
 *
 * Only static `import { … } from` / `export { … } from` declarations are
 * touched. A namespace import (`import * as core from '@pyreon/core'`) that
 * reads a moved name, and a dynamic `import()`, are left alone: the type
 * checker reports them.
 */
export const internalExportsSubpath: Codemod = {
  id: 'internal-exports-subpath',
  package: '@pyreon/core',
  alsoMigrates: [
    ...new Set(EXPORT_MOVES.map((m) => m.from.split('/').slice(0, 2).join('/') as `@pyreon/${string}`)),
  ].filter((p) => p !== '@pyreon/core'),
  introducedIn: '0.55.0',
  description:
    'Move imports of the `_` internals and the compat plumbing that left the public entries to their new `./internal` / `@pyreon/core/compat` subpaths (same bindings).',
  matches: (p) => /\.[mc]?[jt]sx?$/.test(p),
  ...createExportMoveCodemod(EXPORT_MOVES),
}
