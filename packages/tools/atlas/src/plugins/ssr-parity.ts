/**
 * The SSR-parity check — does this scenario survive being server-rendered and
 * hydrated?
 *
 * ── Why this is worth a check of its own ──────────────────────────────────
 *
 * A hydration mismatch is the framework's own first-class bug class: the
 * SSR↔hydration differential fuzz found SIX shipped instances, every one a
 * cursor misalignment where the server's HTML and the client's expectation
 * disagreed about how many DOM nodes a construct occupies. They share a
 * signature — the page renders, then subtly wrong content survives, or a
 * whole subtree is silently orphaned — and none of Atlas's other checks can
 * see it. `interaction` mounts on the client and never renders on a server;
 * `snapshot` photographs one render, so a build that is consistently wrong
 * photographs consistently.
 *
 * Every scenario a catalog already has becomes a parity test at zero
 * authoring cost, which is the whole argument for putting it here rather than
 * asking each project to write hydration tests by hand.
 *
 * ── Two oracles, because one is not enough ────────────────────────────────
 *
 * 1. The runtime's own mismatch channel reported NOTHING.
 * 2. The hydrated DOM equals a FRESH CLIENT MOUNT of the same scenario.
 *
 * The second exists because the first can agree on broken. The fuzz work
 * named this exact failure — an SSR pass and a hydrate pass reaching the same
 * wrong DOM produce zero mismatches, and only a third, independently-built
 * instance reveals it. Dropping oracle 2 would leave a check that passes
 * loudest on the bugs it was built to find.
 *
 * ── What this CANNOT catch, stated plainly ────────────────────────────────
 *
 * A component that branches on a browser-only global — `typeof window`,
 * `matchMedia`, `localStorage` — is the other classic SSR bug, and this check
 * is BLIND to it. Both renders happen in one process, and `ensureDom` installs
 * those globals so the components can mount at all, so the "server" pass sees
 * a browser too and the two sides agree. Reporting a pass there is honest
 * about what ran; believing it means more than that is not.
 *
 * Catching that shape needs the SSR render in a genuinely DOM-free context —
 * a separate process, or a scan whose mount checks are all disabled — which
 * trades away every other check in the same run. The bugs this DOES catch are
 * the structural ones: non-deterministic renders (`Math.random()`, `Date.now()`,
 * per-render ids), components that throw only under `renderToString`, and the
 * framework's own cursor-misalignment class, which is the one the differential
 * fuzz found six live instances of.
 */
import type { ComponentRef, VerifyCheck, VerifyFinding } from '../core'
import { finding, materializeContent } from '../core'
import { ensureDom } from '../verify/dom'
import { elementOf, type MountRuntime } from '../verify/harness'
import { loadRequestGuard } from '../verify/load-request-guard'
import { type AllowRequests, type SeenRequest, withSuppressedRequests } from '../verify/requests'
import { frameworkWarningFinding, withFrameworkWarnings } from './framework-warnings'
import { skipped, unmountableSkip } from './registry'
import type { AtlasPlugin } from './types'

/** Why a parity check could not run. Stated, never silently passed. */
export const SSR_SKIP = {
  noRenderer:
    'no SSR renderer — install `@pyreon/runtime-server` to check that this component hydrates',
} as const

/**
 * Normalise a container's HTML for comparison.
 *
 * Framework markers are STRIPPED. Hydration deliberately leaves anchors the
 * client mount has no reason to emit in the same places (`<!--pyreon-->`,
 * `<!--$-->`/`<!--/$-->` accessor ranges, `<!--k:…-->` keyed-list markers), so
 * comparing them raw reports a difference on every scenario carrying a
 * `<For>` or a reactive accessor — which is most of them. What must agree is
 * the RENDERED content, which is what a user sees and what a mismatch
 * corrupts.
 */
