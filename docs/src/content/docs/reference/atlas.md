---
title: "@pyreon/atlas — API Reference"
description: "AI-native component workbench — derives, verifies, and serves a machine-readable component catalog"
---

> **Generated** from `atlas`'s `src/manifest.ts` — the same source that powers `llms.txt` and MCP `get_api`. Do not edit this page by hand; edit the manifest. For the conceptual guide, see [atlas](/docs/atlas).

Atlas inverts Storybook’s authoring-first model: your components and their TypeScript types are the source of truth, and Atlas DERIVES the catalog — controls inferred from props, scenarios generated from variant axes (rocketstyle dimensions included), and a six-check verify verdict per scenario (a11y, interaction, leak, SSR parity, reactivity coverage, snapshot). `atlas scan` writes `atlas-catalog.json` + `atlas-agent-guide.md` (the machine-readable surface an AI assistant consumes), `atlas dev` serves a zero-config workbench — a `@pyreon/zero` app shipped in the package, run with zero's dev mode over the real Pyreon compiler — and `atlas verify-browser` runs the browser half of verification in real Chromium. Authoring is opt-in, not required: an `atlas.config.ts` can add a theme, a wrapper, presets (viewports / locales / roles), and authored scenarios with `play` interaction scripts.

## Multiplatform

**Tier:** Web-only — the browser package; the native story is stated below

the component workbench — dev tooling that runs in a browser, not app runtime

See [Multiplatform](/docs/multiplatform) for the capability matrix and [Multiplatform libraries](/docs/multiplatform-libraries) for every package's tier.

## Features

- Derived catalog: controls inferred from prop types, scenarios generated from variant axes (rocketstyle dimensions resolved through the project theme)
- Five-check verify verdict per scenario — a11y, interaction (play scripts or auto click-walk), REAL leak check (reactive-graph accumulation past GC), reactivity coverage, visual snapshot
- Machine-readable output: atlas-catalog.json + atlas-agent-guide.md, written for AI assistants as first-class consumers
- Zero-config workbench (`atlas dev`): real Vite + the real Pyreon compiler, the Pyreon app shell (catalog with one verdict dot per component, a scenario strip, the canvas, and 13 panels — Controls, Schema (where every control comes from, new props marked as added), Actions, A11y with on-demand axe-core, Perf, Permissions (every role side by side, judged against its policy), Query, Store, Update cause, Reactive coverage (every DOM binding by name — `aria-busy ← loading` — with kind, fires and covered / never fired / rebuilt, plus the % bar; control edits update the preview in place so bindings really fire), Lens (with a Fix: line), Canvas (incl. centered / padded / fullscreen layout), Addons), autodocs, and a catalog drawer below 860px
- Theme follows the shared Pyreon preference (`localStorage['pyreon-theme']`, else `prefers-color-scheme`), applied before first paint; the chrome palette lives in one file (`CHROME_PALETTES`, emitted as CSS custom properties) and passes 4.5:1 in both modes; `?embed` renders the bare app for an iframe (no theme toggle, no storage writes)
- Browser verification (`atlas verify-browser`): reactive coverage measured on the page’s own devtools bridge + axe-core accessibility run per scenario (merged into the `a11y` verdict; `--no-axe` / `--axe-min-impact`; a run that cannot happen is a skip with its reason, never a pass) + snapshot baselines (own pixel diff that forgives nothing, `<id>.diff.png` on a failure), merged into the catalog
- Authoring opt-in via atlas.config.ts: theme, wrapper (in the workbench it also receives each render’s appearance as `mode`/`dark`/`brand` accessors — forward `mode` to your provider or the dark workbench shows components in light mode), presets (viewports/locales/roles), authored scenarios with step-labelled `play` functions (args stay live — a render-prop child or an h() tree reaches the canvas intact, and an authored Default is the base of every derived scenario), `matrix` (axis fan by default, full cross-product opt-in), `parts` (a part renders inside its parent) and `browserOnly` (an overlay that returns null where isServer is true)
- A scenario that mounts NO DOM fails the interaction check with `empty-render` — "mounts, clicks and unmounts without throwing" is true of an empty container, and this is the check that is not
- The requests of components are closed while they are verified (scan and browser): everything but GET/HEAD to the workbench’s own origin fails like a lost connection and is reported by method, origin and path (`requests-suppressed`); `allowRequests` in the config or `--allow-requests` opens an origin
- Honest verdicts by construction: three states (verified/failing/unverified), red scan = red exit, partial browser coverage named per scenario

## Complete example

A full, end-to-end usage of the package:

