/**
 * The `atlas` CLI — point Atlas at a project and get a verified catalog + an AI
 * agent guide, from one command. Uses real file-scanning discovery (#discover)
 * + the recommended plugin pipeline + the AI-assets generator, end-to-end.
 *
 * Output uses `process.stdout`/`stderr` (not `console`) so it stays lint-clean
 * outside the CLI-package allowlist. `runScan` is pure (returns data + writes
 * files); `runCli` is the thin arg-parsing + printing layer a bin invokes.
 */
import { existsSync, readFileSync, realpathSync, renameSync, unlinkSync, writeFileSync } from 'node:fs'
import { join, relative, resolve } from 'node:path'
import { createAtlas } from '../index'
import type { CatalogGraph, CatalogGraphData, ComponentIntelligence, Scenario } from '../core'
import { catalogReplacer, CHECK_KEYS } from '../core'
import { focusComponents, suggestNames } from '../verify/focus'
import { finding, plural } from '@pyreon/ansi'
import {
  commandHeader,
  failureLines,
  noticeLines,
  ratchetLines,
  summaryLines,
  termFor,
  verdictLine,
} from './render'
import { version as atlasVersion } from '../../package.json' with { type: 'json' }
import { diffVerdicts, failingChecks, formatDiff, newFailures, readBaselineScenarios, summarizeDiff } from '../verify/diff'
import { buildVerifyReport } from '../verify/report'
import { countingUnhandled, endWithScan, whileVerifying } from '../verify/request-guard'
import {
  type AllowRequests,
  formatSuppressedRequests,
  loadRequestFix,
  type SeenRequest,
  type SuppressedRequest,
  suppressedRequestsOf,
  type UnhandledError,
  validateAllowRequests,
} from '../verify/requests'
import type { WorkbenchPresets } from '../ui/catalog'
import type { AgentAsset } from '../plugins'
import type { BrowserVerifySummary } from '../verify-browser/runner'
import {
  aiAssetsPlugin,
  authoredScenariosPlugin,
  mountDisabledPlugin,
  mountPlugin,
  recommendedPlugins,
  ssrParityPlugin,
} from '../plugins'
import {
  componentLoaderPlugin,
  createModuleLoader,
  type DiscoverOptions,
  DEFAULT_IGNORE,
  fileDiscoveryPlugin,
  buildPackageMap,
  findUnmatched,
  formatUnmatched,
  loadAtlasConfig,
  listComponentFiles,
  dualInstanceDetail,
  isDualInstanceFailure,
  loadRuntime,
  type ModuleLoader,
  type PageMeta,
  type ProjectRoot,
  workspacePackageDirs,
  mergeAlias,
  normalizeAlias,
  otherLayersWarning,
  projectAlias,
  classifyLoadErrors,
  formatBrokenImports,
  formatPluginVirtuals,
} from '../discover'
import { type DetectedProject, detectProjects, enclosingWorkspaceRoot } from '../discover/workspace'
import { missingRuntimeMessage } from '../discover/load'

export interface ScanOptions extends DiscoverOptions {
  /** output directory for the catalog + guide, relative to cwd (default '.') */
  out?: string
  /** write atlas-catalog.json + atlas-agent-guide.md (default true) */
  write?: boolean
  /**
   * Import each discovered module so runtime checks can mount it (default
   * true). Set false to keep the scan purely static — importing a project's
   * source runs its top-level code.
   */
  mount?: boolean
  /**
   * Verify ONE component (key or bare name) instead of the whole catalog.
   *
   * Discovery still walks everything — a component's file is not known until it
   * does — but decoration and verification, which is where the cost is, run
   * only for the match. An unmatched or ambiguous name is reported on
   * `focusError` rather than silently producing an empty, green scan.
   */
  only?: string
  /** Where components may send requests; wins over the config's `allowRequests`. */
  allowRequests?: AllowRequests
}

export interface ScanResult {
  components: number
  scenarios: number
  /** scenarios a check actually PASSED — not merely produced */
  verified: number
  /** scenarios where a check ran and FAILED */
  failed: number
  /** ids of the failing scenarios, so a red scan names what to look at */
  failing: readonly string[]
  /**
   * Set when `only` matched nothing, or matched ambiguously.
   *
   * A separate field rather than an empty result, because the two are opposite
   * findings that look identical in the counts: a scoped scan that matched
   * nothing reports zero scenarios and zero failures, which reads as a pass.
   */
  focusError?: string
  /** Set when `only` resolved by something other than an exact match. */
  focusNote?: string
  /**
   * The module aliases this scan resolved with — the project's own
   * `resolve.alias` plus any declared in `atlas.config.ts`.
   *
   * Exposed so `atlas dev` and `atlas build` configure their Vite contexts
   * identically. Three servers computing this separately is how the workbench
   * comes to render a component the scan could not load.
   */
  alias?: readonly { find: string | RegExp; replacement: string }[]
  /** Set when the project's vite config exists but could not be read, so its aliases and its compat layer are not known. */
  aliasWarning?: string
  /** Set when components of packages with another compat layer than this run ran in it: see `otherLayersWarning`. */
  layerWarning?: string
  /** scenarios nothing examined. Not a pass; most scenarios are here today. */
  unverified: number
  guide: string
  llms: string
  catalogPath?: string
  guidePath?: string
  /** The built graph itself — `atlas dev` derives the workbench catalog from it. */
  graph: CatalogGraph
  /** The project's atlas.config path, set only when it exports a `wrapper`. */
  configPath?: string
  /** Validated addon presets from atlas.config.ts, when it exports any. */
  presets?: WorkbenchPresets
  /** The site title from atlas.config.ts, when it exports one. */
  title?: string
  /** Per-component presentation overrides from atlas.config.ts, when it exports any. */
  pages?: Record<string, PageMeta>
  /** Part → parent component name from atlas.config.ts (`parts`). */
  parts?: Record<string, string>
  /** Monorepo roots from atlas.config.ts, when it declares any. */
  projects?: readonly ProjectRoot[]
  /**
   * Set when an atlas.config.* EXISTS but could not be used, or one of its
   * exports was malformed. Surfaced rather than swallowed: a config that is
   * silently ignored produces a puzzling round of "why is nothing wrapped /
   * grouped / titled?" with nothing to point at.
   */
  configError?: string
  /**
   * The project cannot resolve `@pyreon/core` / `@pyreon/runtime-dom`, so
   * nothing was mounted. Carries the install command.
   */
  runtimeError?: string
  /**
   * Framework dev warnings raised while scenarios mounted, one entry per
   * distinct message with the scenarios that raised it. They are findings in
   * the catalog; this is so the scan summary shows them too.
   */
  frameworkWarnings?: readonly { message: string; scenarios: readonly string[] }[]
  /**
   * Requests that were closed while the project was loaded and verified, with
   * the scenarios that tried to send them (none: a module did, while it
   * loaded). In the catalog they are `requests-suppressed` findings.
   */
  suppressedRequests?: readonly SuppressedRequest[]
  /** Modules that were not loaded, because each waits for a closed request at its top level. */
  waitingModules?: readonly { file: string; request: string }[]
  /** Errors that were printed while this ran, and did not end it: they followed a closed request. */
  unhandledErrors?: readonly UnhandledError[]
  /** `allowRequests` as this scan applied it, for the browser run that follows. */
  allowRequests?: AllowRequests
  /**
   * The config file that was FOUND, whether or not it loaded.
   *
   * Distinct from `configPath`, which is set only when a config supplies a
   * `wrapper` (the dev server reloads on it). This one answers the plainer
   * question the CLI has to answer before it can tell a reader there is no
   * config: is there a file here at all?
   */
  configFound?: string
  /**
   * Atlas and the project hold DIFFERENT copies of the framework, so nothing
   * was mounted and every scenario is `unverified`.
   *
   * Reported rather than worked around: mounting across two copies produces
   * verdicts about the mismatch, not about the components.
   */
  dualInstance?: boolean
  /**
   * The sentinel's own `A: <path> (vX)` / `B: <path> (vY)` lines — the two
   * resolved module locations. Threaded through so the CLI can print them:
   * the summary alone says WHAT happened, these say WHERE the second copy
   * lives, which is the difference between a one-line fix and lockfile
   * archaeology.
   */
  dualInstanceDetail?: string
  /**
   * Files that export something PascalCase and produced NO component.
   *
   * The catalog cannot report a component it never found, so without this a
   * discovery gap is pure absence — indistinguishable from a project that
   * simply has fewer components.
   */
  unmatched?: readonly import('../discover').UnmatchedFile[]
  /**
   * Files the rocketstyle pass could not LOAD.
   *
   * Separate from `unmatched`, which is about files that loaded and produced
   * nothing. These produced nothing because they THREW, which is a different
   * finding with a different fix — and reporting them as merely "unmatched"
   * would send the reader after the wrong thing.
   */
  loadErrors?: readonly { file: string; message: string }[]
  /**
   * Packages found by scanning the workspace because nothing was configured
   * and the default root was empty.
   *
   * Reported rather than applied silently: a catalog that appeared out of
   * nowhere is a surprise, and the reader needs to know it came from a guess
   * they can pin with `atlas init`.
   */
  autoDetected?: readonly DetectedProject[]
}