export function normalizeHtml(html: string): string {
  return stripComments(html)
    // Whitespace BETWEEN tags only. Collapsing inside text would hide a real
    // difference between "a  b" and "a b", which is exactly the kind of text
    // corruption a mismatch produces. Linear: `\s+` between two literals has
    // no nested quantifier to backtrack through.
    .replaceAll(/>\s+</g, '><')
    // `<input value>` is state the SERVER can only express as an ATTRIBUTE
    // while the client sets it as a PROPERTY, and `innerHTML` serializes
    // attributes, not properties. So a hydrated tree shows the server's
    // attribute and a client-mounted tree shows nothing, while the live
    // `.value` — what the user sees, edits and submits — is identical.
    //
    // Deliberately ONLY `value`, not the whole `checked`/`selected` family:
    // this is the one that actually diverges on the scanned corpus, and the
    // narrower the exemption the smaller the hole. **Delete this line when
    // #2953 lands** — it establishes `defaultValue` on a client mount, fixing
    // the divergence at the source, at which point the oracle should compare
    // unnormalized again. (#2953 deliberately does not cover the COMPILED
    // path, so if `checked`/`selected` ever surface here they want a source
    // fix too, not another entry in this regex.)
    //
    // This is inherent to SSR, not a hydration defect: the attribute is the
    // server's own output, and stripping it would mean hydration actively
    // fighting the HTML it was handed (React keeps it too). The only real
    // divergence left is `defaultValue`, i.e. what a form RESET restores —
    // and restoring to the server-rendered value is the sane behaviour.
    //
    // NOTE this check previously passed only BECAUSE hydration rebuilt every
    // subtree, so "hydrated" and "client mount" were the same code path. Once
    // hydration began ADOPTING the server's nodes the difference surfaced —
    // which means the oracle was green for the wrong reason, not that adoption
    // broke it. Everything else it compares is untouched.
    .replaceAll(/ value="[^"]*"/g, '')
    // `createUniqueId()` is a process-wide counter (`pyreon-N`), never reset
    // between the SSR render, the hydrate and the fresh client mount this
    // oracle compares — so a Combobox's `aria-controls="pyreon-2-listbox"`
    // legitimately reads `pyreon-3-listbox` on the second mount. That is
    // three instances of one counter, not a DOM mismatch, so the NUMBER is
    // canonicalized and the id's SHAPE and every reference to it still have
    // to agree. (The real, separate hazard — a hydrated component's closure
    // holding a different id than the adopted server attribute — is not a
    // DOM diff at all and needs its own check; see the anti-patterns entry.)
    .replaceAll(/pyreon-\d+/g, 'pyreon-#')
    .trim()
}

/**
 * Serialize a container's children with every element's attributes in a fixed
 * (name) order.
 *
 * `innerHTML` emits attributes in INSERTION order, and insertion order is not
 * semantic: adopting server DOM keeps the server's order and then appends a
 * dynamic attribute the client sets later, while a fresh mount sets that same
 * attribute earlier. Comparing the strings reports a difference between two
 * identical attribute MAPS. Sorting is done on a detached CLONE, so the live
 * container (which the framework still owns) is never touched.
 *
 * Only ORDER is canonicalized. Names, values (a `class` string included — its
 * token order is deliberately still significant), child order and text all
 * remain compared.
 */
export function canonicalInnerHtml(root: Element): string {
  const clone = root.cloneNode(true) as Element
  for (const el of Array.from(clone.querySelectorAll('*'))) {
    const attrs = Array.from(el.attributes)
    if (attrs.length < 2) continue
    const sorted = attrs
      .map((a) => ({ ns: a.namespaceURI, name: a.name, value: a.value }))
      .sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))
    for (const a of attrs) el.removeAttribute(a.name)
    for (const a of sorted) {
      if (a.ns) el.setAttributeNS(a.ns, a.name, a.value)
      else el.setAttribute(a.name, a.value)
    }
  }

  return clone.innerHTML
}

/**
 * Remove HTML comments, by scanning rather than by regex.
 *
 * The obvious `/<!--[^>]*-->/g` is wrong twice, and CodeQL caught both:
 *
 *  - INCOMPLETE. One pass over `<!--<!-- -->-->` removes the inner comment and
 *    leaves a bare `<!--` behind. Any single-pass regex replace has this
 *    shape — the residue is exactly the token being stripped.
 *  - POLYNOMIAL. `[^>]*` between two literals backtracks on input with many
 *    `<!--` runs, so a component emitting pathological markup could stall the
 *    scan rather than fail it.
 *
 * A scan has neither problem: it is O(n), and it consumes each comment WHOLE,
 * so a `<!--` inside a comment is part of that comment rather than the start
 * of a new one. An unterminated comment drops the remainder, which is what a
 * parser does with it too.
 *
 * Worth being careful about even though this output is only ever COMPARED,
 * never inserted into a document: the function is exported, and "it is not a
 * sink today" is not a property that survives its next caller.
 */
function stripComments(html: string): string {
  let out = ''
  let at = 0
  for (;;) {
    const start = html.indexOf('<!--', at)
    if (start === -1) return out + html.slice(at)
    out += html.slice(at, start)
    const end = html.indexOf('-->', start + 4)
    if (end === -1) return out // unterminated — the rest is comment
    at = end + 3
  }
}