```tsx
// atlas.config.ts — ALL of this is optional; scan/dev work with none of it.
// Named exports, plain values, no JSX (the scan imports this file under
// whatever runtime it runs — see the workshop's atlas.config.ts).
export const presets = {
  viewports: [
    { id: 'full', label: 'Full', width: null },
    { id: 'kiosk', label: 'Kiosk', width: 900 },
  ],
  locales: [
    { id: 'en', label: 'English' },
    { id: 'ar', label: 'Arabic', dir: 'rtl' as const },
  ],
  roles: [
    { id: 'anonymous', label: 'Anonymous', hint: 'nothing granted' },
    { id: 'ops', label: 'Ops', grants: ['posts.delete'] },
  ],
}

export const scenarios = {
  Button: [
    {
      name: 'Triple click',
      args: { label: 'Storm target' },
      play: async ({ root, step }: { root: Element; step: (n: string, r: () => void | Promise<void>) => Promise<void> }) => {
        await step('find the button', () => {
          if (!root.querySelector('button')) throw new Error('no button')
        })
        await step('click it three times', () => {
          const target = root.querySelector<HTMLButtonElement>('button')!
          for (let i = 0; i < 3; i += 1) target.click()
        })
      },
    },
  ],
}

// A project can also export `theme` (resolves rocketstyle dimension axes)
// and `wrapper` (the providers your components genuinely need to mount).

// Then:
//   bunx @pyreon/atlas scan .            → atlas-catalog.json + atlas-agent-guide.md
//   bunx @pyreon/atlas verify Button     → re-check ONE component; says WHICH check failed
//   bunx @pyreon/atlas dev .             → the workbench at localhost:5210
//   bunx @pyreon/atlas verify-browser .  → coverage + snapshot verdicts in Chromium
```

## Exports