/**
 * Detect a monorepo's packages, but ONLY when there is nothing else to scan.
 *
 * The guard is the whole design. Auto-detection that could fire on a project
 * which already works would silently change its catalog — new groups, new keys,
 * a reshuffled sidebar — on an upgrade nobody asked for. So it runs only when
 * the ordinary single-root scan finds ZERO components, which today produces
 * `no components found under ./src` and nothing else.
 *
 * That makes this purely additive: the only behaviour it can change is the
 * behaviour that was already a dead end.
 */
export function autoDetectProjects(
  cwd: string,
  dir: string,
  declared: readonly ProjectRoot[] | undefined,
  deps: {
    hasComponents?: (cwd: string, dir: string) => boolean
    detect?: typeof detectProjects
  } = {},
): DetectedProject[] {
  // An explicit list is the author's decision and is never second-guessed.
  if (declared && declared.length > 0) return []

  const hasComponents =
    deps.hasComponents ?? ((c: string, d: string) => listComponentFiles({ cwd: c, dir: d }).length > 0)
  if (hasComponents(cwd, dir)) return []

  return (deps.detect ?? detectProjects)(cwd, { dir })
}

/**
 * The `{ dir, project }` pairs to scan.
 *
 * `projects` in the config wins over `--dir`: a monorepo that has declared its
 * packages means it, and quietly scanning `src` instead would produce an empty
 * site with nothing to explain it.
 */
export function scanRoots(
  options: Pick<DiscoverOptions, 'dir'>,
  projects: readonly ProjectRoot[] | undefined,
): { dir: string; project?: string }[] {
  if (projects && projects.length > 0) {
    return projects.map((p) => ({ dir: p.dir, project: p.name }))
  }
  // `dir` left undefined rather than defaulted here — `discoverComponents`
  // owns that default, and restating it is how the two come to disagree.
  return [options.dir === undefined ? {} : { dir: options.dir }] as { dir: string }[]
}

/**
 * Discover a project's components, build the verified catalog, emit assets.
 *
 * Requests are closed from the first project module on (see
 * `../verify/requests`): importing a module runs its top-level code. The config
 * is one of them, so it loads with what the command line allows.
 */
export async function runScan(options: ScanOptions = {}): Promise<ScanResult> {
  const byConfig: SeenRequest[] = []
  const scope = { allowRequests: options.allowRequests, seen: byConfig, loadingConfig: true }
  const folders = [realFolder(options.cwd ?? '.')]
  const { result, unhandledErrors } = await countingUnhandled(folders, () =>
    whileVerifying(scope, () => scanProject(options, byConfig, folders)),
  )

  return unhandledErrors.length > 0 ? { ...result, unhandledErrors } : result
}

/** A folder as a stack names it. The config may name one that does not exist. */
function realFolder(path: string): string {
  return existsSync(path) ? realpathSync(path) : resolve(path)
}

