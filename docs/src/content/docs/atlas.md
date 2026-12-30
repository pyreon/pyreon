---
title: Atlas
description: The AI-native component workbench — derives, verifies, and serves a machine-readable component catalog from your source.
---

<ProductPitch id="atlas" />

<LiveDemo id="atlas" />

`@pyreon/atlas` is a component workbench that inverts Storybook's model: **you don't author stories — Atlas derives them.** Your components and their TypeScript types are the source of truth. Atlas infers controls from prop types, generates scenarios from variant axes (rocketstyle dimensions included), verifies every scenario with a six-check pipeline, and writes the result as a machine-readable catalog that both humans (the workbench) and AI assistants (the agent guide) consume.

<PackageBadge name="@pyreon/atlas" href="/docs/atlas" />

## Installation

```bash
pyreon add @pyreon/atlas
bun add -d happy-dom vite @pyreon/vite-plugin @pyreon/runtime-server
```

The second line is for the checks that run your components: `happy-dom` gives them a DOM, Vite and its Pyreon plugin compile the `.tsx` files, and `@pyreon/runtime-server` renders each component on the server to compare it with the browser's result. Without them `atlas scan` still writes the catalog, and its report names each check that did not run.

Or run it through the CLI front door with zero setup — `pyreon atlas <cmd>` delegates to the project-local install.

### `atlas init` — write the config the workspace already implies

```bash
pyreon atlas init
# writes pyreon.config.ts (or prints it with --dry-run)
```

Atlas works with **zero config**: in a plain component library `atlas scan` and `atlas dev` need no config file. `atlas init` exists for the moment right after that: it detects your workspace's packages (a monorepo becomes `AtlasConfig.projects`), guesses a site title from the root `package.json` name, and writes a `pyreon.config.ts` with every optional field present but **commented out** — `wrapper`, `pages`, `scenarios`, `matrix`, `parts`, `browserOnly` — so the file documents its own options instead of you having to look them up. It writes no story files and there is no `--generate-stories`: components, controls, and scenarios stay derived from source.

`--force` overwrites an existing config; `--dry-run` prints what would be written instead of writing it; `--title <text>` overrides the guessed site title.

**This `pyreon.config.ts`'s `atlas:` section is a DIFFERENT, wider shape than the `AtlasConfig` type `@pyreon/atlas` exports for `createAtlas(...)`** — the file convention accepts `title` / `projects` / `pages` / `scenarios` / `wrapper` / `presets` / `theme` / `parts` / `browserOnly` / `ignore`, none of which are part of the programmatic `createAtlas()` options bag. See [Configuration](#configuration-atlasconfigts) below for the full field list.

## The commands

### `atlas scan` — derive + verify the catalog

```text
$ pyreon atlas scan . --no-mount --no-write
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

The **`checks` row is the one to read**. `42 verified` counts *scenarios*, not checks — a package where `@pyreon/runtime-server` does not resolve can report every scenario verified having run only two of the six. The tally says which ran, which failed, and the `not run` rows say why the rest did not.

The scan discovers components (static TypeScript scan + rocketstyle runtime detection), derives controls and scenarios, **mounts every scenario** through a real module loader, and runs the node half of the verify pipeline. It writes two artifacts:

- **`atlas-catalog.json`** — every component, control, scenario, and verdict as data.
- **`atlas-agent-guide.md`** — the compact, prescriptive summary an AI assistant reads to know what exists, what's verified, and what's broken.

A failing scenario is a **red exit** — wire `atlas scan` into CI and the catalog gates itself. `--no-mount` keeps the scan static: no component module is imported, so no component code executes (`pyreon.config.ts` is still loaded). `--no-write` runs the scan without writing `atlas-catalog.json` or `atlas-agent-guide.md`.

### `atlas check` — validate a proposed usage

```bash
pyreon atlas check Button '{"state":"primry"}'
# Button: 1 problem(s):
#   · `state` must be one of `primary`, `secondary`, `danger` — got `primry` — did you mean `primary`?
```

Catches the value that **typechecks in JS but renders silently wrong** — a `select`-kind prop given a string outside its known options (`state="primry"`), an unknown prop name, or a value of the wrong TYPE for a control the catalog already knows the shape of. It reads the committed `atlas-catalog.json` rather than re-scanning — a check has to be instant, and it must agree with the answer the workbench and the agent guide just gave; a rescan here could disagree with the catalog an agent was handed moments earlier. Run `atlas scan` first (there is nothing to check against otherwise).

The first positional is the **component name** (matching `atlas verify`), the second is a JSON object of props to validate; omit it to check nothing but still report any MISSING required props. `--cwd <dir>` picks the project directory. Exits non-zero on any finding — safe to wire into a pre-commit hook or a CI step that gates a generated-usage PR.

### `atlas verify` — re-check one component

```text
$ pyreon atlas verify Button --no-mount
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

