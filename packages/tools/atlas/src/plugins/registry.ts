/**
 * The plugin registry — composes a set of plugins into the four pipeline
 * stages. `createAtlas` drives it; it is also usable directly for tests or
 * bespoke pipelines.
 */
import type {
  ComponentIntelligence,
  FindingCode,
  VerifyCheck,
  VerifyVerdict,
} from '../core'
import { CHECK_KEYS, finding } from '../core'
import { loadRequestFix } from '../verify/requests'

// Re-exported: this was their home before they moved down to `core`, where the
// type they enumerate lives. Kept so existing importers do not have to care.
export { CHECK_KEYS, type CheckKey } from '../core'
import type {
  AtlasPlugin,
  DecorateContext,
  DiscoverContext,
  GraphContext,
  VerifyContext,
} from './types'

const SKIP: VerifyCheck = { status: 'skip' }

/**
 * Why a check did not run.
 *
 * A bare `skip` is three different situations wearing one label: this check
 * cannot run here, this check needs a different command, or nothing has looked
 * yet. A reader cannot tell which — so "2 of 5 checks skipped" reads as a hole
 * in the tool when it may be a command they have not run, or a check that does
 * not apply to their component.
 *
 * Saying which is the same honesty rule `ok`/`checked` already follows: report
 * what was established, and be specific about what was not.
 */
export const SKIP_REASON = {
  /** Measured in a real browser; `atlas scan` cannot do it in Node. */
  browserOnly:
    'browser-only — run `atlas verify-browser` to measure this (a Node scan cannot)',
  /**
   * Nothing has examined this scenario at all.
   *
   * Phrased as the CAUSE only: the report prints it after `not run: <checks> —`,
   * and a reason that restated "not run" printed it twice.
   */
  notRun: 'no plugin claimed this check',
  /** Mounting was switched off for the run, so no runtime check could execute. */
  mountDisabled: 'mounting is disabled for this run (`--no-mount`) — the scan stayed static',
} as const

/**
 * The runtime checks' skip when the component's module did not load.
 *
 * Shared by every plugin whose check needs the component FUNCTION, so the
 * interaction, leak and parity rows all name the one cause instead of each
 * inventing a vaguer one.
 */
export function unmountableSkip(ci: { loadError?: string | undefined; loadRequest?: string | undefined }): VerifyCheck {
  if (ci.loadRequest) {
    return skipped(
      'load-needs-request',
      `module not loaded — it waits for ${ci.loadRequest} while it loads, and Atlas closed that request`,
      loadRequestFix(ci.loadRequest),
    )
  }
  if (ci.loadError) {
    return skipped(
      'load-failed',
      `module failed to load — ${ci.loadError}`,
      'Fix the import error above (run the file through your bundler to see it in context); the runtime checks run once it loads.',
    )
  }
  return skipped('not-run', 'no component function to mount — the catalog carries metadata only')
}

/**
 * Claims the mount-dependent checks with the reason they did not run, for a
 * registry built WITHOUT the mount/parity plugins (`atlas scan --no-mount`).
 *
 * Without it those checks keep a bare skip and the report can only say "no
 * plugin claimed this check", which blames a missing plugin for what was a
 * deliberate choice. Register it only when mounting is off — a real
 * `mountPlugin` placed after it would override these anyway.
 */
export function mountDisabledPlugin(reason: string = SKIP_REASON.mountDisabled): AtlasPlugin {
  const check = skipped('mount-disabled', reason)
  return {
    name: 'atlas:mount-disabled',
    verify: () => ({ interaction: check, leak: check, ssrParity: check }),
  }
}

/**
 * A skip that says why, and carries the CLASS of why.
 *
 * The code is what a consumer branches on: "this ran nowhere" and "this needs a
 * browser" are different states with different next moves, and a caller reading
 * only prose has to match on a sentence that is free to be reworded.
 */
export function skipped(code: FindingCode, reason: string, fix?: string): VerifyCheck {
  return { status: 'skip', findings: [finding(code, reason, fix)] }
}

/**
 * A verdict with every check skipped — the neutral element for merging.
 *
 * It is NOT `ok`. Nothing has run, so there is nothing to vouch for; claiming
 * `ok` here is what made an unverified scenario read as a passing one all the
 * way out to the agent guide.
 *
 * The two browser-measured checks carry their reason from the start, so a
 * catalog produced by `atlas scan` alone explains its own gaps rather than
 * presenting them as unexplained absence.
 */