async function scanProject(
  options: ScanOptions,
  byConfig: readonly SeenRequest[],
  /** Receives the folders that are scanned: see `countingUnhandled`. */
  folders: string[],
): Promise<ScanResult> {
  const cwd = options.cwd ?? '.'
  const mount = options.mount !== false
  // One module pipeline for both the components and the config, so a config
  // written in JSX compiles exactly the way the components it wraps do.
  // ONE package map for the whole scan, built BEFORE the loader because the
  // loader needs it: a config at the repo root importing the project's own
  // theme is not resolvable by ordinary node resolution (a package manager
  // links a workspace member only into packages that declare it, and the root
  // declares none of them). See `createModuleLoader`.
  //
  // It also feeds prop-type resolution, where a component importing its props
  // from a SIBLING package is the dominant monorepo shape.
  const packages = buildPackageMap(workspacePackageDirs(resolve(cwd)))
  // PROP TYPES resolve across the ENCLOSING workspace, not just the scanned
  // directory's own: `atlas dev packages/ui/components` scans from a package,
  // and a component whose props extend a sibling package's type came back
  // with no controls. Kept separate from `packages` on purpose — that map also
  // steers MODULE loading, and widening it would change which copy of a
  // dependency the loader picks.
  const workspaceRoot = enclosingWorkspaceRoot(resolve(cwd))
  const typePackages =
    workspaceRoot === resolve(cwd) ? packages : buildPackageMap([...workspacePackageDirs(workspaceRoot), ...workspacePackageDirs(resolve(cwd))])
  // The project's `resolve.alias`, read from its own vite config BEFORE the
  // loader exists — because the loader is what fails without it. A component
  // importing `~/components/…` does not load, which drops it from the catalog
  // silently, and in `atlas dev` puts an overlay over the whole workbench.
  //
  // Discovered first, config-declared aliases layered on below: the config is
  // itself loaded THROUGH this loader, so its own `alias` cannot be known yet.
  const discoveredAlias = await projectAlias(resolve(cwd))
  let loader: ModuleLoader | undefined = mount
    ? await createModuleLoader(resolve(cwd), packages, discoveredAlias.alias, discoveredAlias.compat)
    : undefined
  // The project's own config. ALWAYS loaded — not only when mounting.
  //
  // This used to be `loader ? await loadAtlasConfig(...) : { config: {} }`, on
  // the reasoning that a config is "only meaningful when scenarios are actually
  // mounted". That is true of `wrapper` and `theme` and false of everything
  // else: under `--no-mount` the config's `projects`, `title`, `pages` and
  // authored `scenarios` were all silently discarded, so a monorepo scan found
  // nothing and reported it as a project with no components. Without a module
  // loader `loadAtlasConfig` falls back to its runtime loader, which is exactly
  // the degradation that path already documents.
  let loaded = await loadAtlasConfig(cwd, loader)
  // A config that declares its OWN aliases has to reach the loader too, and
  // the loader that read the config was built before those were known. So the
  // loader is rebuilt — only when the config actually adds something, which is
  // the escape-hatch path, not the common one. The alternative (explicit
  // aliases apply to the workbench but not the scan) would mean `atlas dev`
  // renders a component that `atlas scan` cannot find.
  const explicitAlias = normalizeAlias(loaded.config.alias, resolve(cwd))
  const alias = mergeAlias(discoveredAlias.alias, explicitAlias)
  if (loader && explicitAlias.length > 0) {
    await loader.close()
    loader = await createModuleLoader(resolve(cwd), packages, alias, discoveredAlias.compat)
    // The config is RE-LOADED through the replacement. A module loader owns
    // its own module graph, so everything the first load returned — `wrapper`,
    // `theme`, authored `scenarios`, `projects`, presets — was instantiated in
    // the graph just closed, while the components now load into the new one.
    // Keeping the old config split every local module the two sides share (a
    // context a wrapper `provide()`s and a component `useContext()`s became two
    // different objects), so the provider never reached the components and the
    // scan reported 0 verified with nothing naming the cause (#3786). The
    // invariant: nothing loaded through a loader outlives that loader.
    loaded = await loadAtlasConfig(cwd, loader)
  }
  // Mount with the framework the COMPONENTS were compiled against — see
  // `loadRuntime`. Undefined means Atlas resolves its own, which is right only
  // when nothing else has loaded a copy.
  let runtimeFailure: string | undefined
  const runtime = loader
    ? await loadRuntime(loader, (message) => {
        runtimeFailure = message
      })
    : undefined
  // Atlas and the project holding different framework copies is not a reason to
  // mount anyway. Mounting still "succeeds" in that state — it just mounts
  // components compiled against one copy using another — so every check reports
  // on the mismatch instead of on the component. Measured on a real workspace,
  // that produced 2051 failing scenarios, none of which were about the code.
  //
  // `unverified` is the truthful answer here, and Atlas already models it as a
  // real state rather than a weak pass, so the honest move is to decline.
  const dualInstance = runtimeFailure !== undefined && isDualInstanceFailure(runtimeFailure)
  // The caught sentinel error already NAMES both module locations + versions —
  // extract them here so the re-report below doesn't drop the one fact that
  // makes the condition diagnosable (see `dualInstanceDetail`'s doc).
  const dualDetail = dualInstance ? dualInstanceDetail(runtimeFailure as string) : undefined
  // A project that cannot resolve the framework cannot mount anything, and the
  // raw loader error ("Failed to load url @pyreon/runtime-dom") names a symptom.
  const runtimeError =
    runtimeFailure !== undefined && !dualInstance ? missingRuntimeMessage(runtimeFailure) : undefined
  const canMount = mount && !dualInstance && runtimeError === undefined
  const allowRequests = options.allowRequests ?? loaded.config.allowRequests
  // Only when the ordinary root scan finds nothing — see `autoDetectProjects`.
  const autoDetected = autoDetectProjects(cwd, options.dir ?? 'src', loaded.config.projects)
  const effectiveProjects: readonly ProjectRoot[] | undefined =
    loaded.config.projects ?? (autoDetected.length > 0 ? autoDetected : undefined)
  const roots = scanRoots(options, effectiveProjects)
  // They may be outside of `cwd`.
  folders.push(...roots.map((root) => realFolder(resolve(cwd, root.dir ?? '.'))))
  let asset: AgentAsset | undefined
  // Files the rocketstyle pass could not LOAD. Collected rather than logged
  // per-file: one broken import upstream makes every file in a package throw,
  // and 67 identical lines is noise where one line naming the cause is a
  // finding. See `discoverRocketstyle`'s `onLoadError`.
  const rocketstyleLoadErrors: { file: string; message: string }[] = []
  const requests: SeenRequest[] = []
  const waitingModules = new Map<string, string>()
  try {
    return await whileVerifying({ allowRequests, seen: requests }, buildScan)
  } finally {
    // A middleware-mode Vite server holds a watcher and an optimizer; leaving
    // it open keeps the process alive after `atlas scan` has printed its
    // summary, which reads as a hang.
    await loader?.close()
  }

  async function buildScan(): Promise<ScanResult> {
    // Recorded by the focus filter below, read after the build. A closure
    // rather than a return value because `createAtlas` owns the pipeline and
    // the outcome is a CLI concern — the same shape `onAsset`/`onLoadError`
    // already use here.
    let focusError: string | undefined
    let focusNote: string | undefined
    const graph = await createAtlas({
      cwd,
      ...(options.only !== undefined
        ? {
            focus: (discovered: readonly ComponentIntelligence[]) => {
              const outcome = focusComponents(discovered, options.only!)
              if (outcome.kind === 'matched') {
                focusNote = outcome.note
                return outcome.components
              }
              focusError = outcome.message
              // Nothing verified, and `focusError` is what stops that reading
              // as a clean run. Returning the full set instead would verify the
              // whole catalog for someone who asked about one component.
              return []
            },
          }
        : {}),
      // The scan assembles the WHOLE pipeline itself — without this,
      // `createAtlas` appends the recommended bundle a SECOND time, including a
      // bare `mountPlugin()` whose default runtime reads Atlas's OWN (empty)
      // reactive graph. Every scenario then mounted twice, and the second
      // instance's all-zero leak reading overwrote the real one — a real leak
      // verified as `pass`. Exposed by the leak check; the double mount itself
      // was invisible while both instances produced identical verdicts.
      preset: 'none',
      plugins: [
        // ONE discovery plugin per root. A monorepo config (`projects`) fans
        // out; everything else is the single default root, unchanged.
        //
        // Several discovery plugins are safe here BECAUSE each stamps its
        // `project`, so the graph keys their components apart. Without that
        // stamp two roots exporting the same name would collapse in the graph's
        // map — which is exactly the bug this fans out to support.
        ...roots.map((root) =>
          fileDiscoveryPlugin({
            ...options,
            ...root,
            cwd,
            // Config `ignore` ADDS to the defaults rather than replacing them:
            // a project that wants to skip its generated output should not
            // have to restate `node_modules` to keep it skipped.
            ...(loaded.config.ignore
              ? { ignore: [...DEFAULT_IGNORE, ...loaded.config.ignore] }
              : {}),
            // Rocketstyle components are a call chain, not a typed function, so
            // the static scan cannot see them at all. Detecting them needs the
            // module loaded — the same loader the mount checks use.
            ...(typePackages.size > 0 ? { packages: typePackages } : {}),
            ...(loader
              ? {
                  rocketstyle: {
                    loader,
                    theme: loaded.config.theme,
                    onLoadError: (file: string, message: string, request?: string) => {
                      if (request) waitingModules.set(file, request)
                      else rocketstyleLoadErrors.push({ file, message })
                    },
                  },
                }
              : {}),
          }),
        ),
        // Between discovery and the recommended bundle: discovery is static, and
        // this is what turns a scanned name into a function the verify stage can
        // MOUNT. Without it every runtime check skips, which is honest but
        // useless — the harness would have no on-ramp.
        ...(loader ? [componentLoaderPlugin(loader)] : []),
        // BEFORE the generators: an authored scenario wins over a generated one
        // with the same id (the generators' dedup skips existing ids).
        ...(loaded.config.scenarios ? [authoredScenariosPlugin(loaded.config.scenarios)] : []),
        ...recommendedPlugins({
          mount: false,
          ...(loaded.config.matrix ? { matrix: loaded.config.matrix } : {}),
        }),
        // Appended AFTER the bundle so it can carry the project's wrapper. The
        // bundle's own entry is disabled above rather than duplicated.
        ...(canMount ? [mountPlugin({ ...loaded.config, allowRequests, ...(runtime ? { runtime } : {}) })] : []),
        // `--no-mount` is a choice, and the skipped checks say so rather than
        // reporting that no plugin claimed them.
        ...(mount ? [] : [mountDisabledPlugin()]),
        // Same gate and same wrapper as the mount check — a scenario that
        // cannot be mounted cannot be hydrated either, and one rendered
        // WITHOUT the project's providers would report a parity failure that is
        // really a missing theme.
        ...(canMount
          ? [ssrParityPlugin({ ...loaded.config, allowRequests, ...(runtime ? { runtime } : {}) })]
          : []),
        aiAssetsPlugin({
          onAsset: (a) => {
            asset = a
          },
        }),
      ],
    }).build()

    const scenarios = graph.scenarios()
    // Three states, not two. `verify.ok` means a check RAN and passed; a verdict
    // with `checked: 0` is unverified, which is neither a pass nor a failure —
    // still a real state while two of the five checks are stubs.
    const verified = scenarios.filter((s) => s.verify?.ok === true).length
    const failing = scenarios
      .filter((s) => s.verify && !s.verify.ok && s.verify.checked > 0)
      .map((s) => s.id)
    // Which files were LOOKED at and produced nothing. Computed from the same
    // roots discovery walked, minus the files that yielded a component — so it
    // is a difference, not a second opinion.
    const producing = new Set(
      graph
        .list()
        .map((c) => c.source)
        .filter((s): s is string => Boolean(s))
        .map((s) => resolve(cwd, s)),
    )
    const scanned = roots.flatMap((root) =>
      listComponentFiles({
        cwd,
        ...(root.dir !== undefined ? { dir: root.dir } : {}),
        // Same set the discovery pass used, or the unmatched-file report names
        // files that were deliberately skipped.
        ...(loaded.config.ignore ? { ignore: [...DEFAULT_IGNORE, ...loaded.config.ignore] } : {}),
      }).map((f) =>
        resolve(cwd, f),
      ),
    )
    const unmatched = findUnmatched(scanned, producing, {
      readSource: (file) => readFileSync(file, 'utf8'),
    }).map((entry) => ({ ...entry, file: relative(cwd, entry.file) }))

    // A scan that mounts nothing says nothing that a layer changes.
    const layerWarning = mount ? await otherLayersWarning(resolve(cwd), producing, discoveredAlias.compat) : undefined

    const result: ScanResult = {
      components: graph.size(),
      scenarios: scenarios.length,
      verified,
      failed: failing.length,
      failing,
      unverified: scenarios.length - verified - failing.length,
      guide: asset ? asset.guide : graph.toAgentGuide(),
      llms: asset ? asset.llms : graph.toLlmsText(),
      graph,
      ...(loaded.config.wrapper && loaded.path ? { configPath: loaded.path } : {}),
      ...(loaded.config.presets ? { presets: loaded.config.presets } : {}),
      ...(loaded.config.title ? { title: loaded.config.title } : {}),
      ...(loaded.config.pages ? { pages: loaded.config.pages } : {}),
      ...(loaded.config.parts ? { parts: loaded.config.parts } : {}),
      ...(effectiveProjects ? { projects: effectiveProjects } : {}),
      ...(autoDetected.length > 0 ? { autoDetected } : {}),
      ...(loaded.error ? { configError: loaded.error } : {}),
      ...(loaded.path ? { configFound: loaded.path } : {}),
      ...(dualInstance ? { dualInstance: true } : {}),
      // Also from the components themselves: when Atlas can resolve its own
      // framework copy, the loader succeeds and the project's missing install
      // only surfaces as each component failing to import
      // `@pyreon/core/jsx-dev-runtime`.
      ...((): { runtimeError?: string } => {
        const message =
          runtimeError ??
          graph
            .list()
            .map((c) => (c.loadError ? missingRuntimeMessage(c.loadError) : undefined))
            .find((m) => m !== undefined)

        return message ? { runtimeError: message } : {}
      })(),
      ...frameworkWarningsOf(scenarios),
      ...suppressedRequestsOf(
        scenarios.map(({ id, verify }) => ({ id, checks: verify ? CHECK_KEYS.map((key) => verify[key]) : [] })),
        requests,
        byConfig,
      ),
      ...(waitingModules.size > 0
        ? { waitingModules: [...waitingModules].map(([file, request]) => ({ file, request })) }
        : {}),
      ...(allowRequests !== undefined ? { allowRequests } : {}),
      ...(dualDetail ? { dualInstanceDetail: dualDetail } : {}),
      ...(unmatched.length > 0 ? { unmatched } : {}),
      ...(rocketstyleLoadErrors.length > 0 ? { loadErrors: rocketstyleLoadErrors } : {}),
      ...(focusError ? { focusError } : {}),
      ...(focusNote ? { focusNote } : {}),
      ...(alias.length > 0 ? { alias } : {}),
      ...(discoveredAlias.warning ? { aliasWarning: discoveredAlias.warning } : {}),
      ...(layerWarning ? { layerWarning } : {}),
    }

    if (options.write !== false && graph.size() > 0) {
      const outDir = join(cwd, options.out ?? '.')
      result.catalogPath = join(outDir, 'atlas-catalog.json')
      result.guidePath = join(outDir, 'atlas-agent-guide.md')
      // Atomic per file: the two files are consumed as a coherent set (the MCP
      // tools read both), and a plain write exposes a half-written window.
      writeAtomic(result.catalogPath, JSON.stringify(graph.toJSON(), catalogReplacer, 2))
      writeAtomic(result.guidePath, result.guide)
    }

    return result
  }
}