/** A short, readable line per mismatch the runtime reported. */
export function describeMismatch(ctx: unknown): string {
  const c = (ctx ?? {}) as { type?: unknown; path?: unknown; expected?: unknown; actual?: unknown }
  const at = typeof c.path === 'string' && c.path.length > 0 ? ` at ${c.path}` : ''
  return `${String(c.type ?? 'mismatch')}${at}: expected ${short(c.expected)}, DOM had ${short(c.actual)}`
}

/** Values reach here from user components, so cap them — a whole rendered
 * subtree in a finding buries the one line that names the problem. */
function short(value: unknown): string {
  const text = typeof value === 'string' ? value : JSON.stringify(value) ?? String(value)
  return text.length > 60 ? `${text.slice(0, 57)}…` : text
}

export interface SsrParityOptions {
  /**
   * The runtime, from the project's own module graph.
   *
   * Same contract as the mount plugin's: absent means the project could not be
   * loaded, and the check skips rather than reporting a verdict about Atlas's
   * copy of the framework.
   */
  runtime?: MountRuntime
  /** Wrap every scenario, exactly as the mount check does. */
  wrapper?: ComponentRef
  /** Origins the rendered components may send requests to: see `AtlasConfig.allowRequests`. */
  allowRequests?: AllowRequests | undefined
}

/** Why `renderToString` threw: a request that Atlas closed says so, instead of blaming browser code. */
async function renderFailure(err: unknown): Promise<VerifyFinding> {
  const { closedRequestOf } = await loadRequestGuard()
  const request = closedRequestOf(err)
  if (request) {
    return finding(
      'ssr-render-threw',
      `renderToString waits for ${request}, and Atlas closed that request`,
      'Answer it with a mock (for example in the `wrapper`), allow its origin with `allowRequests` in atlas.config.ts, or handle its failure.',
    )
  }

  return finding(
    'ssr-render-threw',
    `renderToString threw: ${message(err)}`,
    'Guard anything browser-only (window/document access, a measured layout) behind `onMount`, which never runs during SSR.',
  )
}

/**
 * Run the two oracles for one scenario.
 *
 * Exported and DOM-injected so the interesting failures — a mismatch reported,
 * an SSR/client divergence, a renderer that throws — are unit-testable without
 * booting a scan.
 */
export async function checkSsrParity(
  runtime: MountRuntime,
  component: ComponentRef,
  args: Record<string, unknown>,
  container: Element,
  clientContainer: Element,
  wrapper?: ComponentRef,
): Promise<VerifyCheck> {
  const { h, mount, renderToString, hydrateRoot, onHydrationMismatch } = runtime
  if (!renderToString || !hydrateRoot || !onHydrationMismatch) {
    return skipped('no-ssr-renderer', SSR_SKIP.noRenderer)
  }

  const build = (): unknown => {
    // The same materialization the mount harness performs: seeded content
    // (a label, or the layout-blocks marker) becomes REST children, so the
    // tree rendered on the server is the tree the client mounted — a marker
    // left as a prop reaches the renderer as a vnode with no `props` and
    // throws inside `renderToString`, which then reads as the COMPONENT
    // failing SSR.
    const { props, children } = materializeContent(args, h)
    const node = elementOf(runtime, component, props, ...children)
    return wrapper ? elementOf(runtime, wrapper, {}, node) : node
  }

  const findings: VerifyFinding[] = []
  let html: string
  try {
    html = await renderToString(build())
  } catch (err) {
    // A component that cannot server-render at all is a real finding, not a
    // skip: it means this scenario is unusable in any SSR app.
    return { status: 'fail', findings: [await renderFailure(err)] }
  }

  // ── Oracle 1: the runtime's own mismatch channel ────────────────────────
  const mismatches: VerifyFinding[] = []
  const stop = onHydrationMismatch((ctx) => {
    // Capped: one broken construct can report per node, and a thousand
    // identical lines say nothing the first five do not.
    if (mismatches.length < 5) {
      mismatches.push(
        finding(
          'hydration-mismatch',
          describeMismatch(ctx),
          'The runtime itself reported this: the SSR markup at that node is not what the client would have rendered.',
        ),
      )
    }
  })

  let disposeHydrated: (() => void) | undefined
  try {
    // An `innerHTML` assignment, deliberately, and safe here for reasons worth
    // stating rather than leaving the next reader (or scanner) to re-derive:
    //
    //  - `html` is the PROJECT's own `renderToString` output for the PROJECT's
    //    own component. It is not third-party input arriving from a network.
    //  - the container is DETACHED — created here, never appended to a
    //    document — so nothing it contains is in a live tree.
    //  - this whole harness already imports and MOUNTS the project's modules,
    //    which is arbitrary code execution by design and by the user's explicit
    //    opt-in (`--no-mount` declines it). Parsing markup that code produced
    //    crosses no boundary the mount did not already cross.
    //
    // It is also the only faithful way to run the check: hydration's entire
    // contract is "adopt DOM the server produced", so building that DOM any
    // other way would test a different thing.
    container.innerHTML = html
    disposeHydrated = hydrateRoot(container, build())
  } catch (err) {
    // No `stop()` here — the `finally` below always runs, and calling it twice
    // is a double-unsubscribe. Harmless against a Set-backed registry, and a
    // real bug against a refcounted one, where the second call would remove
    // somebody else's handler.
    disposeHydrated?.()
    return {
      status: 'fail',
      findings: [
        finding(
          'hydrate-threw',
          `hydrateRoot threw: ${message(err)}`,
          'The server and client rendered different trees. Check for values that differ between the two — a date, a random id, a `typeof window` branch.',
        ),
      ],
    }
  } finally {
    stop()
  }
  findings.push(...mismatches)

  // ── Oracle 2: does the hydrated DOM match a fresh client mount? ─────────
  let disposeClient: (() => void) | undefined
  try {
    disposeClient = mount(build(), clientContainer)
    const hydrated = normalizeHtml(canonicalInnerHtml(container))
    const client = normalizeHtml(canonicalInnerHtml(clientContainer))
    if (hydrated !== client) {
      findings.push(
        finding(
          'hydrated-dom-differs',
          'hydrated DOM differs from a fresh client mount — ' +
            `SSR+hydrate produced ${brief(hydrated)}, client mount produced ${brief(client)}`,
          'Hydration left the DOM in a state a plain client render would not produce, so the two paths disagree even though neither threw.',
        ),
      )
    }
  } catch (err) {
    findings.push(
      finding('mount-threw', `client mount threw while comparing: ${message(err)}`),
    )
  } finally {
    // Both roots are torn down even when the comparison threw: this check runs
    // once per scenario across a whole catalog, and a leaked root would be
    // charged to the LEAK check of some later, innocent scenario.
    disposeClient?.()
    disposeHydrated?.()
  }

  return findings.length > 0 ? { status: 'fail', findings } : { status: 'pass' }
}

