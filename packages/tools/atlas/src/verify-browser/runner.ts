/**
 * The browser verify runner — the half of verification the Node pipeline is
 * FORBIDDEN to claim.
 *
 * The scan's module loader compiles through Vite's SSR transform, and its own
 * contract (see `discover/load.ts`) says a check on that loader must never
 * claim a reactivity verdict — the h() lowering and the browser's `_tpl()`
 * template path are KNOWN to diverge on reactivity. So `reactivityCoverage`
 * and `snapshot` stayed honest stubs until something ran the REAL client build
 * in a REAL browser. This is that something:
 *
 *   1. boots `atlas dev` (the real workbench, real compiler, real browser
 *      module graph),
 *   2. drives every derived scenario THROUGH THE WORKBENCH MODEL (the bridge
 *      the entry exposes — no DOM scripting, no selector guessing),
 *   3. measures reactive coverage with the PAGE's own
 *      `@pyreon/reactivity/coverage` (same instances the components run on),
 *   4. screenshots the preview and compares against a per-scenario baseline
 *      (`pixel-diff.ts`: every pixel of another colour counts),
 *   5. merges both verdicts into `atlas-catalog.json`, recomputing
 *      `ok`/`checked` with the registry's own derivation rules.
 *
 * Playwright is an OPTIONAL peer resolved dynamically: `atlas scan` and
 * `atlas dev` must keep working in a project that has no browser automation
 * installed, and this command tells you exactly what to install when missing.
 *
 * ## What each verdict CLAIMS
 *
 * `reactivityCoverage` is a MEASUREMENT, not a threshold gate: pass means
 * "measured", and the findings carry the numbers (percent, nodes that never
 * re-fired). A threshold would fail correct static components; the numbers let
 * a human (or a configured gate later) judge. It FAILS only when measurement
 * itself errored, and SKIPS when the dev build exposes no registry.
 *
 * `snapshot` passes only when the preview was COMPARED with a stored baseline
 * and no pixel differs. `maxDiffPixels` is the only tolerance. It is a number
 * of pixels, never a share of the image: the preview area is wide and mostly
 * empty, and one percent of it is more than all the text of a badge. On a
 * failure the actual is written next to the baseline for eyeballing, plus a
 * `<id>.diff.png` marking which pixels differ. Without a baseline it is a SKIP:
 * nothing was compared, and on a fresh CI machine that is every scenario. A
 * baseline is written only on request (`updateSnapshots`), and recording one is
 * a skip as well.
 */