/**
 * Compare a run against the COMMITTED catalog and report the delta.
 *
 * The baseline is `atlas-catalog.json` itself rather than a second file: the
 * catalog is already the record of what was verified, and a parallel baseline
 * would be one more artifact to keep in sync — with the two disagreeing as the
 * failure mode.
 *
 * Returns the exit code, and the checks the baseline already failed (so the
 * caller exits on new failures only — see `newFailures`). A MISSING or
 * unreadable baseline is exit 0 with a note: nothing to compare is not a
 * regression, and making the first `--check` run red for everybody is how a
 * ratchet gets disabled on day one. It has no failures to inherit, either.
 */
function reportRatchet(
  catalogPath: string,
  current: readonly Scenario[],
  options: { scope?: ReadonlySet<string>; say?: (text: string) => void } = {},
): { code: number; baselineFailing: ReadonlySet<string> } {
  const none = { code: 0, baselineFailing: new Set<string>() }
  const say = options.say ?? out
  let raw: unknown
  try {
    raw = JSON.parse(readFileSync(catalogPath, 'utf8'))
  } catch {
    problem('info', `no readable baseline at ${catalogPath} — nothing to compare against.`, 'run `atlas scan` and commit the catalog to enable --check')
    return none
  }
  const baseline = readBaselineScenarios(raw)
  if (!baseline) {
    problem('warning', `${catalogPath} is not a readable catalog — skipping the comparison.`, 'regenerate it with `atlas scan`')
    return none
  }
  // A scoped run (`atlas verify Card --check`) holds one component, so it is
  // compared against that component's slice of the baseline. Against the
  // whole catalog, every OTHER component read as "no longer present" — a
  // regression — and the command failed on any catalog of two or more.
  const scoped = options.scope ? baseline.filter((s) => options.scope?.has(s.component)) : baseline
  const requestsWereOpen = (raw as Partial<CatalogGraphData>).closesRequests !== true
  const diff = diffVerdicts(scoped, current, { requestsWereOpen })
  const t = termFor(say === err ? 'stderr' : 'stdout')
  say(`\n${ratchetLines(t, summarizeDiff(diff), formatDiff(diff), diff.regressed).join('\n')}\n`)
  // Only a REGRESSION is a red exit. An improvement is information, and an
  // unchanged run is the common case — neither should fail a build.
  return { code: diff.regressed ? 1 : 0, baselineFailing: failingChecks(scoped) }
}

/** Under `--check`, the failures inherited from the baseline are named, not counted. */
function noteInherited(total: number, fresh: number): void {
  const inherited = total - fresh
  if (inherited > 0) {
    problem('info', `${plural(inherited, 'failing scenario')} already failed the same check in the committed catalog — not a regression, so --check does not fail on ${inherited === 1 ? 'it' : 'them'}.`)
  }
}

/** Group `framework-warning` findings by message, for the scan summary. */
export function frameworkWarningsOf(
  scenarios: readonly Scenario[],
): { frameworkWarnings?: { message: string; scenarios: string[] }[] } {
  const byMessage = new Map<string, Set<string>>()
  for (const scenario of scenarios) {
    const verdict = scenario.verify
    if (!verdict) continue
    for (const check of Object.values(verdict)) {
      if (typeof check !== 'object' || check === null) continue
      for (const f of (check as { findings?: readonly { code: string; message: string }[] }).findings ?? []) {
        if (f.code !== 'framework-warning') continue
        let ids = byMessage.get(f.message)
        if (!ids) {
          ids = new Set()
          byMessage.set(f.message, ids)
        }
        ids.add(scenario.id)
      }
    }
  }
  if (byMessage.size === 0) return {}

  return {
    frameworkWarnings: [...byMessage].map(([message, ids]) => ({ message, scenarios: [...ids].sort() })),
  }
}

/** One line per distinct warning, naming the first few scenarios that raised it. */
export function formatFrameworkWarnings(
  warnings: readonly { message: string; scenarios: readonly string[] }[],
): string[] {
  const lines = [`atlas: ${warnings.length} framework warning(s) during mount — they point at real defects:`]
  for (const w of warnings) {
    const shown = w.scenarios.slice(0, 3).join(', ')
    const more = w.scenarios.length > 3 ? ` +${w.scenarios.length - 3} more` : ''
    lines.push(`  ▲ ${w.message}`, `    in ${shown}${more}`)
  }

  return lines
}

/** On stderr: `--json` keeps stdout to one document. */
function reportSuppressedRequests({
  suppressedRequests = [],
  waitingModules = [],
}: Pick<ScanResult, 'suppressedRequests' | 'waitingModules'>): void {
  if ('Bun' in globalThis) {
    problem('info', 'this ran under Bun: requests made with its own object (`Bun.fetch`, `Bun.sql`, …) are neither closed nor listed.')
  }
  if (suppressedRequests.length > 0) {
    err(`${noticeLines(termFor('stderr'), formatSuppressedRequests(suppressedRequests)).join('\n')}\n`)
  }
  for (const { file, request } of waitingModules) {
    problem('warning', `${file} was not loaded, so nothing in it was checked: it waits for ${request} while it loads, and Atlas closed that request.`, loadRequestFix(request))
  }
}

/** What became of the screenshots: a scenario that was not compared is never counted as unchanged. */
function formatSnapshotTally(
  summary: Pick<
    BrowserVerifySummary,
    'snapshotsCompared' | 'snapshotsRecorded' | 'snapshotsMissing' | 'snapshotsFailed'
  >,
): string {
  const { snapshotsCompared, snapshotsRecorded, snapshotsMissing, snapshotsFailed } = summary
  const parts = [`${snapshotsCompared} screenshot(s) compared`, `${snapshotsFailed} visual diff(s)`]
  if (snapshotsRecorded > 0) parts.push(`${snapshotsRecorded} baseline(s) recorded`)
  if (snapshotsMissing.length > 0) {
    const shown = snapshotsMissing.slice(0, 5).join(', ')
    const more = snapshotsMissing.length > 5 ? ` +${snapshotsMissing.length - 5} more` : ''
    parts.push(`${snapshotsMissing.length} NOT compared, no baseline stored (${shown}${more})`)
  }

  return parts.join(', ')
}

/** Write via tmp-then-rename — a reader sees the old file or the whole new one. */
function writeAtomic(path: string, content: string): void {
  const tmp = `${path}.tmp.${process.pid}`
  writeFileSync(tmp, content)
  try {
    renameSync(tmp, path)
  } catch (error) {
    try {
      unlinkSync(tmp)
    } catch {
      // best-effort cleanup; the rename error is the one worth reporting
    }
    throw error
  }
}

/**
 * How many failing scenarios a whole-catalog scan prints in full.
 *
 * One broken provider fails every scenario in the catalog, and a thousand
 * identical rows bury the summary that explains them. `atlas verify <Component>`
 * is the un-capped view of any one component.
 */
const FAILURE_PRINT_LIMIT = 20