| Symbol | Kind | Summary |
| --- | --- | --- |
| [`atlas scan`](#atlas-scan-function) | function | Discover components (static TS scan + rocketstyle runtime detection), derive controls and variant scenarios, MOUNT each… |
| [`atlas check`](#atlas-check-function) | function | Validates a PROPOSED usage against the catalog's already-derived contract — catches the value that typechecks in JS but… |
| [`atlas verify`](#atlas-verify-function) | function | Re-check ONE component and report WHICH check failed and why — the write → verify → fix loop, for a person or an agent… |
| [`VerifyFinding`](#verifyfinding-type) | type | One thing a verify check found — catalog `version: 2`. |
| [`atlas dev`](#atlas-dev-function) | function | Boot the workbench: the workbench is a `@pyreon/zero` app shipped in the package (`app/`: `/` and `/:component` file… |
| [`atlas build`](#atlas-build-function) | function | Compile the workbench into a STATIC, deployable site — the same derived catalog `atlas dev` serves, as plain files for… |
| [`atlas verify-browser`](#atlas-verify-browser-function) | function | The browser half of verification, in real Chromium (playwright-core is an OPTIONAL peer — scan/dev work without it). |
| [`createAtlas`](#createatlas-function) | function | The programmatic pipeline factory behind the CLI: `discover → decorate → verify → graph`, plugin-driven. |
| [`defineAtlas`](#defineatlas-function) | function | Identity helper for a typed `createAtlas(...)` options object — returns its argument unchanged, purely for editor DX… |
| [`atlas init`](#atlas-init-function) | function | Writes the config the workspace already implies — the ONE file you author by hand. |
| [`AtlasConfig.projects (monorepo — one site, several packages)`](#atlasconfigprojects-monorepo-one-site-several-packages-type) | type | Scan several packages into ONE catalog, each filed under its own `name` (the sidebar reads `Core/Forms/Button`). |
| [`AtlasConfig.scenarios (authored scenarios + play)`](#atlasconfigscenarios-authored-scenarios-play-function) | function | Authored scenarios in `atlas.config.ts`, keyed by component name. |

## API

### `atlas scan` `function`

```ts
atlas scan [dir] [--no-mount] [--check] [--allow-requests <origins|all>]
```

Discover components (static TS scan + rocketstyle runtime detection), derive controls and variant scenarios, MOUNT each scenario (real module load through a Vite-powered loader) and run the node half of the verify pipeline — a11y (static), interaction (mount + play/click-walk), a REAL leak check (reactive-graph accumulation across repeated mounts, past GC), and SSR-PARITY (`renderToString` + hydrate, asserting the runtime reported no mismatch AND the hydrated DOM equals a fresh client mount — two oracles because SSR and hydrate can agree on the same wrong DOM). Parity skips with a reason when `@pyreon/runtime-server` is absent, and is blind to `typeof window` branching because both renders share one process. While it mounts and clicks, the requests of components are CLOSED (`fetch`, `XMLHttpRequest`, `WebSocket`, `EventSource`, `sendBeacon` and every connection made through Node’s `http`, `https`, `http2`, `net` and `tls`; not UDP, worker threads, child processes or, under Bun, `Bun.fetch`): each fails like a lost connection, so the component shows its failure state, and a `requests-suppressed` finding names its method, origin and path; `allowRequests: ["https://sandbox.example.com"]` in the config (or `--allow-requests <origin,origin|all>`) opens an origin. A module that waits for a closed request at its top level (`await fetch(…)`) cannot load: its checks skip with `load-needs-request`, which names the request. Writes `atlas-catalog.json` (every component, control, scenario, and verdict) and `atlas-agent-guide.md` (the AI-consumable summary). Exits non-zero when any scenario FAILS — wiring the scan into CI gates the catalog. `--no-mount` keeps the scan purely static (no project code executes). `--check` turns the scan into a RATCHET: it compares against the COMMITTED `atlas-catalog.json` instead of rewriting it (a ratchet that overwrites its own baseline compares a run to itself and can never report a regression again) and exits non-zero on a REGRESSION or a NEW failure (a check failing that did not fail in the committed catalog, a failing new scenario included); failures the committed catalog already has are carried over and named, not counted, so `--check` can be adopted on a catalog that is not green yet. A check that STOPPED RUNNING counts as a regression — that is the case absolute counts cannot catch, because losing coverage makes the numbers improve: delete a wrapper and every mount-dependent check drops to skip, so `2 failing` becomes `0 failing` and a broken catalog reads as fixed. A missing or unreadable baseline is exit 0 with a note, never a failure — making the first `--check` run red for everybody is how a ratchet gets disabled on day one.

**Example**

```tsx
$ atlas scan . --no-mount --no-write
atlas scan · . · static (--no-mount)

  components   6
  scenarios   22  2 failing · 12 verified · 8 unverified
  checks      a11y 12/14 ✗
  not run     interaction, ssrParity, leak — mounting is disabled for this run (`--no-mount`) — the
              scan stayed static
              reactivityCoverage, snapshot — browser-only — run `atlas verify-browser` to measure
              this (a Node scan cannot)

  ! 3 file(s) export something PascalCase that produced no component:
    3× a chained/member call — rocketstyle chains are found by the runtime pass (needs `theme` in
      your config); other member-call wrappers are not unwrapped
      · src/components/Chip.tsx — Chip
      · src/components/Stack.tsx — Stack
      · src/demo-catalog.tsx — DemoButton, DemoBadge, IconDot
    Not necessarily wrong — a provider, a schema or a const belongs here too.
    But a component you expected in the catalog would show up in this list.

  ✗ 2 failing scenarios
  ✗ button--empty  Button
     ✗ a11y [missing-accessible-name] · missing accessible name: "label" is empty
        ↳ src/components/index.tsx
        fix: Give "label" a non-empty value, or an aria-label if the text is genuinely decorative.
  ✗ badge--empty  Badge
     ✗ a11y [missing-accessible-name] · missing accessible name: "label" is empty
        ↳ src/components/index.tsx
        fix: Give "label" a non-empty value, or an aria-label if the text is genuinely decorative.
  Run atlas verify <Component> to re-check one component on its own.

✗ 2 failing scenarios · 12 verified · 8 unverified · 6 components · 137 ms
```

**Common mistakes**

- Treating "verified" as a default — a scenario is verified only when a check actually RAN and passed; `checked: 0` renders as unverified, never smoothed into a pass
- Reading `N verified` as "everything was checked" — it is a scenario count, not a check count. The `checks` row is the one that says which of the six ran, and a package without `@pyreon/runtime-server` resolvable reports 1090/1090 verified having run only two of them
- Running the scan without the project theme in `atlas.config.ts` for rocketstyle components — dimension axes resolve empty and the variant scenarios collapse to defaults
- Expecting the leak check under plain `node` — it needs a GC hook (`bun`, or `node --expose-gc`); without one it reports skip, not pass
- Expecting reactivityCoverage/snapshot verdicts from the scan — those are browser-only claims; run `atlas verify-browser` to earn them
- Reading a `--check` run that reports FEWER failures as an improvement without looking at the ratchet line — fewer failures is exactly what losing a check produces, and only the diff distinguishes "fixed" from "no longer measured"

**See also:** `atlas verify` · `atlas verify-browser` · `createAtlas`

---

### `atlas check` `function`

```ts
atlas check <Component> ['{"prop":"value"}'] [--cwd <dir>]
```

Validates a PROPOSED usage against the catalog's already-derived contract — catches the value that typechecks in JS but renders silently wrong (`state="primry"` against a select-kind prop whose real options are `primary`/`secondary`/`danger`), an unknown prop name, or a value of the wrong TYPE. Reads the COMMITTED `atlas-catalog.json` rather than re-scanning, deliberately: a check must be instant and must agree with the exact answer the workbench and agent guide already gave — a rescan here could silently disagree with the catalog an agent was handed moments earlier. Every unresolved prop / unmatched value gets a `did you mean` suggestion (edit-distance nearest match) for the same reason a typo'd component name does. Missing required props are reported when the args object omits them, even with no args at all. Exits non-zero on any finding, so it is safe to wire into a pre-commit hook or a CI step gating a generated-usage PR.

**Example**

```tsx
$ atlas check Button '{"state":"primry"}'
Button: 1 problem(s):
  · `state` must be one of `primary`, `secondary`, `danger` — got `primry` — did you mean `primary`?

$ atlas check Input
Input: 1 problem(s):
  · `label` is required and was not supplied  # omitted args → missing-required findings only
```

**Common mistakes**

- Running `atlas check` before ever running `atlas scan` — there is no catalog to check against, so it fails with "Run atlas scan first" rather than a usage verdict
- Expecting `atlas check` to catch a REGRESSION since the last scan — it validates the ARGS you pass against the LAST-WRITTEN catalog; it does not itself re-derive anything, so a source change needs a fresh `atlas scan` before checking against it means anything

**See also:** `atlas scan` · `atlas verify`

---

### `atlas verify` `function`

```ts
atlas verify [Component] [--cwd <dir>] [--json] [--check]
```

Re-check ONE component and report WHICH check failed and why — the write → verify → fix loop, for a person or an agent iterating on a single component. Discovery still walks the whole project (a component’s file is not known until it does), but decoration and verification — mounting, exercising, hydrating and GC-probing every scenario — run only for the match, so this is a question about one component rather than a whole-catalog scan with the answer filtered out at the end. Measured on `@pyreon/ui-components` (108 components, 1090 scenarios): 1.35s for a full scan against 0.90s scoped to one component’s 60 scenarios; the verify work drops ~18× but discovery dominates the residual, so treat this as a focus tool first and a speed tool second. Prints a per-check tally, the checks that did NOT run and why, and every failing scenario UNCAPPED with its findings. `--json` emits the same report as data for an agent to branch on. Never writes `atlas-catalog.json`: a scoped run holds one component, and writing that would replace the whole catalog. Exits non-zero on any failing check, on a name that matched nothing, and on a run where nothing could be verified at all.

**Example**

```tsx
$ atlas verify Button --no-mount
atlas verify Button · 1 component · 9 scenarios · static (--no-mount)

  scenarios  9  1 failing · 8 verified · 0 unverified
  checks     a11y 8/9 ✗
  not run    interaction, ssrParity, leak — mounting is disabled for this run (`--no-mount`) — the
             scan stayed static
             reactivityCoverage, snapshot — browser-only — run `atlas verify-browser` to measure
             this (a Node scan cannot)

  ✗ 1 failing scenario
  ✗ button--empty  Button
     ✗ a11y [missing-accessible-name] · missing accessible name: "label" is empty
        ↳ src/components/index.tsx
        fix: Give "label" a non-empty value, or an aria-label if the text is genuinely decorative.

✗ 1 failing scenario · 8 verified · 0 unverified · 141 ms
```

**Common mistakes**

- Reading exit 0 as "checked and clean" without the `checks:` line — a run where nothing could be examined exits NON-zero for exactly this reason, but a run where only two of six checks were available exits 0 and the tally is what says so
- Expecting a scoped run to refresh `atlas-catalog.json` — it deliberately never writes; a one-component catalog would replace the real one and silently break the agent guide, the MCP tools and `atlas check` for every other component until the next full scan
- Passing a directory as the first positional — the first positional is the COMPONENT (matching `atlas check`); the directory is `--cwd`
- Assuming a typo degrades gracefully — an unmatched name is a non-zero exit with suggestions, precisely because filtering to nothing otherwise reports "0 scenarios, 0 failing", which reads as a pass
- Pattern-matching a finding's MESSAGE instead of its `code` — the message is prose and free to be reworded between releases; the code is the stable contract, and each finding also carries a `fix` naming the one thing to change
- Expecting an ambiguous bare name to pick one — a name matching several components across projects REFUSES and names the candidate keys, the same rule the graph and the MCP tools apply

**See also:** `atlas scan` · `atlas verify-browser` · `VerifyFinding`

---

### `VerifyFinding` `type`

```ts
interface VerifyFinding { code: FindingCode; message: string; fix?: string }
```

One thing a verify check found — catalog `version: 2`. `code` is a STABLE identifier for the CLASS of failure (`hydrate-threw`, `missing-accessible-name`, `reactive-nodes-retained`, `ssr-render-threw`, `reactive-nodes-retained`, plus codes for every reason a check did not run: `browser-only`, `no-dom`, `no-gc-hook`, `no-ssr-renderer`, `not-run`, `nothing-to-check`); `message` is prose; `fix` names the ONE concrete thing to change, and is present only when there is one — a finding that cannot name a single next step omits it rather than inventing one. The fix travels WITH the finding rather than living in a lookup table a consumer has to know to consult, so the agent guide, the MCP tools and `atlas verify --json` all carry the actionable half without a second call. Codes are permanent once shipped: a reworded message is a patch, a renamed code is a breaking change. Findings were plain strings at catalog `version: 1`, which meant an agent could only pattern-match a sentence — the MCP server now refuses a v1 catalog by version rather than rendering blanks for every finding.

**Example**

```tsx
{
  code: 'missing-accessible-name',
  message: 'missing accessible name: "label" is empty',
  fix: 'Give "label" a non-empty value, or an aria-label if the text is decorative.',
}
```

**Common mistakes**

- Branching on `message` — it is prose, and rewording it is a patch-level change; branch on `code`
- Expecting every finding to carry a `fix` — one is present only when a single concrete next step exists, because a confident wrong instruction costs more than none
- Reading a `version: 1` catalog with code that expects objects — every finding renders blank rather than erroring, which is why the loader refuses by version

**See also:** `atlas verify` · `atlas scan`

---

### `atlas dev` `function`

```ts
atlas dev [dir] [--port=5210]
```

Boot the workbench: the workbench is a `@pyreon/zero` app shipped in the package (`app/`: `/` and `/:component` file routes under one `_layout`, every route `renderMode = 'spa'`), served by zero's dev mode with the real Pyreon compiler over your source, so `/<component>/` is a real URL in dev exactly as on the built site. Needs `vite`, `@pyreon/vite-plugin` and `@pyreon/zero` (optional peers; `atlas scan` needs none). Your components are imported by absolute path, so the project's own `src/routes` and `index.html` are never served. It gives you a derived catalog in the sidebar (nested by directory), live controls (bool/string/number/color editors), canvas addons (viewport / background / zoom / measure overlay / pseudo-state force), an A11y panel with on-demand axe-core, autodocs pages, an Actions log, and the Reactivity Lens. Components in files that import `@pyreon/atlas` are treated as workbench HOSTS and excluded from the nav (import-specifier match, never substrings). Every @pyreon package any workspace package declares or links is kept out of Vite’s dependency optimizer and deduped, so a framework package only a COMPONENT package depends on (not the root manifest) keeps ONE runtime instance on a cold node_modules/.cache/atlas-vite too — a raw + optimized pair trips the singleton sentinel and the first preview fails to load.

**Example**

```tsx
$ atlas dev . --port=5210
atlas dev: 10 component(s) → http://localhost:5210/
```

**Common mistakes**

- Expecting authored `play` functions to run on DERIVED catalogs in the workbench — play crosses no JSON boundary; the ▶ button appears for hand catalogs, and derived play scripts run in `atlas scan` / the verify pipeline
- Styling per-instance frames with inline styles — the workbench styles through the Element `css` prop channel (hashed classes); custom viewport widths ship zero inline styles

**See also:** `atlas scan`

---

### `atlas build` `function`

```ts
atlas build [dir] [--out <dir>] [--title <text>] [--base <path>]
```

Compile the workbench into a STATIC, deployable site — the same derived catalog `atlas dev` serves, as plain files for Pages / Netlify / Cloudflare / S3, with no server component. Crucially it BAKES the two node-answered panels: the Docs source block and the Reactivity Lens read files and run the TypeScript compiler API, neither of which can run in a page, so the build precomputes them per component and ships the answers as data — the Lens still reports real per-expression live/static verdicts on a fully static page. An answer that genuinely cannot be computed bakes its REASON, so the panel says what is wrong instead of surfacing a network error about a request that was never going to work. `--out` defaults to `atlas-dist` and a RELATIVE `--out` resolves against the scanned project, not your shell — `atlas build packages/ui --out site` writes `packages/ui/site`, the same base Vite uses for `outDir` and the same place `atlas scan` writes its catalog. Pass an absolute path when you want it elsewhere; the resolved directory is always printed. It is the SAME zero app `atlas dev` serves, built by zero's SSG pass with `ssg.paths` naming `/` plus one path per component: every route is `spa`, so each page is the client shell written at its own path (plus a `404.html` shell). That makes `/button/` a real page on a plain file server — pasteable, bookmarkable, and readable back by the workbench from its own path (the component leaves the query string, so the two can never disagree). Real URLs, not prerendered pages: the body is empty until JS runs. `--base` must be absolute; a relative one is refused before any work. `--base` is for a subdirectory deploy (`--base /my-repo/` for a GitHub Pages project site); `--title` wins over `atlas.config.ts`’s `title`. Fails loudly when discovery finds nothing rather than deploying an empty site.

**Example**

```tsx
$ atlas build . --out docs/components --title "Acme DS"
atlas build: 10 component(s) → /repo/docs/components
  title: Acme DS
```

**Common mistakes**

- Assuming a plain `vite build` of the workbench is equivalent — it produces a site that LOOKS complete while the Docs source block and the Reactivity Lens are permanently dark, because nothing baked their node-only answers
- Deploying to a subdirectory without `--base` — assets are requested from the domain root and every one 404s, leaving a blank page with no error on the page itself
- Passing a RELATIVE `--base` (`./`) — refused before any work: each component page lives in its own directory, so relative asset URLs and the workbench router would resolve against the wrong path; pass `/` or `/my-repo/`
- Expecting `pages.<name>.title` to rename the component — it is a DISPLAY label only; the usage snippet, the source/Lens lookup and an agent’s import all use the real `name`, which is exactly why the two are separate fields
- Expecting `pages.<name>.order` to sort across groups — it pins a component within its OWN group; a cross-group sort would scramble the tree from a single config line
- Expecting `--dir` to apply when `atlas.config.ts` declares `projects` — the declared roots win, because a monorepo that listed its packages meant it and silently scanning `src` instead would emit an empty site

**See also:** `atlas dev` · `atlas scan`

---

### `atlas verify-browser` `function`

```ts
atlas verify-browser [dir] [--update-snapshots] [--no-snapshots] [--no-axe] [--axe-min-impact <level>] [--settle-ms <ms>] [--settle-timeout <ms>] [--max-diff-pixels <n>] [--allow-requests <origins|all>]
```

The browser half of verification, in real Chromium (playwright-core is an OPTIONAL peer — scan/dev work without it). Boots the workbench, drives every derived scenario through the workbench model, measures reactive coverage on the page’s own devtools bridge (the components’ actual reactivity instance — a NEW-NODE diff so workbench chrome never pollutes the numbers), runs axe-core on each scenario’s live preview and merges it into the `a11y` verdict (violations fail it with `axe-violation` findings; axe’s needs-a-human items surface as `axe-incomplete`; a run that errors is a skip with the reason — never a pass; the scan’s static name check is kept and either side failing fails the verdict; `--no-axe` leaves the static verdict, `--axe-min-impact` filters by impact), screenshots the preview against per-scenario baselines under `atlas-snapshots/` (every pixel of another colour counts — its own PNG codec + diff, no image dependency), and merges both verdicts back into `atlas-catalog.json`. The click-walk DRIVES handlers without FOLLOWING them: anchor navigation, `<a download>`/`mailto:`, form submit/reset, `window.open`, `alert`/`confirm`/`prompt`, `history.pushState` and `form.submit()` are suppressed in-page while the handlers still run (reported as `interaction-side-effects-suppressed` on the pass), and what no guard can stop (`location.assign`/`location.href =`) is caught from outside — that scenario’s coverage is a skip with a `navigated-away` finding naming the destination, the workbench is reloaded, and the run continues (the summary lists them). The requests of the page, its frames and its workers are closed as well: only GET and HEAD to the workbench’s own origin, `data:` and `blob:` go through, every step of a redirect is judged by itself, everything else fails like a lost connection and is named in a `requests-suppressed` finding (method, origin, path); `allowRequests` in the config or `--allow-requests` opens an origin. Needs playwright-core 1.48 or newer. Capture is gated on READINESS: after the click-walk the runner waits until the preview has been unchanged (DOM mutations, element geometry, each `<canvas>`’s pixels; images/fonts loaded, no `<video>` playing) for `--settle-ms` (default 300; static previews with no canvas/video/image need at most 100) bounded by `--settle-timeout` (default 5000), because a one-frame wait records a JavaScript `requestAnimationFrame` animation mid-flight — Playwright’s `animations: 'disabled'` only fast-forwards CSS/Web Animations (finite ones are finished and infinite ones paused during the wait, the same normalisation). A preview still changing at the cap — an endless loop — is NOT screenshotted and records no baseline: its snapshot check FAILS with a `capture-unsettled` finding naming what kept changing, the summary lists it, and the exit code is non-zero. Coverage is a MEASUREMENT, not a threshold gate: pass means measured, and the findings carry the numbers. Baselines are written only with `--update-snapshots`; every other run compares, and any pixel that differs fails the scenario: the message names their number, and `<id>.actual.png` plus a `<id>.diff.png` (differing pixels red) are written. `--max-diff-pixels <n>` allows that many per scenario (default 0; a number, not a share of the image). Record baselines on the same system that compares them. A scenario without a baseline is NOT compared: a skip with `baseline-missing`, named in the summary. Stored baselines of no scenario are named. `--no-snapshots` takes no screenshots. Exits non-zero on a visual diff, when no scenario had a baseline to compare with, and when there was no scenario at all — axe violations land in the catalog verdict, not the exit code.

**Example**

```tsx
$ atlas verify-browser .
atlas verify-browser: 26 scenario(s) — coverage measured on 26, axe-core run on 26 (2 with violations), 26 screenshot(s) compared, 0 visual diff(s).
  → atlas-catalog.json
```

**Common mistakes**

- Committing `atlas-snapshots/` across machines — baselines are machine-specific (font antialiasing); gitignore them and record them per environment with `--update-snapshots` (in CI: on main, kept in the cache)
- Running `verify-browser` in CI without stored baselines — nothing can be compared, so the run exits non-zero; record them on main and restore them for pull requests, or pass `--no-snapshots`
- Comparing with baselines from another system — a Mac and a Linux runner draw the same text with different pixels, so every scenario fails; record them where they are compared, instead of raising `--max-diff-pixels` until it passes
- Reading "100% of 0 reactive nodes" as broken — a genuinely static scenario creates no reactive nodes and the finding says so explicitly
- Reading a skipped a11y verdict after `verify-browser` as covered — when axe could not run (or `--no-axe` was passed) the a11y verdict is still only the static name check, and the finding says so
- Expecting a component that navigates on click to be measured — `location.assign` cannot be stubbed in Chromium, so that scenario is skipped with `navigated-away` (route through the router instead); anchors, forms, popups and dialogs are neutralised and DO get measured
- Expecting a component that loads its data, images or fonts from another origin to show them in its snapshot — those requests are closed, so it shows its failure state; answer them with a mock in the `wrapper`, or list the origin in `allowRequests`
- Treating not-drivable scenarios as failures — components living in workbench-host files can’t be driven through the dev nav; the summary names them and their browser verdicts stay skip

**See also:** `atlas scan`

---

### `createAtlas` `function`

```ts
(options?: { plugins?: AtlasPlugin[]; preset?: "recommended" | "none" }) => Atlas
```

The programmatic pipeline factory behind the CLI: `discover → decorate → verify → graph`, plugin-driven. The recommended preset bundles the built-in plugins (controls inference, variant matrix, mount/interaction/leak verification). Pass `preset: "none"` when you assemble the plugin list yourself — appending the recommended bundle on top of an explicit list runs duplicate plugins whose default verdicts can overwrite real ones.

**Example**

```tsx
import { createAtlas } from '@pyreon/atlas'

const atlas = createAtlas()            // recommended preset
const graph = await atlas.build()      // discover → decorate → verify → graph
graph.search('button')                 // Catalog Graph queries
```

**Common mistakes**

- Passing an explicit plugin list WITHOUT `preset: "none"` — the recommended bundle is appended a second time and a duplicate mount plugin’s empty-graph default verdict can overwrite the real one

**See also:** `atlas scan`

---

### `defineAtlas` `function`

```ts
defineAtlas(config: AtlasConfig): AtlasConfig
```

Identity helper for a typed `createAtlas(...)` options object — returns its argument unchanged, purely for editor DX (autocomplete + type-checking on `plugins` / `preset` / `baseArgs` / `matrix` / `cwd` / `focus`) when the object is built up in its own module instead of inlined at the `createAtlas()` call site.

**Example**

```tsx
import { defineAtlas, createAtlas } from '@pyreon/atlas'

const options = defineAtlas({ preset: 'recommended', matrix: 'axes' })
const graph = await createAtlas(options).build()
```

**Common mistakes**

- Reaching for this to type `atlas.config.ts` / the `pyreon.config.ts` `atlas:` section — that file-level convention (`title`, `projects`, `pages`, `scenarios`, `wrapper`, `presets`, `theme`, `parts`, `browserOnly`, `allowRequests`, `ignore`) is a WIDER, separate shape the CLI loads dynamically; `defineAtlas`'s `AtlasConfig` is specifically the `createAtlas()` programmatic-API options bag and does not carry those fields

**See also:** `createAtlas` · `AtlasConfig.projects (monorepo — one site, several packages)`

---

### `atlas init` `function`

```ts
atlas init [dir] [--force] [--dry-run] [--title <text>]
```

Writes the config the workspace already implies — the ONE file you author by hand. Atlas works with zero config for a plain single-package library (`atlas scan` and `atlas dev` need no config file), but the first thing anyone wants to do after that is adjust a guess: rename a monorepo project group, drop an internal package, pin an order. `atlas init` detects the workspace's packages (populating `AtlasConfig.projects` for a monorepo), guesses a site `title` from the root `package.json` name, and writes `pyreon.config.ts` with every OTHER optional field present but commented out — `wrapper`, `pages`, `scenarios`, `matrix`, `parts`, `browserOnly`, `allowRequests` — so the file is self-documenting. Nothing regenerates it after; it is yours to edit. It writes no story files by design — components, controls and scenarios stay derived from source.

**Example**

```tsx
$ atlas init
atlas init: wrote pyreon.config.ts (2 project(s) detected)

$ atlas init --dry-run   # print instead of writing
$ atlas init --force     # overwrite an existing config
```

**Common mistakes**

- Expecting `atlas init` to be required — it is a convenience for adjusting the auto-detected project list and documenting the optional fields; `atlas scan`/`atlas dev` work with no config file at all
- Running it a second time expecting an incremental update — `--force` OVERWRITES the whole file; hand edits are lost unless you diff first

**See also:** `createAtlas` · `AtlasConfig.projects (monorepo — one site, several packages)`

---

### `AtlasConfig.projects (monorepo — one site, several packages)` `type`

```ts
projects?: { name: string; dir: string }[]
```

Scan several packages into ONE catalog, each filed under its own `name` (the sidebar reads `Core/Forms/Button`). `atlas dev`, `atlas scan` and `atlas build` all follow it, and `--dir` is ignored when it is set. The case it exists for: two packages may both export a `Button`. A component’s IDENTITY becomes `project/Name` (`componentKey`), so both survive — in the catalog, in the sidebar, and in their scenario ids (`core-button--…` vs `admin-button--…`, which otherwise collide in atlas-catalog.json, in the verify verdicts, and in the snapshot filenames). Its `name` is untouched, because `Button` is what you import in both packages and the machine surface an agent reads must say so. Where a bare name becomes ambiguous, Atlas REFUSES and names the candidates rather than picking one. `pages` and authored `scenarios` accept either form — `'Core/Button'` targets one package, a bare `'Button'` applies wherever it is unambiguous (and to BOTH when it is not). A single-package project sets no `project`, so every derived key, id and group is byte-identical to a scan without this.

**Example**

```tsx
export default {
  title: 'Acme Design System',
  projects: [
    { name: 'Core', dir: 'packages/core/src' },
    { name: 'Admin', dir: 'packages/admin/src' },
  ],
  pages: { 'Admin/Button': { title: 'Button (admin shell)' } },
}
```

**Common mistakes**

- Expecting `graph.get("Button")` to return something in a workspace where two packages export one — an ambiguous bare name resolves to `undefined` ON PURPOSE; ask for `Core/Button`. Returning the first match is how the original silent-collapse stayed invisible
- Giving two projects the same `name` — their components would key identically, reintroducing the exact collapse `project` prevents (rejected at config load)
- Putting a `/` in a project `name` — it is the key separator, so the resulting `A/B/Name` is ambiguous to read and nests a group level the author did not mean (rejected at config load)
- Keying `pages` or `scenarios` by a bare shared name and expecting it to hit one package — it applies to EVERY component with that name; use the `project/Name` form to target one
- Assuming `--dir` still narrows the scan — declared `projects` replace it entirely

**See also:** `atlas build` · `atlas dev`

---

### `AtlasConfig.scenarios (authored scenarios + play)` `function`

```ts
Record<string, { name: string; args?: Record<string, unknown>; play?: PlayFn }[]>
```

Authored scenarios in `atlas.config.ts`, keyed by component name. Authored entries are prepended and WIN over generated scenarios with the same id. A `play` function receives `{ root, step }` — `root` is the mounted scenario’s container, `step(name, run)` labels each phase; a throw fails the interaction check naming the exact step. Validated at load: unknown fields error with the correct field name.

**Example**

```tsx
scenarios: {
  Button: [{
    name: 'Submit flow',
    args: { label: 'Save' },
    play: async ({ root, step }) => {
      await step('click', () => root.querySelector('button')!.click())
    },
  }],
}
```

**Common mistakes**

- Expecting `play` to serialize into `atlas-catalog.json` — functions never cross the JSON boundary; the catalog records the verdict the play run produced, not the script

**See also:** `atlas scan` · `atlas dev`

---