function message(err: unknown): string {
  return err instanceof Error ? err.message : String(err)
}

function brief(html: string): string {
  return html.length > 80 ? `${html.slice(0, 77)}…` : html || '(empty)'
}

/**
 * The plugin. Claims exactly the `ssrParity` check and nothing else, so it
 * composes with whatever else is in the pipeline.
 */
export function ssrParityPlugin(options: SsrParityOptions = {}): AtlasPlugin {
  return {
    name: 'atlas:ssr-parity',
    async verify(ctx) {
      const runtime = options.runtime
      if (!runtime) {
        return { ssrParity: skipped('not-run', 'the parity plugin was given no runtime to render with') }
      }
      const component = ctx.component.component
      if (typeof component !== 'function') return { ssrParity: unmountableSkip(ctx.component) }

      // The DOM is acquired here rather than injected, matching the mount
      // plugin: `ensureDom` installs the globals `@pyreon/runtime-dom` reaches
      // for while hydrating, and a container from a document that never
      // installed them hydrates against a different `document` than the runtime
      // sees.
      const dom = await ensureDom()
      if (!dom.ok) return { ssrParity: skipped('no-dom', dom.reason) }
      const container = dom.env.document.createElement('div')
      const clientContainer = dom.env.document.createElement('div')

      // Render + hydrate + client mount run framework code the plain mount
      // never reaches (the hydrate walker's prop path, above all), so their
      // `[Pyreon]` warnings are this check's to report — not the terminal's.
      // So are the requests it closes: a loader that only runs on the server has
      // no other check to be reported on.
      const { whileVerifying } = await loadRequestGuard()
      const requests: SeenRequest[] = []
      const scope = { allowRequests: options.allowRequests, seen: requests, name: ctx.scenario.id }
      const { result, warnings } = await withFrameworkWarnings(() =>
        whileVerifying(scope, () =>
          checkSsrParity(runtime, component, ctx.scenario.args ?? {}, container, clientContainer, options.wrapper),
        ),
      )
      const parity = withSuppressedRequests(result, requests)
      if (warnings.length === 0) return { ssrParity: parity }

      return {
        ssrParity: {
          ...parity,
          findings: [
            ...(parity.findings ?? []),
            ...warnings.map((w) => frameworkWarningFinding(w, 'rendered to a string and hydrated')),
          ],
        },
      }
    },
  }
}