const HELP = `atlas — component workshop + catalog for the Pyreon ecosystem

Usage: atlas <command> [dir] [options]
  [dir] is the project directory (default: the current one). Options take a
  value as "--out x" or "--out=x". Unknown options are an error.

  atlas init [dir]    detect this workspace's packages and write pyreon.config.ts —
                      the ONLY file you write; components, controls and
                      scenarios are derived from source, so there are no
                      story files to create or keep in sync
    --force           overwrite an existing config
    --dry-run         print it instead of writing it
    --title <text>    site title (default: the root package name)
  atlas check <Component> [json]
                      validate a proposed usage against the derived contract —
                      catches the value that renders silently wrong
                      (state="primry"). Exits non-zero on findings, so it
                      works in a hook or a CI step
    --cwd <dir>       the project directory (default: the current one)
  atlas dev [dir]     start the workbench against <dir>'s real components —
                      catalog derived from source, no stories to write
    --port <n>        port (default 5210, or the next free one)
    --dir <path>      source directory to scan (default src)
  atlas scan [dir]    discover components under <dir>/src, build a verified
                      catalog, and write atlas-catalog.json + atlas-agent-guide.md;
                      exits non-zero when any scenario FAILS a check
    --no-mount        purely static scan — never imports (= executes) the
                      project's components; runtime checks report skip.
                      pyreon.config.ts is still loaded
    --json            machine-readable summary on stdout (narration → stderr)
    --no-write        don't write atlas-catalog.json / atlas-agent-guide.md
    --dir <path>      source directory to scan (default src)
    --allow-requests <origins>
                      components may send requests there while they are
                      verified: a comma-separated list of origins, or "all".
                      By default none is sent and the component sees a lost
                      connection. Also for verify and verify-browser
    --check           RATCHET: compare against the committed atlas-catalog.json
                      instead of rewriting it, and exit non-zero on a
                      REGRESSION. A check that stopped RUNNING counts as one —
                      losing coverage makes the counts improve, which is the
                      one way to "fix" a red catalog that must never read as
                      green
  atlas build [dir]   compile the workbench into a STATIC, deployable site —
                      the same catalog atlas dev serves, with the node-only
                      answers (source, Reactivity Lens) baked in as data
    --out <dir>       output directory (default atlas-dist). It is emptied
                      first, so it must be new, empty, or a previous build
    --dir <path>      source directory to scan (default src)
    --title <text>    site title (wins over atlas.config.ts's \`title\`)
    --base <path>     ABSOLUTE public base path for a subdirectory deploy,
                      e.g. --base /my-repo/ for GitHub Pages
  atlas verify [Component] [--cwd <dir>]
                      re-check ONE component and report WHICH check failed and
                      why — the fast write → verify → fix loop. Only the match
                      is mounted, exercised and hydrated, so this is a question
                      about one component rather than a whole-catalog scan.
                      Omit the name to report every component. Exits non-zero
                      on any failing check, or on a name that matched nothing
    --json            machine-readable report (for agents and CI)
    --check           RATCHET: also report what MOVED since the committed
                      catalog, and exit non-zero on a regression
    --cwd <dir>       the project directory (default: the current one)
    --no-mount        static checks only, as for scan
  atlas verify-browser [dir]
                      run the browser half of verification in real Chromium —
                      reactive coverage measured on the client build, an
                      axe-core accessibility run on each scenario's preview,
                      and a per-scenario visual snapshot vs ./atlas-snapshots.
                      Needs playwright-core (optional peer). Merges verdicts
                      into atlas-catalog.json; exits non-zero on visual diffs,
                      when no scenario has a stored baseline to compare with,
                      and when there is no scenario at all. A single missing
                      baseline is reported, not compared
    --update-snapshots  record the current render of every scenario as its
                      baseline, instead of comparing
    --no-snapshots    take no screenshots (coverage and axe-core only)
    --max-diff-pixels <n>
                      how many pixels of a screenshot may differ from its
                      baseline (default 0)
    --no-axe          skip the axe-core accessibility run (the a11y verdict
                      then stays the scan's static name check)
    --axe-min-impact <minor|moderate|serious|critical>
                      ignore axe violations below this impact (default minor)
    --settle-ms <ms>  capture only after the preview has been unchanged (DOM,
                      geometry, canvas pixels) for this long (default 300)
    --settle-timeout <ms>
                      hard cap on that wait (default 5000); a preview still
                      changing then FAILS its snapshot (capture-unsettled)
                      instead of recording an arbitrary frame
  atlas --help        show this help (also: atlas <command> --help)
  atlas --version     print the installed version
`

function out(text: string): void {
  process.stdout.write(text)
}

/**
 * The dual-instance refusal notice, with the two resolved copies named.
 *
 * The locations are the actionable half of this message — without them "align
 * the versions" sends the reader into node_modules archaeology for paths the
 * caught sentinel error already carried (upstream-reported: a manifest revert
 * and a --force reinstall before finding the second copy). `detail` is the
 * sentinel's own `A:`/`B:` lines (see `dualInstanceDetail`); absent, the
 * summary stands alone.
 */
export function formatDualInstanceNotice(detail: string | undefined): string {
  const where = detail
    ? `  The two copies:\n${detail
        .split('\n')
        .map((line) => `    ${line}`)
        .join('\n')}\n`
    : ''

  return (
    `atlas: Atlas and this project hold DIFFERENT copies of the Pyreon framework, ` +
    `so nothing was mounted — every scenario is reported as unverified.\n` +
    where +
    `  Mounting across two copies would produce verdicts about the mismatch ` +
    `rather than about your components, which is worse than no verdict.\n` +
    `  Align the versions (Atlas ships in the same release group as the framework) ` +
    `and re-run to get real verify results.\n`
  )
}

function err(text: string): void {
  process.stderr.write(text)
}

/**
 * A problem on stderr in the shared theme (rule 4): `✗ atlas · message`
 * (or `!` / `ℹ` by severity), then `fix:` when there is one.
 */
function problem(severity: 'error' | 'warning' | 'info', message: string, fix?: string): void {
  const t = termFor('stderr')
  err(`${finding(t, { severity, source: 'atlas', message: message.replace(/^atlas: /, ''), fix }, { indent: 0, width: t.width }).join('\n')}\n`)
}

/**
 * Read `--flag=value` or `--flag value`.
 *
 * Both forms, because both are typed by real people and supporting only one
 * means the other silently becomes a positional argument — `atlas build --out
 * docs` would have taken `docs` as the project directory and written the site
 * to the default location, with nothing to indicate the flag was ignored.
 *
 * Reading the value here is only HALF of that, which is worth stating because
 * the half looked like the whole: the positional finder is a separate pass, and
 * it went on claiming `docs` as the directory as well. See `positionalDir`.
 */
export function flagValue(args: readonly string[], flag: string): string | undefined {
  const inline = args.find((a) => a.startsWith(`${flag}=`))
  if (inline) return inline.slice(flag.length + 1)
  const index = args.indexOf(flag)
  if (index === -1) return undefined
  const next = args[index + 1]
  // A following flag means the value is missing; treating it as the value would
  // set `--out` to `--title`.
  return next && !next.startsWith('-') ? next : undefined
}

/**
 * Flags that take a VALUE as the next argument.
 *
 * Needed by `positional` below, which otherwise cannot tell `--out dist` (a
 * flag and its value) from `dist` (the directory to scan).
 */
const VALUE_FLAGS = new Set([
  '--allow-requests',
  '--axe-min-impact',
  '--settle-ms',
  '--settle-timeout',
  '--max-diff-pixels',
  '--out',
  '--title',
  '--base',
  '--dir',
  '--port',
  // `--cwd` was missing, and every command that reads a positional alongside it
  // took the PATH as that positional: `atlas check Button --cwd ./ui` parsed
  // `./ui` as the component's args JSON and reported "could not parse the args"
  // for a command line that is entirely correct.
  '--cwd',
])

/**
 * The first positional argument — the directory — skipping flag VALUES.
 *
 * `rest.find((a) => !a.startsWith('-'))` looks right and is wrong: in
 * `atlas build --out dist/atlas` the first non-dash argument is `dist/atlas`,
 * the value of `--out`, so the build scanned its own output directory and
 * reported `no components found under dist/atlas/src` — for a completely
 * ordinary invocation, with nothing in the message pointing at the real cause.
 *
 * All five commands shared the line, so all five shared the bug.
 */
export function positionalArgs(args: readonly string[]): string[] {
  const positional: string[] = []
  for (let i = 0; i < args.length; i++) {
    const arg = args[i]
    if (arg === undefined) continue
    if (arg.startsWith('-')) {
      // `--out=dist` carries its value inline; only the spaced form consumes
      // the NEXT argument.
      if (VALUE_FLAGS.has(arg)) i++
      continue
    }
    positional.push(arg)
  }

  return positional
}

export function positionalDir(args: readonly string[]): string | undefined {
  return positionalArgs(args)[0]
}

/**
 * Every flag each command accepts. Anything else is an error.
 *
 * Unknown flags used to be ignored, so `atlas scan --json` silently printed
 * text and `atlas build --outt x` built into the default location and then
 * complained about a `--dir` the user never passed. A flag that is quietly
 * dropped is worse than one that is rejected.
 */
const COMMAND_FLAGS: Record<string, { flags: readonly string[]; positionals: number }> = {
  init: { flags: ['--force', '--dry-run', '--title'], positionals: 1 },
  check: { flags: ['--cwd'], positionals: 2 },
  dev: { flags: ['--port', '--dir'], positionals: 1 },
  scan: { flags: ['--no-mount', '--no-write', '--check', '--json', '--dir', '--allow-requests'], positionals: 1 },
  build: { flags: ['--out', '--title', '--base', '--dir'], positionals: 1 },
  verify: { flags: ['--json', '--check', '--cwd', '--no-mount', '--allow-requests'], positionals: 1 },
  'verify-browser': {
    flags: [
      '--update-snapshots',
      '--no-snapshots',
      '--no-axe',
      '--axe-min-impact',
      '--settle-ms',
      '--settle-timeout',
      '--max-diff-pixels',
      '--allow-requests',
    ],
    positionals: 1,
  },
}

/** Reject unknown flags, missing values and surplus arguments, before any work. */
export function validateArgs(cmd: string, args: readonly string[]): string | undefined {
  const spec = COMMAND_FLAGS[cmd]
  if (!spec) return undefined
  for (let i = 0; i < args.length; i++) {
    const arg = args[i] as string
    if (!arg.startsWith('-')) continue
    const name = arg.includes('=') ? arg.slice(0, arg.indexOf('=')) : arg
    if (!spec.flags.includes(name)) {
      const guess = suggestNames(spec.flags, name, 1)[0]
      return `unknown option ${name} for \`atlas ${cmd}\`.${guess ? ` Did you mean ${guess}?` : ''}`
    }
    if (VALUE_FLAGS.has(name)) {
      if (arg.includes('=')) {
        if (arg.slice(name.length + 1) === '') return `${name} needs a value.`
      } else {
        const next = args[i + 1]
        if (next === undefined || next.startsWith('-')) return `${name} needs a value.`
        i++
      }
    } else if (arg.includes('=')) {
      return `${name} does not take a value.`
    }
  }
  const positional = positionalArgs(args)
  if (positional.length > spec.positionals) {
    const extra = positional.slice(spec.positionals)
    const hint = cmd === 'verify' ? ' The project directory is given with --cwd <dir>.' : ''
    return `unexpected argument ${extra.map((e) => `"${e}"`).join(', ')}.${hint}`
  }

  return undefined
}