The **write → verify → fix loop**. Discovery still walks the project — a component's file is not known until it does — but mounting, exercising, hydrating and GC-probing run only for the match. On `@pyreon/ui-components` (108 components, 1090 scenarios) that is 1.35s for a full scan against 0.90s scoped to one component's 60; the verify work drops ~18× while discovery dominates the residual, so it is a **focus** tool first and a speed tool second.

Failing scenarios print **uncapped** here, unlike a whole-catalog scan — this is a question about one component, and truncating its answer would defeat the command.

`--json` emits the same report as data, which is what an agent branches on:

```jsonc
{
  "ok": false,
  "component": "Button",
  "verified": 14, "failed": 1, "unverified": 0,
  "tallies": [{ "key": "a11y", "pass": 14, "fail": 1, "skip": 0 }, /* … */],
  "failures": [{
    "id": "button--empty",
    "checks": [{
      "key": "a11y",
      "findings": [{
        "code": "missing-accessible-name",
        "message": "missing accessible name: \"label\" is empty",
        "fix": "Give \"label\" a non-empty value, or an aria-label if the text is genuinely decorative."
      }]
    }]
  }]
}
```

### Findings are structured

Every finding carries three things:

| field | what it is |
|---|---|
| `code` | A **stable** identifier for the class of failure — `hydrate-threw`, `missing-accessible-name`, `reactive-nodes-retained`. This is what you grep, quote in an issue, or branch on. Codes are permanent once shipped: a reworded message is a patch, a renamed code is a breaking change. |
| `message` | What happened, in prose. Free to be reworded. |
| `fix` | The one concrete thing to change — present only when there **is** one. A finding that cannot name a single next step omits it rather than inventing one. |

The `fix` travels **with** the finding rather than living in a lookup table a consumer has to know to consult, so an agent reading the agent guide, the MCP tools, or `--json` gets the actionable half without a second call.

This is catalog **`version: 2`**. A v1 catalog had plain-string findings; reading one with v2 code would render blanks for every finding, so the MCP server refuses it by version and tells you to re-run `atlas scan` rather than showing you a component with no failures.

Three things it deliberately refuses to do:

- **It never writes `atlas-catalog.json`.** A scoped run holds one component; writing it would replace the whole catalog and silently break the agent guide, the MCP tools and `atlas check` for everything else until the next full scan.
- **An unmatched name is a non-zero exit**, with suggestions — filtering to nothing otherwise reports "0 scenarios, 0 failing", which reads as a pass.
- **A run where nothing could be verified is a non-zero exit.** Zero failures is not a pass when zero checks ran.

The first positional is the **component** (matching `atlas check`); the directory is `--cwd`.

### `--check` — the ratchet

Both `atlas scan` and `atlas verify` take `--check`, which compares the run against the **committed** `atlas-catalog.json` instead of rewriting it:

```text
$ pyreon atlas scan . --check
…
  ✗ atlas --check: REGRESSED — 1 check(s) started failing
    ✗ counter--default — now failing: interaction

✗ regressed against the committed catalog (--check) · 1 failing scenario · 0 verified · 0 unverified
  · 1 component · 158 ms
```

Absolute counts answer *"how is it now"*. They cannot answer *"did I help"*, which is the question anyone iterating actually has — and the only signal an agent can use to decide whether to keep a change or back it out.

**A check that stops running counts as a regression.** This is the case counts structurally cannot catch, because losing coverage makes the numbers *improve*:

```text
# baseline: a mounted scan, committed
$ pyreon atlas scan . --check --no-mount
atlas scan · . · static (--no-mount) · ratchet (--check)

  components  1
  scenarios   3  1 failing · 2 verified · 0 unverified
  checks      a11y 2/3 ✗
  not run     interaction, ssrParity, leak — mounting is disabled for this run (`--no-mount`) — the
              scan stayed static
              reactivityCoverage, snapshot — browser-only — run `atlas verify-browser` to measure
              this (a Node scan cannot)

  ✗ atlas --check: REGRESSED — 6 check(s) stopped running
    ✗ button--default — no longer checked: interaction, leak (coverage lost — the failure did not go
      away, the check did)
    ✗ button--empty — no longer checked: interaction, leak (coverage lost — the failure did not go
      away, the check did)
    ✗ button--long-content — no longer checked: interaction, leak (coverage lost — the failure did
      not go away, the check did)

✗ regressed against the committed catalog (--check) · 1 failing scenario · 2 verified · 0 unverified
  · 1 component · 64 ms
```

Delete a wrapper from `atlas.config.ts` and every mount-dependent check drops to `skip`: the failures vanish, the counts improve, and the catalog looks better than it did. Losing coverage is the one way to "fix" a red catalog that must never read as green.

The exit code:

- **Non-zero on a regression**: a check that started failing, a check that stopped running, or a scenario that disappeared (a vanished component is how a whole catalog collapses to "0 failing"; a deliberate deletion or rename accepts the new baseline by re-running `atlas scan`).
- **Non-zero on a new failure**: a check that fails now and did not fail in the committed catalog, including a failing scenario the catalog does not have yet (a new component). The diff lists a new scenario as added, not as a regression, but its failure is still new red.
- **Zero for failures the committed catalog already has.** A check that failed in the baseline and still fails is the status quo, not a regression. The run says how many it carried over and does not fail on them, so `--check` can be adopted on a catalog that is not green yet.

Two more deliberate behaviours:

- **`--check` never writes the catalog.** A ratchet that overwrites its own baseline compares a run against itself and can never report a regression again.
- **A missing baseline is exit 0**, with a note. Making the very first `--check` run red for everybody is how a ratchet gets disabled on day one. With no baseline every failure is new, so a failing scenario still exits non-zero.

### Path aliases

Atlas reads `resolve.alias` out of your project's **own vite config** — so a component importing through `~/components/…` resolves without any Atlas configuration.

Atlas takes `resolve.alias` and the `compat` option of `pyreon()` ([below](#a-project-with-a-compat-layer)), never your plugins: it already runs the real `@pyreon/vite-plugin`, and a second copy would compile every component's JSX twice. `resolve.conditions` is deliberately not inherited either — Atlas resolves workspace packages through the `bun` condition on purpose.

If your vite config can't be loaded (it imports a plugin this command doesn't install, or reads env the workbench doesn't set), Atlas says so and you can declare aliases explicitly:

```ts
// atlas.config.ts
export const alias = { '~': './src' }
```

Explicit entries win — Vite matches in order, and these are placed first.

### A project with a compat layer

Since 0.63, Atlas reads the `compat` option out of your vite config and shows React, Preact, Vue, Solid and Svelte style components on that layer, as your app does:

```ts
// vite.config.ts
export default defineConfig({ plugins: [pyreon({ compat: 'react' })] })
```

`scan`, `verify`, `dev`, `build` and `verify-browser` all follow it, so `useState` and its relatives have their component, and a click in a play script updates the page. There is nothing to set in `atlas.config.ts`.

- **Run Atlas in the folder of the app.** One run has one layer, the one in the vite config of the folder where it starts. At the root of a workspace, an app with `compat` in `apps/shop` is found too, but it runs without its layer. In the same way, a Pyreon package below a folder with `compat` runs on that layer. Atlas prints a warning that names such packages: run `atlas verify` in each of them. A package without a vite config runs on the layer of the run.
- **A library that imports `react` itself**, such as zustand in a Preact app, fails in `scan` and `verify` if only an alias in your own vite config sends its import to the layer. They run in Node, which doesn't know the alias, so the library gets the real React. `verify-browser` and the workbench follow the alias. With `compat: 'react'` no alias is needed: such a library is on the layer everywhere.
- **A vite config that can't be loaded** has no `compat` option to read. Atlas prints a warning, and the components run without the layer.

**A component that fails to load no longer takes down the workbench.** Each component is imported individually and non-fatally, so a broken import degrades that component's canvas to an error card naming the real cause (`Cannot find module '~/shared/tokens'`) while every other component still renders.

### `atlas dev` — the workbench

```bash
pyreon atlas dev . --port=5210
```

The workbench is a `@pyreon/zero` app that ships inside `@pyreon/atlas` (`/` and `/:component` file routes under one layout), served by zero's dev mode with the real Pyreon compiler over your source. Your components are imported by absolute path, so your own `src/routes` and `index.html` are never touched. `atlas dev` and `atlas build` need `vite` (`^8.3.8`, the range `@pyreon/zero` requires; Vite 6 and 7 do not work), `@pyreon/vite-plugin` and `@pyreon/zero` as dev dependencies:

```bash
bun add -d vite @pyreon/vite-plugin @pyreon/zero
```

The workbench is the Pyreon app shell: a 48px top bar (Canvas / Docs / Lab, ⌘K search, the theme toggle), the **catalog** on the left, and in the main column the **scenario strip**, the **canvas** and the **13 panels** under it (the split is draggable, and ↑↓ on the divider). Below 860px the catalog becomes a drawer: a modal that takes focus, keeps Tab inside, and closes on Escape, the scrim, or a choice — focus returns to its toggle.

- **Catalog** — the derived components, nested by directory, each with ONE verdict dot folded from its scenarios: filled green when every scenario passed, red when one failed, a hollow amber ring when nothing verified it (never smoothed into a pass). It has its own persistent filter (the ⌘K dialog's query is the dialog's, cleared on exit), parts sit under their parent, and ↑↓ walk exactly the rows it shows.
- **Scenario strip** — the selected component's scenarios as tabs above the canvas, each with its verdict dot; the active one's verdict is the chip on the right, and an authored `play` script gets a ▶ there. Editing a control leaves every tab unselected ("edited args") — the canvas no longer shows a verified state verbatim.
- **Panels** — Controls, Schema, Actions, A11y, Perf, Permissions, Query, Store, Update cause, Reactive coverage, Lens, Canvas (zoom, grid, measure, layout) and Addons (viewport, background, preview brand, outline, pseudo state, locale, pseudo-locale). A panel with nothing for the selected component stays one click away in the fainter ink. Every panel but Controls, Actions, A11y, Canvas and Addons loads its body the first time its tab opens.
- **Canvas → Layout** — `centered` (the default), `padded` (top-left with a 16px gutter, how a form or a table sits in a page) or `fullscreen` (no gutter, no surface edge, the whole stage) — Storybook's `layout`, carried in the link as `?layout=`.
- **Permissions panel** — the scenario rendered as EVERY role sees it, side by side, each under its own recording `can()`. Each card lists the keys that render consulted (✓ granted / ✗ denied) and a verdict against the role's policy (the shipped roles, or `presets.roles` in atlas.config.ts): an enabled action whose label starts with a known verb (`Delete`, `Remove`, `Save`, `Edit`, …) rendered for a role whose consulted key for that verb was denied, or — with no `can()` behind it — for a role the policy withholds that verb from, is flagged (`"Delete" rendered for viewer with no can() check · policy: admin only`). A component that consulted no key is reported as unguarded on every card. A disabled action is not a leak. Clicking a role's chip renders the canvas as that role (`?role=`).
- **Schema panel** — where every control comes from: the schema, a rocketstyle dimension, the prop type, the content seed, `defineComponent`, or the hand-written catalog entry. Under `atlas dev`, a prop added to the source while the workbench is open is marked `new` and "added N min ago" (since the rescan that found it). With a schema, the live values are validated against it.
- **Reactive coverage panel** — every DOM binding of the selected component by name (`aria-busy ← loading`, `class ← variant, size, mode, theme`), its kind, how many times it updated after its mount, and a status mark (✓ covered, ○ never fired, ↻ rebuilt by a re-mount). Bindings that never fired come first, each with what would exercise it — the control to change, the state to interact with, or the theme switch. The % bar reads the same rows. Record re-mounts the preview so every binding is counted from its first run, and the list re-samples as you work. Control edits update the mounted component in place (a key the catalog's `render` reads itself still re-mounts it), which is what lets a binding's update be counted at all.
- **Theme** — the chrome follows the shared Pyreon preference: `localStorage['pyreon-theme']` (`'light' | 'dark'`), otherwise `prefers-color-scheme`. The `atlas dev` / `atlas build` shells apply it before first paint; the toggle writes it, so the docs site, Loom and Atlas agree, and another tab's change is picked up live. The preview renders under its own brand tokens (Addons → Brand), so the chrome never restyles the component under test.
- **`?embed`** — the bare app for an iframe (a product page, your docs): no theme toggle (the host owns the mode — pass `&dark=0` or `&dark=1`), no writes to the host's storage, and the flag survives the workbench's own URL rewrites so a reload inside the frame stays embedded.
- **Live rescan** — a change to a scanned file re-derives the catalog and reloads the workbench (debounced, serialised; a failed rescan keeps the previous catalog and says so). A component added or a variant declared after boot shows up without a restart.
- **Links** — the URL carries the component, the addon tab, the edited controls, the viewport / background / locale, the preview brand, the mode (only when it differs from your shared preference), the view (`?view=docs`), a forced pseudo state, the Query panel's state, the active role and the stage layout. Preferences (preview brand, catalog width, panel split) persist per browser; a link wins for what it names.
- **Controls** — editors inferred from prop types: booleans, strings, selects, numbers, colors.
- **Canvas and Addons panels** — zoom, the stage grid, a **measure overlay** (hover any element for its real layout box); viewport presets, backgrounds (theme surface, fixed light / dark, a transparency checker), pseudo-state forcing (`:hover` / `:focus` / `:active`), locale with RTL, and pseudo-locale.
- **A11y panel** — static checks plus **axe-core on demand**, scoped to the preview, with findings that highlight the offending element on hover.
- **Docs view** — an autodocs page per component: description, live preview, props table, usage, scenarios (each one a link that opens the canvas in exactly that state), and lazy-loaded source.
- **Actions log** — every event handler fired, with arguments.
- **Reactivity Lens** — the compiler's live / static verdict per expression, with a **Fix:** line under a verdict worth acting on: a detector footgun shows the detector's own rewrite, a baked-once read shows how to read the value live.

Components living in files that import `@pyreon/atlas` are treated as workbench *hosts* and excluded from the nav (matched on import specifiers, never on file content).

### Store panel — the writes an interaction made, steppable

`@pyreon/store` publishes a **mutation stream**: every write announces its store, whether it was a `patch` or a direct set, and the per-key old/new values. Storybook has no equivalent, because React state changes are private to the component that owns them.

Press **Record**, interact with the preview, then step back through what happened:

```
step 2 of 3 — stepped back
  #1  cart · set count      1
  #2  cart · set count      2     ← selected
  #3  cart · set name       "y"

State at this step
  count  1
  name   "x"

Written more than once
  count  2 writes
```

Stepping back shows the store **as it was**, not a recomputation. "Written more than once" flags a key written repeatedly in one interaction — a loop, or a chain of dependent writes. Worth seeing; not automatically wrong.

Recording is explicit rather than always-on: `addStorePlugin` attaches to every store created afterwards, and a workbench subscribed for the whole session would pay for every write whether anyone is looking or not.

### `atlas verify-browser` — the browser half of verification

```bash
pyreon atlas verify-browser .
# atlas verify-browser: 26 scenario(s) — coverage measured on 26, axe-core run on 26 (0 with violations), 26 screenshot(s) compared, 0 visual diff(s).
```

Reactive coverage and snapshots are claims only a real browser can make, and so is the full axe-core accessibility run. This command boots the workbench headlessly (playwright-core is an **optional** peer — `scan`/`dev` work without it), drives every scenario through the workbench model, and:

- measures **reactive coverage** on the page's own devtools bridge — the same reactivity instance your components run on — reporting how many reactive nodes the scenario created and which never re-fired;
- runs **axe-core** against the live preview of every scenario and folds the result into the `a11y` verdict: violations fail it (code `axe-violation`, one finding per rule with its impact, help text and first offending node); axe's "needs a human" items are kept as an `axe-incomplete` finding on a pass; a run that could not happen is a `skip` with the reason (`axe-core did not run: …`), never a pass. The scan's static name check is kept — either side failing fails the verdict. `--no-axe` skips it (the verdict then stays the static check, and the summary says so); `--axe-min-impact <minor|moderate|serious|critical>` ignores lower-impact violations. The snapshot is captured only once the preview has stopped changing (DOM, geometry and canvas pixels) for `--settle-ms <ms>` (default 300); `--settle-timeout <ms>` (default 5000) caps that wait, and a preview still changing at the cap fails its snapshot (`capture-unsettled`) instead of recording an arbitrary frame. Page-level rules (landmarks, `region`, h1) are off, since a preview is a fragment. Violations do not change the exit code — read the catalog (or `atlas verify --check`); only visual diffs exit non-zero;
- captures a **visual snapshot** of the preview and compares it against a per-scenario baseline. **Any differing pixel fails**, however close its colour is: the terminal names the scenario and the number of pixels, and the run writes an `.actual.png` beside the baseline, plus a `.diff.png` with the differing pixels in red. `--max-diff-pixels <n>` allows that many pixels per scenario (default 0); it is a number and not a share of the image, because all the text of a badge is less than one percent of the preview. A preview that changed its size always fails. Baselines are written only with `--update-snapshots`. A scenario without one is **not compared**: its verdict is a skip (`baseline-missing`), the summary names it, and a run in which nothing could be compared exits non-zero. Stored baselines that belong to no scenario any more are named, not deleted. `--no-snapshots` takes no screenshots at all (coverage and axe-core only). A run that finds no scenario exits non-zero, because it verified nothing.

The click-walk **drives handlers without following them**. Anchor navigation, `<a download>` / `mailto:`, form submit and reset, `form.submit()`, `window.open`, `alert` / `confirm` / `prompt` and `history.pushState` are suppressed in-page for the duration (the handlers themselves still run, and see an un-prevented event so router links behave), and the coverage finding says which were suppressed (`interaction-side-effects-suppressed`). What no in-page guard can stop — `location.assign()` / `location.href = …`, which Chromium makes unforgeable — is detected from outside: that scenario's coverage is a **skip** with a `navigated-away` finding naming the destination, the workbench is reloaded, axe and the snapshot still judge the un-interacted render, the summary lists it, and the run carries on to the next scenario. A crash in one scenario's measurement is isolated to that scenario. What the components send over the network is closed as well: see [Requests while verifying](#requests-while-verifying).

Both verdicts merge back into `atlas-catalog.json`. **Record baselines on the same system that compares them**: the same operating system, the same fonts and the same Chromium. Two systems draw the same text with different pixels, so baselines from a Mac fail on a Linux runner. A component that shows **today's date, the time or a random value** differs without any change of yours, and a new baseline helps for one day only: give it a fixed value in its scenario. Keep `atlas-snapshots/` gitignored for that reason. On your machine, record them once with `--update-snapshots`, before the change you want to see. In CI, record them on `main` and compare pull requests with those: see [CI wiring](#ci-wiring).

### `atlas build` — a static, deployable site

```bash
pyreon atlas build . --out atlas-dist --base /my-repo/
# atlas build: 108 component(s) → /…/atlas-dist
```

Compiles the workbench into plain files for any static host: one URL per component (`/button/`), no server. It is the same zero app `atlas dev` serves, built by zero's SSG pass: every route is client-rendered, so each component page is the workbench shell written at its own path, and a plain file server needs no rewrite rules. `--base` must be absolute (`/` or `/my-repo/`); a relative base is refused before any work. The two panels Node answers in `atlas dev` — the Docs source block and the Reactivity Lens — are baked at build time into one small JSON file per component under `_atlas/rpc/`, fetched when that component's panel asks. File paths in them are project-relative, so a public deploy does not publish your machine's directory layout. The site is a production build: the dev-only analysis panels (Update cause, Perf, Reactive coverage) live in `atlas dev`.

The output directory is **emptied first**, so it must be new, empty, or a previous `atlas build` output (marked by a `.atlas-build-output` file). `--out .`, the source directory, or a non-empty directory atlas did not write is refused before anything is touched.

### CLI conventions

- `[dir]` is the project directory; `--dir <path>` is the source directory inside it (default `src`). `atlas verify` and `atlas check` take the project with `--cwd <dir>`, since their positional is the component.
- Options take a value as `--out x` or `--out=x`. An unknown option is an error with a did-you-mean — never silently ignored.
- `atlas scan --json` and `atlas verify --json` print one JSON document on stdout; narration goes to stderr.
- `atlas <command> --help` and `atlas --version` do what they say.
- `atlas dev` uses port 5210, or the next free one; `--port <n>` requires that port.
- A component whose module fails to load (a syntax error, an unresolvable import) makes `atlas scan` exit non-zero: it was catalogued from its source but none of its checks ran.

## The six-check verify verdict

Every scenario carries a `verify` verdict with three honest states — a check either **passed**, **failed**, or was **skipped** (never counted as verified):

| Check | What it claims | Where it runs |
|---|---|---|
| `a11y` | static accessibility rules (empty labels, missing names) at scan time; **axe-core** on the rendered preview once `atlas verify-browser` has run | `atlas scan`, then `atlas verify-browser` |
| `interaction` | mounted + interacted without throwing — your `play` script, or an automatic click-walk | `atlas scan` |
| `leak` | repeated mounts don't accumulate reactive-graph nodes past GC | `atlas scan` (needs a GC hook: `bun`, or `node --expose-gc`) |
| `reactivityCoverage` | reactive nodes measured in real Chromium; findings carry the numbers | `atlas verify-browser` |
| `snapshot` | the preview matches its visual baseline | `atlas verify-browser` |
| `ssrParity` | the scenario renders with `renderToString`, hydrates without throwing or reporting a mismatch, and the hydrated DOM equals a fresh client mount | `atlas scan` |

`ok` means *at least one check ran and none failed*. A scenario with zero checks run reports **unverified** — Atlas never claims what it didn't measure.

## Requests while verifying

`atlas scan`, `atlas verify` and `atlas verify-browser` mount every component and press its buttons, so they close the requests your components send. Only these go through:

- `GET` and `HEAD` to the workbench's own origin (`atlas verify-browser` only; a scan runs no server, so it has no origin to read from);
- `data:` and `blob:` addresses.

Everything else is closed: other origins, and any other method on the own origin too, since a dev server often proxies `/api` to a real backend. A closed request fails the way a lost connection does, so the component shows its failure state and nothing hangs: `fetch` rejects with a `TypeError` whose message starts with `[Pyreon Atlas]`, `XMLHttpRequest` fires `error`, `navigator.sendBeacon` returns `false`, and a `WebSocket` or `EventSource` fires `error` and closes. Every step of a redirect is judged by itself, so an allowed origin cannot send a request on to a closed one.

The scenario still passes. A `requests-suppressed` finding names what it tried to send (method, origin and path, never the query string, headers or body), and the command lists them at the end:

```
atlas: these requests were closed while verifying — not sent, the components saw a lost connection:
  POST https://api.example.com/pay
    in checkout--default
```

A component that does not handle the lost connection does not end the scan. If one of its promises then rejects with another error that nobody handles, such as `Cannot read properties of undefined`, the scan prints that error with its stack and counts it in its last line (`1 error after a closed request, see above`; `unhandledErrors` under `--json`). The exit code stays the same. `atlas dev` prints such errors as well, after every rescan.

Node decides for each scenario whether a request was closed before the error, and names the scenario. Bun does not say whose error it is, so there this holds for the whole scan: after the first closed request, no such rejection ends it. Every other unhandled error ends the run with its stack and exit code 1, also one thrown in a timer, and also one that comes after `atlas scan` or `atlas verify` has printed its last line. The command ends half a second after that line at the latest, so an even later error may not be seen.

To see a component with data, answer its requests with a mock, for example by replacing `fetch` in the module of your [`wrapper`](#configuration-atlasconfigts), or with a service worker in the browser. A mocked request is answered before this rule sees it. To let components talk to a real server, allow its origin:

```ts
// atlas.config.ts
export const allowRequests = ['https://sandbox.example.com', 'self']
```

An allowed origin is open for every method and for WebSockets. `'self'` is the workbench's own origin, for endpoints your Vite plugins serve; `true` allows everything. `--allow-requests <origin,origin>` or `--allow-requests all` does the same for one run, and wins over the config.

An address that cannot be read is closed too, and is listed as `http://unreadable.invalid/`.

Images, stylesheets and fonts from another origin are requests too. If your components load them from a CDN, allow that origin, or `atlas verify-browser` captures them without. The workbench's own web fonts always load.

A module that waits for a request while it loads (`await fetch(…)` at its top level) cannot load without the answer. Its components are not checked, and a `load-needs-request` finding names the request: allow its origin, or ask for the data in the component. A request of `atlas.config.ts` itself can only be allowed with `--allow-requests`, because the config is not read yet.

What is closed, exactly:

| | closed | not closed |
| --- | --- | --- |
| `atlas scan`, `atlas verify` | `fetch`, `XMLHttpRequest`, `WebSocket`, `EventSource`, `sendBeacon`, and every connection made through `node:http`, `node:https`, `node:http2`, `node:net` or `node:tls` (so also axios, or a database driver); under Bun also the packages it has built in, such as `undici`, `node-fetch` and `ws`, and a `fetch` to `s3:`, which only `allowRequests: true` opens | UDP, worker threads and child processes; under Bun also the functions of the `Bun` object, such as `Bun.fetch` or `Bun.sql`, and `fetch.preconnect`, which connects and sends nothing |
| `atlas verify-browser` | everything the page, its frames and its workers send, WebRTC included | |

Behind a proxy, set `HTTPS_PROXY`, `HTTP_PROXY` and `NO_PROXY` as usual: `atlas verify-browser` reaches the allowed origins through it. Only these variables count, not the proxy settings of the operating system, and a SOCKS proxy is not used.

In a scan the proxy itself is open only for a request that `fetch`, `node:http` or `node:https` sends to an allowed origin. A client that connects to the proxy on its own, such as undici's `ProxyAgent` or `https-proxy-agent` 5, is closed. Its request succeeds only if you allow the address of the proxy as well, and that opens every address behind it. Under Bun, `fetch(url, { proxy })` to an allowed origin goes to the proxy the caller names, whatever its address.

`atlas dev` closes nothing: there, you are the one who presses the button.

## Configuration (`atlas.config.ts`)

Everything is optional — scan and dev work with no config at all. A config adds what derivation can't know:

```ts
// atlas.config.ts — named exports, plain values, no JSX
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
```

- **`theme`** — your design tokens. This is what resolves rocketstyle `variant` / `size` axes: those chains are call expressions the static scanner can't see, so Atlas loads them and reads the dimensions — which requires the theme their callbacks dereference. Without it, rocketstyle components are still discovered but lose their axes.
- **`wrapper`** — the providers your components genuinely need to mount (`PyreonUI`, a `PermissionsProvider`, …). Without it, provider-dependent scenarios honestly **fail** with `threw while mounted` — they are not quietly skipped.
  In the workbench it also receives the **appearance** to render in — `mode` (`'light' | 'dark'`), `dark` and `brand` (`{ id, name, accent }`), each an **accessor** (`AtlasWrapperProps` from `@pyreon/atlas/core`). Forward `mode` to your provider — `h(PyreonUI, { theme, mode: props.mode }, props.children)` — or a dark workbench renders your components in their light mode. Map `props.brand().id` to one of your own themes to make Addons → Brand and the Lab's brand tiles mean something; a wrapper that never reads `brand` makes the Lab show one tile per mode and say why, rather than tile identical cards. All three are absent under `atlas scan`, so treat a missing accessor as "use your default".
- **`presets`** — per-project viewports, locales (RTL supported), and permission roles for the canvas toolbars. Each family replaces the shipped defaults; omitted families keep them.
- **`scenarios`** — authored scenarios with `play` scripts (below). Authored entries win over generated ones with the same id. Args stay **live**: a render-prop child (`children: (state) => …`) or an `h()` tree written here reaches the canvas intact — the JSON catalog marks them as living in the config. An authored `Default` is the base every derived scenario is built on, so `size=medium` on a render-prop component is the authored composition at medium size, not an empty base.
- **`matrix`** — how variant scenarios are derived from a component's axes. `'axes'` (default) fans one axis at a time (`Default` plus one scenario per axis value, the other axes at their defaults — `Σ|axis|`); `'full'` crosses every axis (`Π|axis|`) — opt in when the axes genuinely interact, knowing a `state × size × variant` component then carries 60+ scenarios. `Default` renders the component's own default: an axis the component defaults in its body (`props.size ?? 'md'`) uses that value, an optional axis with no readable default is left unset, and only a required axis is pinned to its first value.
- **`browserOnly`** — component names that render `null` outside a browser (an overlay gated on `isServer`, which a Node scan decides before any DOM exists). Their empty render reports `browser-only` instead of failing; `atlas verify-browser` judges them.
- **`allowRequests`** — origins your components may send requests to while they are verified (`['https://sandbox.example.com']`; `'self'` for the workbench's own, `true` for all). By default their requests are closed: see [Requests while verifying](#requests-while-verifying).
- **`parts`** — `{ TabPanel: 'Tabs', AccordionContent: 'Accordion' }`. A part renders nothing on its own; the scan reports `part-of` for it, and the workbench canvas shows it inside its parent's opening scenario.

Every scenario that mounts cleanly but produces **no DOM at all** — no element, no text, nothing portaled — fails the interaction check with `empty-render` and a fix that names where the missing data props or render-prop child belong. "Mounts, clicks and unmounts without throwing" was true of an empty container; this is the check that is not.

## Play functions — authored interaction scripts

Derivation can't know that clicking a button three times is the state worth verifying. You can:

```ts
export const scenarios = {
  Button: [
    {
      name: 'Triple click',
      args: { label: 'Storm target' },
      play: async ({ root, step }) => {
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
```

The scan runs `play` **instead of** the automatic click-walk; a throw fails the `interaction` check naming the exact step. In the workbench, hand-catalog scenarios with `play` get a ▶ button that runs the script against the live preview, logging each step to Actions. (Derived-catalog play scripts run in the scan — functions can't cross the JSON boundary into the served catalog.)

## The catalog as an AI surface

`atlas-catalog.json` + `atlas-agent-guide.md` are written for machine consumption first: an assistant can read which components exist, what props they take (typed controls with defaults), which states are verified, and which are broken — without parsing your source. That's the core inversion: **the workbench UI and the AI assistant read the same derived, verified data.**

## CI wiring

```yaml
name: components
on:
  pull_request:
  push:
    branches: [main]
jobs:
  atlas:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: oven-sh/setup-bun@v2
      - run: bun install
      - run: bunx @pyreon/atlas scan .            # red exit on failing scenarios
      - run: bunx playwright-core install chromium

      # main records the baselines …
      - if: github.event_name == 'push'
        run: bunx @pyreon/atlas verify-browser . --update-snapshots
      - if: github.event_name == 'push'
        uses: actions/cache/save@v4
        with:
          path: atlas-snapshots
          key: atlas-snapshots-${{ runner.os }}-${{ github.sha }}

      # … and a pull request is compared with them: red exit on visual diffs
      - if: github.event_name == 'pull_request'
        uses: actions/cache/restore@v4
        with:
          path: atlas-snapshots
          key: atlas-snapshots-${{ runner.os }}-${{ github.event.pull_request.base.sha }}
          restore-keys: atlas-snapshots-${{ runner.os }}-
      - if: github.event_name == 'pull_request'
        run: bunx @pyreon/atlas verify-browser .
```

`scan` under `bun` gets the leak check for free (GC hook present). `verify-browser` needs Playwright Chromium in the environment. Both events run on the same kind of machine, which is what makes the baselines comparable. How much two runs of a hosted Linux runner differ by themselves has not been measured: if unchanged components fail there, look at a `.diff.png` first, then set `--max-diff-pixels` to what you see. When the runner image, its fonts or Chromium change, every scenario can fail once: the next push to `main` records new baselines, and a pull request compares with them after you update it from `main`. A new component has no baseline until its pull request is merged: the summary names it and the run stays green. If the cache holds no baselines at all, the pull request goes red and says so. That is the case once, for the pull request that adds this file, because `main` has recorded nothing yet; and again after GitHub has removed an unused cache, where re-running the workflow on `main` records them anew.

## vs Storybook

| | Storybook | Atlas |
|---|---|---|
| Stories | authored by hand (CSF) | **derived** from types + variant axes; authoring is opt-in enrichment |
| Verification | separate addons/test-runner | six-check verdict built into the scan, three honest states |
| AI surface | none (catalog is your source) | `atlas-catalog.json` + agent guide, first-class |
| Compat | — | Storybook stays a supported *bridge* (`@pyreon/storybook` renderer); Atlas never requires migrating stories |

## Honest limits

- Play in the workbench UI runs for hand catalogs only; derived play scripts verify in the scan.
- `verify-browser` can't drive components defined in workbench-host files — the summary names each one (`notDriven`), never silently skips.
- The leak check skips (never fake-passes) without a GC hook.
- Reactive coverage is a **measurement**, not a threshold gate — the findings carry the numbers; judge them.

<BenchCallout id="atlas" />

<ComingFrom id="atlas" />

<InlineSell id="design" />

<CrossSell id="atlas" />