import { mkdirSync, readdirSync, readFileSync, renameSync, unlinkSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { isPackageMissing } from '@pyreon/ansi/missing-package'
import type { CheckStatus, VerifyCheck, VerifyVerdict } from '../core'
import { CHECK_KEYS, finding } from '../core'
import { skipped } from '../plugins/registry'
import {
  type AllowRequests,
  requestRule,
  type SeenRequest,
  type SuppressedRequest,
  suppressedRequestsOf,
  withSuppressedRequests,
} from '../verify/requests'
import { pixelDiff } from './pixel-diff'
import { decodePng, encodePng } from './png'
import { type ContextLike, guardRequests } from './request-guard'
import { type RequestProxy, startRequestProxy } from './request-proxy'
import {
  DEFAULT_SETTLE_MS,
  DEFAULT_SETTLE_TIMEOUT_MS,
  QUIET_SETTLE_MS,
  SETTLE_SOURCE,
  type SettleOutcome,
  unsettledMessage,
} from './settle'

export interface BrowserVerifyOptions {
  cwd?: string
  /** Directory to scan, relative to cwd (default `src`). */
  dir?: string
  /** Where baselines live, relative to cwd (default `atlas-snapshots`). */
  snapshotDir?: string
  /** How many pixels may differ from the baseline before a snapshot FAILS (default 0). */
  maxDiffPixels?: number
  /** Record the current render of every scenario as its baseline, instead of comparing. */
  updateSnapshots?: boolean
  /** `false`: take no screenshots (coverage and axe-core only). */
  snapshots?: boolean
  port?: number
  /**
   * How long the preview must be UNCHANGED (DOM, geometry, canvas pixels)
   * before it is captured, in ms (default 300). Static previews with no
   * canvas / video / loading image use at most 100ms of it.
   */
  settleMs?: number
  /**
   * Hard cap on that wait, in ms (default 5000). A preview still changing at
   * the cap — an endless animation — is NOT snapshotted: its snapshot check
   * FAILS with `capture-unsettled`.
   */
  settleTimeoutMs?: number
  /**
   * axe-core accessibility checks, run per scenario against the live preview.
   * `false` switches them off (the a11y verdict then stays the scan's static
   * one). `minImpact` drops violations below that axe impact level (default
   * `minor`: everything); `rules` toggles individual axe rules.
   */
  axe?: false | { minImpact?: AxeImpact; rules?: Record<string, { enabled: boolean }> }
  /** Where components may send requests; wins over the config's `allowRequests`. */
  allowRequests?: AllowRequests
}

export type AxeImpact = 'minor' | 'moderate' | 'serious' | 'critical'
const IMPACT_ORDER: readonly AxeImpact[] = ['minor', 'moderate', 'serious', 'critical']

export interface ScenarioBrowserResult {
  id: string
  reactivityCoverage: VerifyCheck
  snapshot: VerifyCheck
  /** Present only when axe was attempted for this scenario. */
  a11y?: VerifyCheck
}

export interface BrowserVerifySummary {
  scenarios: number
  /** Screenshots compared with a stored baseline, whatever the comparison said. */
  snapshotsCompared: number
  /** Baselines written by this run (`updateSnapshots`). */
  snapshotsRecorded: number
  /** Scenarios with no stored baseline: they were NOT compared. */
  snapshotsMissing: string[]
  /** Visual diffs, plus scenarios whose screenshot could not be taken. */
  snapshotsFailed: number
  /** Why each of them failed. The scenarios in `unsettled` are not repeated here. */
  snapshotFailures: { id: string; message: string; fix?: string }[]
  /** Stored baselines that belong to no scenario of this run: renamed or removed since. */
  snapshotsUnused: string[]
  coverageMeasured: number
  /** Scenarios axe-core actually ran on (a run that errored is not counted). */
  axeChecked: number
  /** Of those, scenarios with at least one violation at/above the impact threshold. */
  axeFailed: number
  /**
   * Catalog scenarios the workbench could not drive — components living in
   * workbench-HOST files (they import `@pyreon/atlas`, so the dev nav filters
   * them out). Their browser verdicts stay `skip`; listed so a "26 of 43"
   * run is legible instead of silently partial.
   */
  notDriven: string[]
  /**
   * Browser results whose scenario id is in NO catalog entry — present only
   * when a catalog was merged into. Non-empty means the two surfaces derived
   * different ids for the same scenario (identity drift), so those verdicts
   * were measured and then dropped; the CLI exits non-zero rather than let
   * that read as a clean run.
   */
  unmatched: string[]
  /**
   * Scenarios whose interaction pass was ABORTED because the component left
   * the workbench document (a `location.assign`, a programmatic
   * `form.submit()`, …) — something an in-page guard cannot prevent. Their
   * coverage verdict is a skip naming the destination; the run carried on.
   */
  navigatedAway: { id: string; url: string }[]
  /**
   * Scenarios whose preview never held still within the settle cap (an endless
   * animation). They were NOT screenshotted; each counts as a failed snapshot.
   */
  unsettled: string[]
  /** Requests that were closed, with the scenarios that tried to send them. */
  suppressedRequests?: readonly SuppressedRequest[]
  catalogPath?: string
}

/** What the interaction pass reported (or why it could not). */
type CoverageOutcome =
  | { status: 'skip' | 'error' | 'crashed'; reason: string }
  | { status: 'navigated'; url: string }
  | { status: 'done'; percent: number; total: number; uncovered: number; suppressed: string[] }

/** The workbench catalog shape the bridge exposes (subset the runner reads). */
interface PageCatalog {
  components: { id: string; name: string; scenarios?: { id: string }[] }[]
}

/** The finding codes axe contributes — stripped before a re-merge so a rerun never stacks stale results. */
const AXE_CODES = new Set<string>(['axe-violation', 'axe-incomplete'])

/** The page-side shape of `runAxe`'s report (structural: the UI type stays out of Node's graph). */
export interface AxeReportLike {
  status: 'ready' | 'running' | 'done' | 'failed'
  violations: { id: string; impact: string; help: string; target: string; html: string; nodes: number }[]
  incomplete: number
  error?: string
}

/**
 * Turn an axe report into an a11y check. A run that did not happen is a SKIP
 * with its reason — never a pass — and `incomplete` items (axe's "needs a
 * human") are reported on a pass rather than dropped.
 */
export function axeReportToCheck(report: AxeReportLike, minImpact: AxeImpact = 'minor'): VerifyCheck {
  if (report.status !== 'done') {
    return skipped('not-run', `axe-core did not run: ${report.error ?? `report status "${report.status}"`}`)
  }
  const floor = IMPACT_ORDER.indexOf(minImpact)
  // An impact axe did not classify ('unknown') is KEPT: dropping what cannot
  // be ranked would hide exactly the findings nobody has triaged.
  const kept = report.violations.filter((v) => {
    const at = IMPACT_ORDER.indexOf(v.impact as AxeImpact)
    return at === -1 || at >= floor
  })
  if (kept.length > 0) {
    return {
      status: 'fail',
      findings: kept.map((v) =>
        finding(
          'axe-violation',
          `axe-core ${v.id} (${v.impact}): ${v.help} — ${v.nodes} node(s), first ${v.target || '(no selector)'}: ${v.html}`,
        ),
      ),
    }
  }
  return report.incomplete > 0
    ? {
        status: 'pass',
        findings: [
          finding(
            'axe-incomplete',
            `axe-core found no violations but could not decide ${report.incomplete} item(s) automatically — they need a human review`,
          ),
        ],
      }
    : { status: 'pass' }
}

/**
 * Fold axe's verdict into the scenario's existing a11y verdict.
 *
 * The static check's REAL result (pass, or a fail with its own findings) is
 * kept; its "nothing to check statically — run verify-browser" skip is
 * dropped, because that promise has just been kept or its failure reported.
 * A failure from either side fails the merged check. Prior axe findings are
 * stripped first so a re-run replaces them instead of stacking.
 */
export function mergeA11y(prev: VerifyCheck | undefined, axe: VerifyCheck): VerifyCheck {
  const staticFindings = (prev?.findings ?? []).filter((f) => !AXE_CODES.has(f.code))
  const staticStatus: CheckStatus | 'none' =
    !prev || prev.status === 'skip' || (prev.status === 'fail' && staticFindings.length === 0)
      ? 'none'
      : prev.status
  const axeFindings = axe.findings ?? []
  if (staticStatus === 'fail' || axe.status === 'fail') {
    return {
      status: 'fail',
      findings: [...(staticStatus === 'fail' ? staticFindings : []), ...axeFindings],
    }
  }
  const status: CheckStatus = staticStatus === 'pass' || axe.status === 'pass' ? 'pass' : 'skip'
  return axeFindings.length > 0 ? { status, findings: axeFindings } : { status }
}

/**
 * Merge browser verdicts into a scenario's existing verify verdict,
 * recomputing `checked`/`ok` exactly the way the pipeline registry does — a
 * second derivation rule would drift.
 */
export function mergeBrowserVerdict(
  verify: VerifyVerdict | undefined,
  result: Pick<ScenarioBrowserResult, 'reactivityCoverage' | 'snapshot' | 'a11y'>,
): VerifyVerdict {
  const SKIP: VerifyCheck = { status: 'skip' }
  const next: VerifyVerdict = {
    ok: false,
    checked: 0,
    // Axe attempted → fold it in; not attempted (`--no-axe`) → carried as-is.
    a11y: result.a11y ? mergeA11y(verify?.a11y, result.a11y) : (verify?.a11y ?? SKIP),
    interaction: verify?.interaction ?? SKIP,
    reactivityCoverage: result.reactivityCoverage,
    leak: verify?.leak ?? SKIP,
    // Carried through, not recomputed: parity is a NODE-side verdict and the
    // browser pass has nothing to say about it. Dropping it here would let a
    // `verify-browser` run silently erase a real failure the scan found.
    ssrParity: verify?.ssrParity ?? SKIP,
    snapshot: result.snapshot,
  }
  // The canonical key list, never a local copy: a hand-written list here
  // omitted `ssrParity`, so a parity FAILURE carried through above was then
  // ignored when recomputing `ok` — a scan-time failure became `ok: true`.
  const statuses: CheckStatus[] = CHECK_KEYS.map((k) => next[k].status)
  next.checked = statuses.filter((s) => s !== 'skip').length
  next.ok = next.checked > 0 && !statuses.includes('fail')
  return next
}

/** Two images of different sizes have no matching pixels to count or to draw. */
export type PngComparison =
  | { sameSize: false; sizes: string }
  | {
      sameSize: true
      /** Pixels of another colour, however close it is. */
      differing: number
      /** The diff image as a PNG: differences red, the rest a faded greyscale of the baseline. */
      diffPng: Buffer
    }

/**
 * Compare two PNG screenshots. Nothing is forgiven, because the limit on the
 * number of pixels cannot see what was not counted. The colour threshold that
 * pixelmatch suggests hides a red that became darker. Its rule for smoothed
 * edges takes every pixel between a darker and a brighter area for one, so it
 * hides the new colour of a sharp 1px border.
 */
export function comparePngs(a: Buffer, b: Buffer): PngComparison {
  const imgA = decodePng(a)
  const imgB = decodePng(b)
  if (imgA.width !== imgB.width || imgA.height !== imgB.height) {
    return { sameSize: false, sizes: `${imgA.width}x${imgA.height} before, ${imgB.width}x${imgB.height} now` }
  }
  const out = Buffer.alloc(imgA.data.length)
  const differing = pixelDiff(imgA.data, imgB.data, out, imgA.width, imgA.height, {
    threshold: 0,
    includeAA: true,
  })

  return { sameSize: true, differing, diffPng: encodePng(imgA.width, imgA.height, out) }
}

/**
 * The in-page guard installed around the click-walk. Verification drives
 * handlers, it does not follow them: a default action (an anchor's navigation,
 * a form submit, a download) would unload the workbench and abort every
 * remaining scenario, and a window/dialog/history side effect would escape the
 * scenario document.
 *
 * Default actions are cancelled in the CAPTURE phase on `window`, but
 * `defaultPrevented` is reported as `false` to the app: a router `<Link>`
 * bails on `e.defaultPrevented`, so a plainly-prevented event would skip the
 * very handler the walk exists to exercise. `window.open` / `alert` /
 * `confirm` / `prompt`, `history.pushState|replaceState` and
 * `HTMLFormElement.submit` are stubbed for the duration and restored in a
 * `finally`. Every suppression is recorded and returned so it is REPORTED.
 *
 * What it cannot stop — `location.assign|replace|href = …`, which Chromium
 * makes unforgeable — is caught from the outside (see `armNavigationWatch`).
 */
export const INTERACTION_GUARD_SOURCE = `(() => {
  const suppressed = []
  const note = (what) => { suppressed.push(what) }
  const realPrevent = Event.prototype.preventDefault
  const cancel = (e, what) => {
    realPrevent.call(e)
    // The app must still see an un-prevented event (see the docblock).
    try { Object.defineProperty(e, 'defaultPrevented', { get: () => false, configurable: true }) } catch {}
    note(what)
  }
  const onClick = (e) => {
    const t = e.target && e.target.closest ? e.target : null
    const a = t && t.closest('a[href]')
    if (a) return cancel(e, a.hasAttribute('download') ? 'download' : /^(mailto|tel):/i.test(a.getAttribute('href') || '') ? 'mailto/tel link' : 'anchor navigation')
    const b = t && t.closest('button,input')
    if (b && b.form && (b.type === 'submit' || (b.tagName === 'BUTTON' && !b.hasAttribute('type')))) return cancel(e, 'form submit')
    if (b && b.type === 'reset') return cancel(e, 'form reset')
  }
  const onSubmit = (e) => cancel(e, 'form submit')
  window.addEventListener('click', onClick, true)
  window.addEventListener('submit', onSubmit, true)
  const saved = {
    open: window.open, alert: window.alert, confirm: window.confirm, prompt: window.prompt,
    push: history.pushState, replace: history.replaceState, submit: HTMLFormElement.prototype.submit,
  }
  window.open = () => { note('window.open'); return null }
  window.alert = () => { note('alert') }
  window.confirm = () => { note('confirm'); return false }
  window.prompt = () => { note('prompt'); return null }
  history.pushState = () => { note('history.pushState') }
  history.replaceState = () => { note('history.replaceState') }
  HTMLFormElement.prototype.submit = function () { note('form.submit()') }
  return {
    suppressed,
    uninstall() {
      window.removeEventListener('click', onClick, true)
      window.removeEventListener('submit', onSubmit, true)
      window.open = saved.open; window.alert = saved.alert; window.confirm = saved.confirm; window.prompt = saved.prompt
      history.pushState = saved.push; history.replaceState = saved.replace
      HTMLFormElement.prototype.submit = saved.submit
    },
  }
})()`

/** Collapse a suppression list into a stable `anchor navigation ×2, alert` summary. */
export function summarizeSuppressed(list: readonly string[]): string {
  const counts = new Map<string, number>()
  for (const w of list) counts.set(w, (counts.get(w) ?? 0) + 1)
  return [...counts].map(([w, n]) => (n > 1 ? `${w} ×${n}` : w)).join(', ')
}

export async function runBrowserVerify(
  options: BrowserVerifyOptions = {},
): Promise<BrowserVerifySummary> {
  const cwd = options.cwd ?? '.'
  const snapshotDir = join(cwd, options.snapshotDir ?? 'atlas-snapshots')
  const maxDiffPixels = options.maxDiffPixels ?? 0
  const takeSnapshots = options.snapshots !== false

  // Optional peers, resolved up front so the failure is one actionable
  // message, not a stack trace mid-run.
  let chromium: {
    launch(options: RequestProxy['launch']): Promise<{
      newContext(): Promise<ContextLike & { newPage(): Promise<PageLike> }>
      close(): Promise<void>
    }>
  }
  try {
    const pw = (await import('playwright-core')) as unknown as { chromium: typeof chromium }
    chromium = pw.chromium
  } catch (error) {
    if (!isPackageMissing(error, 'playwright-core')) throw error
    throw new Error(
      '[Pyreon] atlas verify-browser needs Playwright (with Bun here; npm, pnpm and yarn work too):\n\n    bun add -D playwright-core && bunx playwright-core install chromium\n\n  (`playwright` works too.) `atlas scan` keeps working without it.',
      { cause: error },
    )
  }
  const { startDevServer } = await import('../dev/server')
  const server = await startDevServer({
    cwd,
    ...(options.dir ? { dir: options.dir } : {}),
    port: options.port ?? 5219,
    ...(options.allowRequests !== undefined ? { allowRequests: options.allowRequests } : {}),
  })
  const rule = requestRule(server.allowRequests, new URL(server.url).origin)

  const results: ScenarioBrowserResult[] = []
  const notDriven: string[] = []
  const unmatched: string[] = []
  const snapshotOutcomes: (SnapshotOutcome & { id: string })[] = []
  const unsettled: string[] = []
  let coverageMeasured = 0
  const navigatedAway: { id: string; url: string }[] = []
  let axeChecked = 0
  let axeFailed = 0
  const axeOpts = options.axe === false ? null : (options.axe ?? {})
  const settleMs = options.settleMs ?? DEFAULT_SETTLE_MS
  const settleTimeoutMs = options.settleTimeoutMs ?? DEFAULT_SETTLE_TIMEOUT_MS

  let whileLoading: SeenRequest[] = []

  const proxy = await startRequestProxy(rule)
  const browser = await chromium.launch(proxy.launch)
  try {
    const context = await browser.newContext()
    const takeRequests = await guardRequests(context, rule, proxy)
    const page = await context.newPage()

    // Side effects the in-page guard cannot reach are caught from OUTSIDE the
    // document: a dialog is dismissed, a popup closed, a download cancelled,
    // and main-frame navigations are remembered so a scenario that left the
    // workbench can name where it went. None of these may stall the run.
    const navigations: string[] = []
    page.on('framenavigated', (frame) => {
      if (frame === page.mainFrame()) navigations.push(frame.url())
    })
    page.on('dialog', (d) => void d.dismiss().catch(() => {}))
    page.on('popup', (p) => void p.close().catch(() => {}))
    page.on('download', (d) => void d.cancel().catch(() => {}))

    // The workbench document carries a run token. A document that has been
    // replaced (navigation, reload) does not — and unlike `__ATLAS_MODEL__`
    // that cannot be faked by a SPA-fallback page that boots the workbench
    // again at a different route.
    const TOKEN = '__ATLAS_VERIFY_DOC__'
    const bootWorkbench = async (): Promise<void> => {
      await page.goto(server.url)
      await page.waitForSelector('[data-testid="atlas-shell"]')
      await page.evaluate(`globalThis.${TOKEN} = true`)
    }
    const docAlive = async (): Promise<boolean> => {
      try {
        return (await page.evaluate(`globalThis.${TOKEN} === true`)) === true
      } catch {
        return false
      }
    }
    const selectScenario = (componentId: string, scenarioId: string): string =>
      `(async () => {
        globalThis.__ATLAS_MODEL__.selectScenario(${JSON.stringify(componentId)}, ${JSON.stringify(scenarioId)})
        await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))
      })()`

    await bootWorkbench()
    whileLoading = takeRequests()

    const catalog = (await page.evaluate(
      `(() => { const m = globalThis.__ATLAS_MODEL__; return { components: m.catalog.components.map((c) => ({ id: c.id, name: c.name, scenarios: (c.scenarios ?? []).map((s) => ({ id: s.id })) })) } })()`,
    )) as PageCatalog

    // The page's ids are the join key AND the snapshot filenames: a repeat
    // would let one scenario's baseline/verdict serve another.
    const seenIds = new Set<string>()
    for (const component of catalog.components) {
      for (const scenario of component.scenarios ?? []) {
        if (seenIds.has(scenario.id)) {
          throw new Error(
            `[Pyreon] atlas verify-browser: scenario id "${scenario.id}" appears more than once in the workbench catalog (component "${component.name}") — verdicts and snapshots are keyed by id, so they would overwrite each other.`,
          )
        }
        seenIds.add(scenario.id)
      }
    }

    if (options.updateSnapshots === true && takeSnapshots) mkdirSync(snapshotDir, { recursive: true })

    for (const component of catalog.components) {
      for (const scenario of component.scenarios ?? []) {
        // Drive THROUGH the model: select, settle a frame, interact, measure.
        //
        // The graph comes from the page's OWN devtools bridge (the reactivity
        // instance the components actually run on); the entry's
        // `computeReactiveCoverage` is pure over that node array. The session
        // is a NEW-NODE diff: nodes present before `selectScenario` are
        // workbench chrome — scoring them would measure the workbench, not the
        // component. Fresh nodes carry absolute fire counts from creation,
        // which is exactly the session-baseline semantic of the coverage kit.
        navigations.length = 0
        let coverage: CoverageOutcome
        try {
          coverage = (await page.evaluate(
            `(async () => {
            const m = globalThis.__ATLAS_MODEL__
            const v = globalThis.__ATLAS_VERIFY__
            const bridge = globalThis.__PYREON_DEVTOOLS__ && globalThis.__PYREON_DEVTOOLS__.reactive
            if (!v || !bridge) return { status: 'skip', reason: 'no reactive devtools bridge (production build)' }
            try {
              bridge.activate()
              const before = new Set(bridge.getGraph().nodes.map((n) => n.id))
              m.selectScenario(${JSON.stringify(component.id)}, ${JSON.stringify(scenario.id)})
              // A scenario's args now UPDATE the mounted component in place, so
              // re-mount it: this diff measures the nodes the scenario's own
              // mount creates. The theme provider stays mounted — it is the
              // workbench's, not the scenario's.
              m.restartPreview({ theme: false })
              await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))
              const surface = m.previewElement()
              const clickable = surface ? surface.querySelectorAll('button,[role="button"],a[href],input,select') : []
              const guard = ${INTERACTION_GUARD_SOURCE}
              let suppressed = []
              try {
                for (const el of clickable) el.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }))
                await new Promise((r) => requestAnimationFrame(r))
                // A navigation a handler queued (location.assign) commits a
                // few ms later; wait inside the page so the document being
                // destroyed is OBSERVED here, not discovered by a later step.
                if (clickable.length > 0) await new Promise((r) => setTimeout(r, 60))
              } finally {
                guard.uninstall()
                suppressed = guard.suppressed
              }
              const fresh = bridge.getGraph().nodes.filter((n) => !before.has(n.id))
              const report = v.computeReactiveCoverage(fresh)
              return { status: 'done', percent: report.percent, total: report.total, uncovered: report.uncovered, suppressed }
            } catch (err) {
              return { status: 'error', reason: String(err && err.message || err) }
            }
          })()`,
          )) as CoverageOutcome
        } catch (err) {
          // The evaluate itself died (typically "Execution context was
          // destroyed"): isolate it to THIS scenario instead of aborting.
          coverage = { status: 'crashed', reason: err instanceof Error ? err.message : String(err) }
        }

        // Capture readiness (#3837): the click-walk may have started a JS-driven
        // animation (a canvas rAF loop) that a one-frame wait records mid-flight.
        // Wait for the preview to hold still BEFORE axe and the screenshot judge it.
        //
        // Runs BEFORE the replaced-document check below: a navigation a handler
        // queued can commit after the click-walk returned (a loaded runner takes
        // longer than the in-page grace), and the settle wait is exactly the
        // window in which it lands. Checking for a replaced document first would
        // miss it, attribute the escape to the NEXT scenario, and report a
        // `navigatedAway` entry for a scenario that never navigated.
        const runSettle = async (): Promise<SettleOutcome | { status: 'error'; reason: string }> => {
          try {
            return (await page.evaluate(
              `(${SETTLE_SOURCE})(${settleMs}, ${settleTimeoutMs}, ${QUIET_SETTLE_MS})`,
            )) as SettleOutcome
          } catch (err) {
            return { status: 'error', reason: err instanceof Error ? err.message : String(err) }
          }
        }
        let settle = await runSettle()

        // A replaced document means the component navigated away in a way the
        // guard cannot stop. Reload the workbench, reselect the scenario (so
        // axe + the snapshot judge the un-interacted render) and carry on.
        const requests = takeRequests()
        if (!(await docAlive())) {
          const url = navigations.at(-1) ?? 'an unknown location'
          navigatedAway.push({ id: scenario.id, url })
          coverage = { status: 'navigated', url }
          try {
            await bootWorkbench()
            await page.evaluate(selectScenario(component.id, scenario.id))
            // The settle above ran against the document that was replaced; the
            // reloaded, un-interacted render needs its own.
            settle = await runSettle()
          } catch {
            // The next scenario retries the boot; this one's axe/snapshot
            // report their own failure rather than aborting the run.
          }
          // The reload mounted the workbench's first scenario and this one again.
          takeRequests()
        }

        let reactivityCoverage: VerifyCheck
        if (coverage.status === 'done') {
          coverageMeasured += 1
          reactivityCoverage = {
            status: 'pass',
            findings: [
              finding(
                'coverage-measured',
                coverage.total === 0
                  ? 'measured in real Chromium: no reactive nodes created by this scenario (static render)'
                  : `measured in real Chromium: ${coverage.percent}% of ${coverage.total} reactive node(s) fired` +
                    (coverage.uncovered > 0 ? `; ${coverage.uncovered} never re-fired` : ''),
              ),
              ...(coverage.suppressed.length > 0
                ? [
                    finding(
                      'interaction-side-effects-suppressed',
                      `the click-walk's side effects were suppressed to keep the scenario inside the workbench: ${summarizeSuppressed(coverage.suppressed)} (handlers still ran)`,
                    ),
                  ]
                : []),
            ],
          }
        } else if (coverage.status === 'navigated') {
          reactivityCoverage = skipped(
            'navigated-away',
            `interaction pass aborted: the scenario navigated away from the workbench to ${coverage.url}, which no in-page guard can prevent (location.assign / location.href / …). The workbench was reloaded and the run continued; reactive coverage was NOT measured for this scenario.`,
            'Call handlers that navigate through the router (a client-side route change) or guard the call, so the preview can be driven without leaving the document.',
          )
        } else if (coverage.status === 'skip') {
          reactivityCoverage = skipped('not-run', coverage.reason)
        } else {
          reactivityCoverage = {
            status: 'fail',
            findings: [finding('coverage-errored', `coverage measurement errored: ${coverage.reason}`)],
          }
        }

        // axe-core against the same live preview. Run in the page, through the
        // workbench's own vendored axe (`@pyreon/atlas/ui` runAxe), so the DOM
        // judged is the DOM the coverage pass just exercised.
        let a11y: VerifyCheck | undefined
        if (axeOpts) {
          try {
            const report = (await page.evaluate(
              `(async () => {
                const m = globalThis.__ATLAS_MODEL__
                const v = globalThis.__ATLAS_VERIFY__
                if (!v || !v.runAxe) return { status: 'failed', violations: [], incomplete: 0, error: 'this dev build exposes no axe runner' }
                const surface = m.previewElement()
                if (!surface) return { status: 'failed', violations: [], incomplete: 0, error: 'no preview surface to audit' }
                return await v.runAxe(surface, ${JSON.stringify(axeOpts.rules ?? {})})
              })()`,
            )) as AxeReportLike
            a11y = axeReportToCheck(report, axeOpts.minImpact)
          } catch (err) {
            a11y = skipped('not-run', `axe-core did not run: ${err instanceof Error ? err.message : String(err)}`)
          }
          if (a11y.status !== 'skip') axeChecked += 1
          if (a11y.status === 'fail') axeFailed += 1
        }

        // Snapshot the preview surface. Counting is derived from the verdict,
        // so every failing path — a thrown screenshot included — reaches the
        // tally the CLI exits on.
        let snapshot = skipped('not-run', 'screenshots were switched off for this run (`--no-snapshots`)')
        if (takeSnapshots) {
          const outcome =
            settle.status === 'settled'
              ? await snapshotScenario(page, scenario.id, {
                  snapshotDir,
                  maxDiffPixels,
                  updateSnapshots: options.updateSnapshots === true,
                })
              : unsettledOutcome(settle, settleMs, settleTimeoutMs)
          snapshot = outcome.snapshot
          snapshotOutcomes.push({ id: scenario.id, ...outcome })
          if (settle.status === 'unsettled') unsettled.push(scenario.id)
        }

        requests.push(...takeRequests())
        results.push({
          id: scenario.id,
          reactivityCoverage: withSuppressedRequests(reactivityCoverage, requests),
          snapshot,
          ...(a11y ? { a11y } : {}),
        })
      }
    }
  } finally {
    await browser.close()
    await proxy.close()
    await server.close()
  }

  // Merge into the on-disk catalog, when one exists — the runner UPGRADES the
  // scan's verdicts rather than owning a second artifact. Read directly and
  // treat a missing/unreadable file as "no catalog" (same TOCTOU rule as the
  // baseline read above).
  const catalogPath = join(cwd, 'atlas-catalog.json')
  let wrote: string | undefined
  let data: { components: { scenarios: { id: string; verify?: VerifyVerdict }[] }[] } | null = null
  try {
    data = JSON.parse(readFileSync(catalogPath, 'utf8')) as {
      components: { scenarios: { id: string; verify?: VerifyVerdict }[] }[]
    }
  } catch {
    data = null
  }
  if (data) {
    const byId = new Map(results.map((r) => [r.id, r]))
    const known = new Set(data.components.flatMap((c) => c.scenarios.map((s) => s.id)))
    for (const r of results) if (!known.has(r.id)) unmatched.push(r.id)
    for (const component of data.components) {
      for (const scenario of component.scenarios) {
        const r = byId.get(scenario.id)
        if (r) scenario.verify = mergeBrowserVerdict(scenario.verify, r)
        else notDriven.push(scenario.id)
      }
    }
    writeAtomic(catalogPath, JSON.stringify(data, null, 2))
    wrote = catalogPath
  }

  const { compared, recorded, failed } = countSnapshots(snapshotOutcomes)
  return {
    scenarios: results.length,
    snapshotsCompared: compared,
    snapshotsRecorded: recorded,
    snapshotsMissing: snapshotOutcomes.filter(({ image }) => image === 'missing').map(({ id }) => id),
    snapshotsFailed: failed,
    snapshotFailures: snapshotFailures(snapshotOutcomes.filter(({ id }) => !unsettled.includes(id))),
    snapshotsUnused: takeSnapshots ? unusedBaselines(snapshotDir, new Set(results.map(({ id }) => id))) : [],
    coverageMeasured,
    axeChecked,
    axeFailed,
    notDriven,
    unmatched,
    navigatedAway,
    unsettled,
    ...suppressedRequestsOf(
      results.map(({ id, reactivityCoverage }) => ({ id, checks: [reactivityCoverage] })),
      whileLoading,
    ),
    ...(wrote ? { catalogPath: wrote } : {}),
  }
}

/**
 * The snapshot outcome for a preview that never held still (or whose settle
 * wait could not run). It is a FAIL — never a pass, never a recorded baseline —
 * because the only frame available is an arbitrary one.
 */
export function unsettledOutcome(
  settle: Exclude<SettleOutcome, { status: 'settled' }> | { status: 'error'; reason: string },
  settleMs: number,
  timeoutMs: number,
): SnapshotOutcome {
  if (settle.status === 'error') {
    return {
      image: 'none',
      snapshot: {
        status: 'fail',
        findings: [finding('snapshot-failed', `could not wait for the preview to settle before capturing: ${settle.reason}`)],
      },
    }
  }
  return {
    image: 'none',
    snapshot: {
      status: 'fail',
      findings: [
        finding(
          'capture-unsettled',
          unsettledMessage(settle, settleMs, timeoutMs),
          `Make the scenario finish (a finite animation, or stop the loop once the final state is drawn); for a deliberately endless one, stop it under the workbench or raise --settle-timeout.`,
        ),
      ],
    },
  }
}

const RECORD_FIX = 'Record it with `atlas verify-browser --update-snapshots`, on the machine that compares.'

const UNCHANGED_FIX =
  'If the component did not change, look for a date, a time or a random value in it and give it a fixed one, and record on the same system, with the same fonts and the same Chromium.'

/** One scenario's snapshot verdict, and what happened to its image. */
export interface SnapshotOutcome {
  snapshot: VerifyCheck
  /**
   * `compared` with its baseline, `recorded` as the new one, `missing` its
   * baseline, or `none`: no usable image could be taken.
   */
  image: 'compared' | 'recorded' | 'missing' | 'none'
}

function differs(message: string, fix: string): SnapshotOutcome {
  return { image: 'compared', snapshot: { status: 'fail', findings: [finding('snapshot-differs', message, fix)] } }
}

/**
 * Tally snapshot outcomes for the summary. `failed` is derived from the
 * VERDICT, not incremented per branch — the per-branch form missed the
 * thrown-screenshot path, so a run whose screenshots all threw reported
 * "0 visual diff(s)" and the CLI exited 0.
 */
export function countSnapshots(outcomes: readonly SnapshotOutcome[]): {
  compared: number
  recorded: number
  failed: number
} {
  const count = (matches: (outcome: SnapshotOutcome) => boolean): number => outcomes.filter(matches).length
  return {
    compared: count(({ image }) => image === 'compared'),
    recorded: count(({ image }) => image === 'recorded'),
    failed: count(({ snapshot }) => snapshot.status === 'fail'),
  }
}

/** Each failed snapshot with its reason, for the terminal: a run without a catalog has no other place for it. */
export function snapshotFailures(
  outcomes: readonly (SnapshotOutcome & { id: string })[],
): BrowserVerifySummary['snapshotFailures'] {
  return outcomes
    .filter(({ snapshot }) => snapshot.status === 'fail')
    .flatMap(({ id, snapshot }) =>
      (snapshot.findings ?? []).map(({ message, fix }) => ({ id, message, ...(fix ? { fix } : {}) })),
    )
}

/**
 * The baselines in `snapshotDir` that no scenario of the run has. A component
 * that was renamed, removed or no longer loads is not compared, so its image
 * is the only trace of it. Nothing is deleted here.
 */
export function unusedBaselines(snapshotDir: string, scenarioIds: ReadonlySet<string>): string[] {
  let files: string[]
  try {
    files = readdirSync(snapshotDir)
  } catch {
    // No folder: nothing was ever recorded.
    return []
  }

  return files
    .filter((file) => file.endsWith('.png') && !/\.(?:actual|diff)\.png$/.test(file))
    .map((file) => file.slice(0, -'.png'.length))
    .filter((id) => !scenarioIds.has(id))
    .sort()
}

/**
 * Screenshot one scenario's preview and judge it against its baseline.
 *
 * Exported so the verdict/count contract is testable without a browser: a
 * screenshot that THROWS is a failure the summary must count — it used to set
 * `snapshot: fail` while `snapshotsFailed` stayed 0, so the CLI printed
 * "0 visual diff(s)" and exited 0 over a scenario it never compared.
 */
export async function snapshotScenario(
  page: Pick<PageLike, 'locator'>,
  scenarioId: string,
  opts: {
    snapshotDir: string
    maxDiffPixels: number
    updateSnapshots: boolean
  },
): Promise<SnapshotOutcome> {
  const { snapshotDir, maxDiffPixels } = opts
  try {
    const shot = await page.locator('[data-testid="canvas-preview"]').screenshot({
      animations: 'disabled',
    })
    const baselinePath = join(snapshotDir, `${scenarioId}.png`)
    if (opts.updateSnapshots) {
      writeFileSync(baselinePath, shot)
      return {
        image: 'recorded',
        snapshot: skipped('baseline-updated', 'recorded as the baseline on request, so nothing was compared'),
      }
    }
    // Read the baseline directly — a missing file is just a read miss
    // (ENOENT), not a state to pre-check. An exists-then-use pair is the
    // TOCTOU shape CodeQL rightly flags (js/file-system-race).
    let baseline: Buffer
    try {
      baseline = readFileSync(baselinePath)
    } catch (err) {
      // One that is stored and cannot be read is a failure, below.
      if ((err as NodeJS.ErrnoException).code !== 'ENOENT') throw err
      // Not a pass, and not written here: a CI machine that starts empty would
      // record whatever it renders, and no change could ever fail.
      return {
        image: 'missing',
        snapshot: skipped('baseline-missing', 'no baseline is stored for this scenario, so it was not compared', RECORD_FIX),
      }
    }
    const comparison = comparePngs(baseline, shot)
    if (comparison.sameSize && comparison.differing <= maxDiffPixels) {
      return { image: 'compared', snapshot: { status: 'pass' } }
    }
    const actualPath = join(snapshotDir, `${scenarioId}.actual.png`)
    writeFileSync(actualPath, shot)
    const advice = `If the change is intended, re-run with --update-snapshots. ${UNCHANGED_FIX}`
    if (!comparison.sameSize) {
      return differs(
        `the preview has another size than its baseline (${comparison.sizes}); actual written to ${actualPath}`,
        `Compare ${actualPath} against the baseline. ${advice}`,
      )
    }
    const diffPath = join(snapshotDir, `${scenarioId}.diff.png`)
    writeFileSync(diffPath, comparison.diffPng)

    return differs(
      `${comparison.differing} pixel(s) differ from the baseline, the limit is ${maxDiffPixels} (--max-diff-pixels); actual written to ${actualPath}, diff image to ${diffPath}`,
      `Compare ${actualPath} against the baseline (${diffPath} marks the differing pixels red). ${advice}`,
    )
  } catch (err) {
    return {
      image: 'none',
      snapshot: {
        status: 'fail',
        findings: [
          finding('snapshot-failed', `the screenshot could not be taken or compared: ${err instanceof Error ? err.message : String(err)}`),
        ],
      },
    }
  }
}

/**
 * Write via tmp-then-rename — a reader (or a crash mid-write) sees the old
 * catalog or the whole new one, never a truncated file. Same contract as the
 * scan's catalog write.
 */
export function writeAtomic(path: string, content: string): void {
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

/** The union of what the page events we listen to hand us (frame / dialog / popup / download). */
interface PlaywrightEventArg {
  url(): string
  dismiss(): Promise<void>
  close(): Promise<void>
  cancel(): Promise<void>
}

/** Minimal structural page type — playwright's types stay out of the graph. */
interface PageLike {
  on(event: string, handler: (arg: PlaywrightEventArg) => void): unknown
  mainFrame(): unknown
  goto(url: string): Promise<unknown>
  waitForSelector(sel: string): Promise<unknown>
  evaluate(script: string): Promise<unknown>
  locator(sel: string): { screenshot(opts: { animations: 'disabled' }): Promise<Buffer> }
}