/**
 * The source file of each scenario's component, relative to the cwd, for the
 * failure findings' `↳` line. Absent when discovery did not record one.
 */
function sourceOf(graph: CatalogGraph, projectDir: string): (scenarioId: string) => string | undefined {
  const byScenario = new Map<string, string>()
  const base = resolve(projectDir)
  for (const c of graph.list()) {
    if (c.source === undefined) continue
    const rel = relative(process.cwd(), resolve(base, c.source)) || c.source
    for (const sc of c.scenarios) byScenario.set(sc.id, rel)
  }

  return (id) => byScenario.get(id)
}

/** `--allow-requests <origin,origin>` or `--allow-requests all`, as the setting it stands for. */
function allowRequestsFlag(args: readonly string[]): { allowRequests?: AllowRequests; invalid?: string } {
  const raw = flagValue(args, '--allow-requests')
  if (raw === undefined) return {}
  if (raw === 'all') return { allowRequests: true }
  const origins = raw.split(',').map((origin) => origin.trim())
  const invalid = validateAllowRequests(origins)

  return invalid ? { invalid } : { allowRequests: origins }
}

/** `{ key: value }` only when set — `exactOptionalPropertyTypes` rejects `undefined`. */
function optional<K extends string, V>(key: K, value: V | undefined): Record<K, V> | object {
  return value === undefined ? {} : ({ [key]: value } as Record<K, V>)
}