export function emptyVerdict(): VerifyVerdict {
  return {
    ok: false,
    checked: 0,
    a11y: SKIP,
    interaction: SKIP,
    reactivityCoverage: skipped('browser-only', SKIP_REASON.browserOnly),
    leak: SKIP,
    snapshot: skipped('browser-only', SKIP_REASON.browserOnly),
    ssrParity: SKIP,
  }
}

/** Merge a plugin's partial verdict onto an accumulator (checks only). */
function mergeVerdict(base: VerifyVerdict, partial: Partial<VerifyVerdict>): VerifyVerdict {
  const next: VerifyVerdict = { ...base }
  for (const key of CHECK_KEYS) {
    const check = partial[key]
    if (check !== undefined) next[key] = check
  }
  // Both fields are DERIVED, never taken from a plugin: a plugin owns its own
  // check, not the verdict. `ok` requires evidence — at least one check ran and
  // none failed — so "nothing examined this" can never present as "clean".
  next.checked = CHECK_KEYS.filter((key) => next[key].status !== 'skip').length
  next.ok = next.checked > 0 && CHECK_KEYS.every((key) => next[key].status !== 'fail')
  return next
}

export interface PluginRegistry {
  readonly plugins: readonly AtlasPlugin[]
  runDiscover(ctx: DiscoverContext): Promise<ComponentIntelligence[]>
  runDecorate(ci: ComponentIntelligence, ctx: DecorateContext): Promise<ComponentIntelligence>
  runVerify(ctx: VerifyContext): Promise<VerifyVerdict>
  runGraph(ctx: GraphContext): Promise<void>
}

/**
 * Per-hook timing, off unless `ATLAS_PROFILE=1`.
 *
 * Every plugin hook runs through this one seam, which makes it the only place
 * a scan's cost can be attributed to the plugin that actually incurred it.
 * Guessing at that from the outside cost two wrong hypotheses (the static scan,
 * then the GC settling — 35ms and 0ms respectively against a 75s total), so the
 * attribution is now measured rather than reasoned about.
 *
 * The check is a module-level const, so the hot path is one already-false
 * boolean test per hook rather than an env read.
 */
const PROFILE = process.env.ATLAS_PROFILE === '1'
const profile = new Map<string, { ms: number; calls: number }>()

function record(key: string, startedAt: number): void {
  const entry = profile.get(key) ?? { ms: 0, calls: 0 }
  entry.ms += performance.now() - startedAt
  entry.calls += 1
  profile.set(key, entry)
}

/** Collected per-hook costs, slowest first. Empty unless `ATLAS_PROFILE=1`. */
export function pluginProfile(): { name: string; ms: number; calls: number }[] {
  return [...profile.entries()]
    .map(([name, t]) => ({ name, ...t }))
    .sort((a, b) => b.ms - a.ms)
}

export function createPluginRegistry(plugins: readonly AtlasPlugin[]): PluginRegistry {
  return {
    plugins,
    async runDiscover(ctx) {
      const out: ComponentIntelligence[] = []
      for (const plugin of plugins) {
        if (!plugin.discover) continue
        const t0 = PROFILE ? performance.now() : 0
        out.push(...(await plugin.discover(ctx)))
        if (PROFILE) record(`${plugin.name}.discover`, t0)
      }
      return out
    },
    async runDecorate(ci, ctx) {
      let current = ci
      for (const plugin of plugins) {
        if (!plugin.decorate) continue
        const t0 = PROFILE ? performance.now() : 0
        current = await plugin.decorate(current, ctx)
        if (PROFILE) record(`${plugin.name}.decorate`, t0)
      }
      return current
    },
    async runVerify(ctx) {
      let verdict = emptyVerdict()
      for (const plugin of plugins) {
        if (!plugin.verify) continue
        const t0 = PROFILE ? performance.now() : 0
        verdict = mergeVerdict(verdict, await plugin.verify(ctx))
        if (PROFILE) record(`${plugin.name}.verify`, t0)
      }
      return verdict
    },
    async runGraph(ctx) {
      for (const plugin of plugins) {
        if (!plugin.graph) continue
        const t0 = PROFILE ? performance.now() : 0
        await plugin.graph(ctx)
        if (PROFILE) record(`${plugin.name}.graph`, t0)
      }
    },
  }
}