/** Parse argv + run a command. Returns the process exit code. */
export async function runCli(argv: readonly string[]): Promise<number> {
  const [cmd, ...rest] = argv

  if (!cmd || cmd === '--help' || cmd === '-h' || cmd === 'help') {
    out(HELP)
    return 0
  }
  if (cmd === '--version' || cmd === '-v' || cmd === 'version') {
    out(`${atlasVersion}\n`)
    return 0
  }
  // `atlas scan --help` used to RUN a scan.
  if (rest.includes('--help') || rest.includes('-h')) {
    out(HELP)
    return 0
  }
  const argError = validateArgs(cmd, rest)
  if (argError) {
    problem('error', argError, 'run `atlas --help` for usage')
    return 1
  }
  const allowed = allowRequestsFlag(rest)
  if (allowed.invalid) {
    problem('error', `--allow-requests: ${allowed.invalid}`, 'or "all" to allow every request')
    return 1
  }
  endWithScan(cmd === 'scan' || cmd === 'verify')

  if (cmd === 'scan') {
    const started = performance.now()
    // `--check` compares against the COMMITTED catalog and does not rewrite it:
    // a ratchet that overwrites its own baseline compares a run to itself and
    // can never report a regression again.
    const ratchet = rest.includes('--check')
    const dir = positionalDir(rest)
    // Importing a project's modules runs its top-level code — a decision the
    // loader's own docs assign to the user, so the CLI has to actually offer
    // it. `--no-mount` keeps the scan purely static.
    const mount = !rest.includes('--no-mount')
    // `--check` must NOT write: a ratchet that overwrites its own baseline
    // compares a run against itself and can never report a regression again.
    const scanDir = flagValue(rest, '--dir')
    const json = rest.includes('--json')
    // Under --json, stdout carries only the document; narration goes to stderr.
    const say = json ? err : out
    const st = termFor(json ? 'stderr' : 'stdout')
    const et = termFor('stderr')
    // Rule 1: the first line says what ran, before the scan's own notices.
    say(
      `${commandHeader(st, 'atlas scan', [
        dir ?? '.',
        ...(scanDir ? [`--dir ${scanDir}`] : []),
        ...(mount ? [] : ['static (--no-mount)']),
        ...(ratchet ? ['ratchet (--check)'] : []),
      ])}\n`,
    )
    const result = await runScan({
      cwd: dir ?? '.',
      ...optional('dir', scanDir),
      mount,
      ...optional('allowRequests', allowed.allowRequests),
      ...(ratchet || rest.includes('--no-write') ? { write: false } : {}),
    })
    // Before the summary: a config that was found and could not be used
    // explains most of what follows (no groups, no title, no projects), and
    // reading it after the counts is reading it too late.
    if (result.configError) problem('error', result.configError)
    if (result.aliasWarning) problem('warning', result.aliasWarning)
    if (result.layerWarning) problem('warning', result.layerWarning)
    if (result.runtimeError) err(`${result.runtimeError}\n`)
    if (result.frameworkWarnings) err(`${noticeLines(et, formatFrameworkWarnings(result.frameworkWarnings)).join('\n')}\n`)
    reportSuppressedRequests(result)
    // Before the summary, for the same reason: it explains why every scenario
    // below says `unverified`, and reading that after the counts is too late.
    if (result.dualInstance) {
      err(`${noticeLines(et, formatDualInstanceNotice(result.dualInstanceDetail).trimEnd().split('\n')).join('\n')}\n`)
    }
    // A catalog that appeared without any configuration is a surprise unless it
    // says where it came from — and the reader's next question is always "can I
    // change that list?", which `atlas init` answers by writing it down.
    if (result.autoDetected && result.autoDetected.length > 0) {
      // Three states reach here, and "no atlas.config.ts" is true of exactly
      // one of them. It used to be printed for all three: a project whose
      // config had just failed was told it had no config (contradicting the
      // error one line above) and sent off to write a file it already wrote,
      // and a project whose config loaded fine but simply lists no `projects`
      // was told the same. Auto-detection is what fills the gap in every case;
      // WHY the gap exists is what changes the reader's next move.
      const lead = result.configError
        ? `atlas: falling back to auto-detection because the config above did not load`
        : result.configFound
          ? `atlas: your config sets no \`projects\``
          : `atlas: no atlas.config.ts`
      const next = result.configError
        ? `  Fix the config to get your theme, wrapper and groups back.\n`
        : `  Run \`atlas init\` to write that list down and edit it.\n`
      const notice =
        `${lead} — detected ${result.autoDetected.length} workspace package(s): ` +
        `${result.autoDetected.map((p) => p.name).join(', ')}.\n${next}`
      err(`${noticeLines(et, notice.trimEnd().split('\n')).join('\n')}\n`)
    }
    if (result.components === 0) {
      problem('error', `no components found under ${join(dir ?? '.', scanDir ?? 'src')}`, 'point it at your components: atlas scan <dir> or --dir <path>')
      return 1
    }
    // Reports what was actually established — WHICH check, not how many: six
    // checks run per scenario, and the one that failed is the whole content of
    // the message. Without the `checks` row, answering it meant opening the
    // catalog JSON and walking it by hand.
    const report = buildVerifyReport(result.graph.scenarios())
    say('\n')
    for (const line of summaryLines(st, {
      components: result.components,
      report,
      wrote: result.catalogPath ? [result.catalogPath, result.guidePath ?? ''].filter(Boolean) : [],
    })) {
      say(`${line}\n`)
    }
    // What the scan LOOKED at and could not catalogue. Not a failure — a
    // provider or a schema belongs in that list too — but a component you
    // expected and cannot find will be in it, and without this the only
    // evidence of a discovery gap is a number that is quietly too small.
    // BEFORE the unmatched list: a file that threw is reported there too (as
    // "a chained/member call … needs `theme`"), and that reading sends the
    // reader to their config when the real cause is an import that does not
    // resolve. The load error is the actionable one, so it goes first.
    if (result.loadErrors && result.loadErrors.length > 0) {
      // Split by KIND, not just grouped by message. A `virtual:` id is a module
      // a build plugin synthesises — the import is correct and only
      // unresolvable because Atlas does not run that plugin — so the old
      // blanket "fix the import and re-run" was wrong advice, printed on every
      // scan of every zero app. See `classifyLoadErrors`.
      const groups = classifyLoadErrors(result.loadErrors)
      for (const block of [formatBrokenImports(groups), formatPluginVirtuals(groups)]) {
        if (block.length > 0) err(`\n${noticeLines(et, block).join('\n')}\n`)
      }
    }
    if (result.unmatched && result.unmatched.length > 0) {
      err(`\n${noticeLines(et, formatUnmatched(result.unmatched)).join('\n')}\n`)
    }
    // Components whose own module failed to load were catalogued from source
    // but never checked. Exiting 0 for them read as "all good" for a file with
    // a syntax error.
    const cwdAbs = resolve(dir ?? '.')
    const loadFailed = new Set((result.loadErrors ?? []).map((e) => resolve(cwdAbs, e.file)))
    const brokenComponents = result.graph
      .list()
      .filter((c) => c.source !== undefined && loadFailed.has(resolve(cwdAbs, c.source)))
      .map((c) => c.name)
    const verdictOf = (extra: { failedToLoad?: number; regressed?: boolean }) => {
      say(
        `\n${verdictLine(st, {
          failed: result.failed,
          verified: result.verified,
          unverified: result.unverified,
          components: result.components,
          unhandledErrors: result.unhandledErrors?.length,
          ...extra,
          elapsedMs: performance.now() - started,
        })}\n`,
      )
    }
    const emitJson = (code: number): number => {
      if (json) {
        out(
          `${JSON.stringify(
            {
              ok: code === 0,
              components: result.components,
              ...report,
              ...(brokenComponents.length > 0 ? { failedToLoad: brokenComponents } : {}),
              ...(result.catalogPath ? { catalogPath: result.catalogPath, guidePath: result.guidePath } : {}),
              ...(result.configError ? { configError: result.configError } : {}),
              ...(result.unhandledErrors ? { unhandledErrors: result.unhandledErrors } : {}),
            },
            null,
            2,
          )}\n`,
        )
      }

      return code
    }
    // Under --check only the failures the baseline did not already have count.
    let counted = report.failures
    if (ratchet) {
      // Reported BEFORE the absolute failures below: a reader running --check
      // is asking "did I change anything", and the answer has to lead.
      const { code, baselineFailing } = reportRatchet(join(dir ?? '.', 'atlas-catalog.json'), result.graph.scenarios(), {
        ...(json ? { say: err } : {}),
      })
      if (code !== 0) {
        verdictOf({ regressed: true })
        return emitJson(code)
      }
      counted = newFailures(report.failures, baselineFailing)
      noteInherited(report.failures.length, counted.length)
    }
    if (brokenComponents.length > 0) {
      problem(
        'error',
        `${brokenComponents.length} component(s) could not be loaded, so none of their checks ran: ${brokenComponents.join(', ')}.`,
        'fix the error reported above and re-run',
      )
      verdictOf({ failedToLoad: brokenComponents.length })
      return emitJson(1)
    }
    if (counted.length > 0) {
      // A red scan is a red exit — otherwise wiring `atlas scan` into CI gates
      // nothing. The FINDINGS make the failure actionable without opening the
      // JSON; a bare id list named the scenario and withheld the diagnosis.
      //
      // Capped, because a systemic failure produces one row per scenario and a
      // thousand of them buries the summary that explains them. The cap reports
      // itself — a silently truncated list reads as a complete one.
      err('\n')
      for (const line of failureLines(et, counted, { limit: FAILURE_PRINT_LIMIT, sourceOf: sourceOf(result.graph, dir ?? '.') })) {
        err(`${line}\n`)
      }
      err(`  ${et.dim('Run')} atlas verify <Component> ${et.dim('to re-check one component on its own.')}\n`)
      verdictOf({})

      return emitJson(1)
    }
    verdictOf({})

    return emitJson(0)
  }

  if (cmd === 'verify') {
    // `atlas verify Button` — the write → verify → fix loop.
    //
    // Positional component + `--cwd`, matching `atlas check`, which is the
    // closest sibling: both answer a question about ONE named component.
    const started = performance.now()
    const positional = positionalArgs(rest)
    const [name] = positional
    const json = rest.includes('--json')
    const t = termFor('stdout')
    const et = termFor('stderr')
    const result = await runScan({
      cwd: flagValue(rest, '--cwd') ?? '.',
      mount: !rest.includes('--no-mount'),
      ...optional('allowRequests', allowed.allowRequests),
      ...(name !== undefined ? { only: name } : {}),
      // NEVER writes. A scoped run holds one component, and writing that as
      // `atlas-catalog.json` would replace the whole catalog with a
      // one-component view — silently breaking the agent guide, the MCP tools
      // and `atlas check` for every other component until the next full scan.
      write: false,
    })
    if (result.aliasWarning) problem('warning', result.aliasWarning)
    if (result.layerWarning) problem('warning', result.layerWarning)

    // A name that matched nothing is the failure this command most has to get
    // right: the counts for "your typo matched no components" and "everything
    // passed" are identical, and the wrong one is green.
    if (result.focusError) {
      if (json) out(`${JSON.stringify({ ok: false, error: result.focusError }, null, 2)}\n`)
      else problem('error', result.focusError)

      return 1
    }

    reportSuppressedRequests(result)
    const report = buildVerifyReport(result.graph.scenarios())
    // Under --json the document is written by `finish`, once the exit code is
    // known, so `ok` agrees with it (under --check, inherited failures exit 0).
    if (!json) {
      // Rule 1: what ran first; the verdict comes last, after the ratchet.
      out(
        `${commandHeader(t, `atlas verify${name ? ` ${name}` : ''}`, [
          plural(result.components, 'component'),
          plural(report.scenarios, 'scenario'),
          ...(rest.includes('--no-mount') ? ['static (--no-mount)'] : []),
        ])}\n`,
      )
      if (result.focusNote) problem('info', result.focusNote)
      out('\n')
      for (const line of summaryLines(t, { report })) out(`${line}\n`)
      // UNCAPPED, unlike the whole-catalog scan: this is a question about one
      // component, and truncating its answer would defeat the command.
      if (report.failures.length > 0) {
        err('\n')
        for (const line of failureLines(et, report.failures, { sourceOf: sourceOf(result.graph, flagValue(rest, '--cwd') ?? '.') })) {
          err(`${line}\n`)
        }
      }
    }
    const finish = (code: number, regressed = false): number => {
      if (json) {
        out(
          `${JSON.stringify(
            {
              ok: code === 0,
              component: name ?? null,
              ...(result.focusNote ? { note: result.focusNote } : {}),
              ...report,
              ...(result.unhandledErrors ? { unhandledErrors: result.unhandledErrors } : {}),
            },
            null,
            2,
          )}\n`,
        )
      } else {
        out(
          `\n${verdictLine(t, {
            failed: report.failed,
            verified: report.verified,
            unverified: report.unverified,
            unhandledErrors: result.unhandledErrors?.length,
            regressed,
            nothingVerifiedFails: true,
            elapsedMs: performance.now() - started,
          })}\n`,
        )
      }

      return code
    }

    // The ratchet, scoped to the same component. Reported before the absolute
    // verdict for the same reason as `scan --check`: "did I help" is the
    // question, and the answer must lead.
    // Under --json the comparison still runs and still sets the exit code; its
    // narration goes to stderr so stdout stays one JSON document. It used to be
    // skipped entirely, so `--check --json` silently never ratcheted.
    if (rest.includes('--check')) {
      const { code, baselineFailing } = reportRatchet(
        join(flagValue(rest, '--cwd') ?? '.', 'atlas-catalog.json'),
        result.graph.scenarios(),
        {
          ...(name !== undefined ? { scope: new Set(result.graph.list().map((c) => c.name)) } : {}),
          ...(json ? { say: err } : {}),
        },
      )
      if (code !== 0) return finish(code, true)
      const counted = newFailures(report.failures, baselineFailing)
      if (!json) noteInherited(report.failures.length, counted.length)
      if (counted.length > 0) return finish(1)
    } else if (report.failed > 0) {
      return finish(1)
    }
    // Nothing verified is NOT a pass. A dual-instance workspace, a component
    // that cannot mount, a scan that found no scenarios — each produces zero
    // failures, and exiting 0 would report "green" for a run that established
    // nothing. That is the false-green this whole catalog is written against.
    if (report.verified === 0) {
      if (!json) {
        problem(
          'error',
          'nothing was verified, and that is not a pass.',
          `${report.scenarios} scenario(s), none of which a check could examine: see the reasons above`,
        )
      }

      return finish(1)
    }

    return finish(0)
  }

  if (cmd === 'verify-browser') {
    const dir = positionalDir(rest)
    const { runBrowserVerify } = await import('../verify-browser/runner')
    const impactArg = flagValue(rest, '--axe-min-impact')
    const IMPACTS = ['minor', 'moderate', 'serious', 'critical'] as const
    if (impactArg !== undefined && !(IMPACTS as readonly string[]).includes(impactArg)) {
      problem('error', `--axe-min-impact must be one of ${IMPACTS.join(', ')} (got "${impactArg}")`)
      return 1
    }
    const axeImpact = impactArg as (typeof IMPACTS)[number] | undefined
    const numbers: { settleMs?: number; settleTimeoutMs?: number; maxDiffPixels?: number } = {}
    for (const [flag, option, unit] of [
      ['--settle-ms', 'settleMs', 'milliseconds'],
      ['--settle-timeout', 'settleTimeoutMs', 'milliseconds'],
      ['--max-diff-pixels', 'maxDiffPixels', 'pixels'],
    ] as const) {
      const raw = flagValue(rest, flag)
      if (raw === undefined) continue
      if (!/^\d+$/.test(raw) || !Number.isSafeInteger(Number(raw))) {
        problem('error', `${flag} must be a non-negative whole number of ${unit} (got "${raw}")`)
        return 1
      }
      numbers[option] = Number(raw)
    }
    if (rest.includes('--update-snapshots') && rest.includes('--no-snapshots')) {
      problem('error', '--update-snapshots records screenshots and --no-snapshots takes none: pass only one of them')
      return 1
    }
    try {
      const summary = await runBrowserVerify({
        cwd: dir ?? '.',
        ...numbers,
        ...optional('allowRequests', allowed.allowRequests),
        ...(rest.includes('--update-snapshots') ? { updateSnapshots: true } : {}),
        ...(rest.includes('--no-snapshots') ? { snapshots: false as const } : {}),
        ...(rest.includes('--no-axe')
          ? { axe: false as const }
          : axeImpact
            ? { axe: { minImpact: axeImpact } }
            : {}),
      })
      out(
        `atlas verify-browser: ${summary.scenarios} scenario(s) — ` +
          `coverage measured on ${summary.coverageMeasured}, ` +
          (summary.axeChecked > 0
            ? `axe-core run on ${summary.axeChecked} (${summary.axeFailed} with violations), `
            : 'axe-core NOT run (a11y stays the static name check), ') +
          `${formatSnapshotTally(summary)}.\n`,
      )
      if (summary.notDriven.length > 0) {
        out(
          `  ${summary.notDriven.length} scenario(s) not drivable (workbench-host components; ` +
            `browser verdicts stay skip): ${summary.notDriven.join(', ')}\n`,
        )
      }
      if (summary.unmatched.length > 0) {
        err(
          `[Pyreon] atlas verify-browser: ${summary.unmatched.length} browser result(s) match NO scenario in ${summary.catalogPath ?? 'atlas-catalog.json'} ` +
            `and were NOT merged: ${summary.unmatched.join(', ')}.\n` +
            `  The scan and the workbench derived different ids for the same scenario — re-run \`atlas scan\` with this version, ` +
            `and if it persists report it (scenario ids must not depend on the checkout location).\n`,
        )
      }
      if (summary.navigatedAway.length > 0) {
        out(
          `  ${summary.navigatedAway.length} scenario(s) navigated away from the workbench ` +
            `(reactive coverage NOT measured; the run continued): ` +
            summary.navigatedAway.map((n) => `${n.id} → ${n.url}`).join(', ') +
            '\n',
        )
      }
      reportSuppressedRequests(summary)
      if (summary.unsettled.length > 0) {
        err(
          `[Pyreon] atlas verify-browser: ${summary.unsettled.length} scenario(s) never held still, so NO screenshot was taken (capture-unsettled): ` +
            `${summary.unsettled.join(', ')}.\n` +
            `  A preview with an endless animation cannot be baselined; make it finish, or raise --settle-timeout.\n`,
        )
      }
      for (const { id, message, fix } of summary.snapshotFailures.slice(0, FAILURE_PRINT_LIMIT)) {
        problem('error', `${id}: ${message}`, fix)
      }
      const unprinted = summary.snapshotFailures.length - FAILURE_PRINT_LIMIT
      if (unprinted > 0) problem('info', `${unprinted} more scenario(s) with a visual diff are not listed here`)
      if (summary.snapshotsUnused.length > 0) {
        out(
          `  ${summary.snapshotsUnused.length} stored baseline(s) belong to no scenario of this run ` +
            `(renamed, removed or not loaded): ${summary.snapshotsUnused.join(', ')}\n`,
        )
      }
      if (summary.catalogPath) out(`  → ${summary.catalogPath}\n`)
      // Zero of zero is not a pass, as for `atlas verify`.
      const nothingRun = summary.scenarios === 0
      if (nothingRun) {
        problem(
          'error',
          'atlas verify-browser: no scenario was run, so nothing was verified',
          'check the directory, and see with `atlas scan` which components it finds there',
        )
      }
      // Nothing to compare with is not "no visual change": a fresh CI machine
      // would otherwise report that on every run.
      const nothingCompared = summary.snapshotsMissing.length > 0 && summary.snapshotsCompared === 0
      if (nothingCompared) {
        problem(
          'error',
          'atlas verify-browser: no baseline is stored, so no screenshot was compared',
          'record them with `atlas verify-browser --update-snapshots` and keep atlas-snapshots/ for the next run ' +
            '(in CI: record on main, restore from the cache on pull requests), or pass --no-snapshots',
        )
      }

      return nothingRun || summary.snapshotsFailed > 0 || nothingCompared || summary.unmatched.length > 0 ? 1 : 0
    } catch (error) {
      err(`${String((error as Error)?.message ?? error)}\n`)
      return 1
    }
  }

  if (cmd === 'dev') {
    const dir = positionalDir(rest)
    // Both flag forms, via the same reader every other flag uses. This read
    // only `--port=5199`, so `--port 5199` — the form people type, and the one
    // `--out` and `--title` accept — was silently ignored and the server came
    // up on the default port. A flag that is quietly dropped is worse than one
    // that is rejected.
    const portArg = flagValue(rest, '--port')
    const port = portArg !== undefined ? Number(portArg) : undefined
    if (port !== undefined && (!Number.isInteger(port) || port < 1 || port > 65535)) {
      problem('error', `--port must be a whole number from 1 to 65535 (got "${portArg}").`)
      return 1
    }
    // Imported lazily: the dev server pulls in Vite, and `atlas scan` must keep
    // working (and starting fast) in a project that has none.
    const { startDevServer } = await import('../dev/server')
    try {
      const handle = await startDevServer({
        cwd: dir ?? '.',
        ...optional('dir', flagValue(rest, '--dir')),
        ...(port !== undefined ? { port } : {}),
      })
      if (handle.components === 0) {
        // Not a hard failure — the server is up and says so — but silence here
        // would look like a broken workbench rather than an empty scan.
        problem(
          'warning',
          `no components found under ${join(dir ?? '.', flagValue(rest, '--dir') ?? 'src')}. The workbench is running but empty.`,
          'point it at your components: atlas dev <dir> or --dir <path>',
        )
      }
      out(`atlas dev: ${handle.components} component(s) → ${handle.url}\n`)
      // Resolve never: the server owns the process until interrupted.
      await new Promise<void>(() => {})

      return 0
    } catch (error) {
      err(`${String((error as Error)?.message ?? error)}\n`)
      return 1
    }
  }

  if (cmd === 'init') {
    const dir = positionalDir(rest)
    const { runInit } = await import('./init')
    const result = runInit({
      cwd: dir ?? '.',
      force: rest.includes('--force'),
      dryRun: rest.includes('--dry-run'),
      ...optional('title', flagValue(rest, '--title')),
    })

    if (result.kind === 'exists') {
      // Not an error — re-running `init` in a configured project is a
      // reasonable thing to do, and the answer is "you already have one".
      problem(
        'warning',
        `${result.path} already exists (it is hand-edited — your wrapper, theme and authored scenarios live there).`,
        'pass --force to overwrite it',
      )

      return 1
    }
    if (result.kind === 'nothing-found') {
      problem(
        'error',
        `found no components under ${result.searched}, and no workspace packages containing any.`,
        'point it somewhere else: atlas init <dir>',
      )

      return 1
    }

    if (result.kind === 'dry-run') {
      out(`# ${result.path}\n${result.source}`)
      return 0
    }
    out(
      `atlas init: wrote ${result.path}\n` +
        `  title: ${result.title}\n` +
        (result.projects.length > 0
          ? result.projects.map((p) => `  · ${p.name} → ${p.dir}\n`).join('')
          : '  (single package — no `projects` needed)\n') +
        `\nNo story files: components, controls and scenarios are derived from your\n` +
        `source. Run \`atlas dev\` to see them.\n`,
    )

    return 0
  }

  if (cmd === 'check') {
    // `atlas check Button '{"state":"primry"}'` — the catalog as a guardrail.
    //
    // Reads the CATALOG rather than rescanning: checking a usage should be
    // instant, and the answer must be the same one the workbench and the agent
    // guide give. Rescanning here would also make the check disagree with the
    // catalog an agent was handed moments earlier.
    const positional = positionalArgs(rest)
    const [name, argsJson] = positional
    if (!name) {
      problem('error', 'missing arguments', 'atlas check <Component> \'{"prop":"value"}\'')
      return 1
    }
    const { runCheck } = await import('./check')
    const result = runCheck({
      cwd: flagValue(rest, '--cwd') ?? '.',
      component: name,
      ...(argsJson !== undefined ? { argsJson } : {}),
    })
    if (result.kind === 'no-catalog') {
      problem('error', `no atlas-catalog.json found near ${result.searched}.`, 'run `atlas scan` first')
      return 1
    }
    if (result.kind === 'bad-json') {
      problem('error', `could not parse the args — ${result.reason}`, 'pass the props as one JSON object: \'{"prop":"value"}\'')
      return 1
    }
    if (result.kind === 'unknown-component') {
      problem('error', result.message)
      return 1
    }
    out(`${result.text}\n`)
    // Non-zero on findings: this is meant to be usable in a hook or a CI step,
    // where "it printed a problem" has to mean "it failed".
    return result.ok ? 0 : 1
  }

  if (cmd === 'build') {
    const dir = positionalDir(rest)
    // Imported lazily, same reason as `dev`: this path pulls in Vite, and
    // `atlas scan` must keep working — and starting fast — without it.
    const { buildStatic } = await import('../build/static')
    try {
      const result = await buildStatic({
        cwd: dir ?? '.',
        ...optional('dir', flagValue(rest, '--dir')),
        ...optional('out', flagValue(rest, '--out')),
        ...optional('title', flagValue(rest, '--title')),
        ...optional('base', flagValue(rest, '--base')),
        onLog: (message) => err(`${message}\n`),
      })
      out(
        `atlas build: ${result.components} component(s) → ${result.outDir}\n` +
          `  title: ${result.title}\n`,
      )
      if (result.warnings.length > 0) {
        // Named, not counted. A site missing one component's Lens is fine; a
        // site missing ALL of them means the compiler is not installed, and the
        // difference is only visible if the reasons are printed.
        err(
          `atlas build: ${result.warnings.length} panel answer(s) could not be baked — ` +
            `those views will report themselves unavailable on the built site.\n`,
        )
      }

      return 0
    } catch (error) {
      err(`${String((error as Error)?.message ?? error)}\n`)
      return 1
    }
  }

  problem('error', `unknown command "${cmd}".`, 'run `atlas --help` for the list of commands')

  return 1
}

