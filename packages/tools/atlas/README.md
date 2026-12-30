# @pyreon/atlas

> **Status: Experimental.** Outside the semver promise: the API may change in a minor release. See the [stability policy](https://pyreon.dev/docs/stability-and-direction).

> **Working name — a rebrand is pending.** Published on npm as `@pyreon/atlas`.

An **AI-native component workbench** for the Pyreon ecosystem. Atlas is "in the
category of Storybook" but designed the opposite way: instead of hand-authoring
story files, Atlas treats your **components + their types as the source of
truth** and *derives* a **verified, machine-readable component catalog** — for
humans **and** agents.

The three obsessions are **DX**, **AI**, and **Automation**:

- **Automation** — point Atlas at a package and get a full catalog with **zero
  authored stories**: controls inferred from prop types, a **variant matrix**
  from rocketstyle dimensions, one derived **scenario** per matrix cell, and
  **representative content** seeded into every scenario — a text component
  gets its own name as an editable `children` control, an `<img>` a real
  placeholder `src` + `alt`, a field a `placeholder`, and a layout container
  (`Stack`, `Grid`, `Box`, `AspectRatio`, …) three placeholder blocks to
  arrange. Derived from the tag the component renders as, merged UNDER any
  authored args, and materialized by ONE function in both the verify harness
  and the canvas — so what the scan verified is what the workbench shows,
  never an empty `<button>`.
- **AI** — the whole catalog is one queryable **Catalog Graph** (typed JSON +
  an `llms.txt`-style surface), so agents can enumerate, render, generate, and
  validate the library. Generation is grounded in real type facts and
  **honestly labeled**: every scenario carries its verify verdict on every
  surface — `[pass]`, `[FAIL]`, or `[unverified]` — so a consumer can never
  mistake an unchecked or failing state for a verified one, and `atlas scan`
  exits non-zero when anything fails.
- **DX** — signal-preserving HMR, a unified surface, and progressive authoring:
  everything is automatic; you enrich only where you want to.

## Layout — one package, cleanly separable layers

| Import path | What it is |
| --- | --- |
| `@pyreon/atlas` | the top-level `createAtlas` pipeline (discover → decorate → verify → graph) |
| `@pyreon/atlas/core` | the framework-agnostic domain model + pure engine (types, control inference, variant matrix, scenarios, the Catalog Graph) |
| `@pyreon/atlas/plugins` | the plugin API + built-in plugins (every capability is a plugin) |
| `@pyreon/atlas/auto` | terse authoring + discovery (`defineComponent` / `components({...})`) |

The `core/`, `plugins/`, and `auto/` folders each have their own import path; the
top-level entry composes them.

## Usage

Declare your components with the terse `components({...})` helper — controls and
variant axes are derived from the shape (a union array becomes a `select` + a
variant axis; a `?` suffix marks a prop optional). That's the whole thing you
write:

```ts
// @check
import { createAtlas } from '@pyreon/atlas'
import { components } from '@pyreon/atlas/auto'

const graph = await createAtlas({
  plugins: [
    components({
      Button: {
        props: {
          label: 'string',
          state: ['primary', 'secondary'],
          'disabled?': 'boolean',
        },
        tags: ['form'],
      },
    }),
  ],
}).build()

console.log(graph.toAgentGuide())    // the compact, prescriptive AI-usage asset
console.log(graph.search('button'))  // ranked catalog search
```

That's the entire config: the recommended plugin bundle (variant matrix, states,
edge cases, fill-defaults, a11y, tags, docs) is applied automatically — nothing
else to write. Opt out with `preset: 'none'`; `defineAtlas(config)` gives the
same shape typed for a config file. Need full control over a component's shape?
Drop to a raw `discover()` plugin returning `ComponentIntelligence` (see
`@pyreon/atlas/core`).

## Getting started — `atlas init`

```bash
atlas init          # detects your packages, writes pyreon.config.ts
atlas dev           # the workbench, against your real components
```

`atlas scan` reads your components without anything else installed. Its checks that
run a component need a DOM, a compiler for `.tsx` files and a server renderer, and
the report names each check that did not run:

```bash
bun add -D happy-dom vite @pyreon/vite-plugin @pyreon/runtime-server
```

`atlas dev` and `atlas build` run the workbench, which is a `@pyreon/zero` app
shipped inside this package, so they need zero as well:

```bash
bun add -D @pyreon/zero
```

### How the workbench runs

The workbench is a small zero app in the package's `app/` directory: an `index.html`, a
client entry, and two file routes (`/` and `/:component`) under one `_layout`
that renders `<Workbench>`. `atlas dev` serves it with zero's dev mode; `atlas
build` builds it with zero's SSG pass. Both commands run the SAME app with the
same plugins — `@pyreon/vite-plugin`, `zero()`, and Atlas's own plugin, which
supplies the derived catalog (`virtual:atlas/catalog`), the RPC channel the
Docs source and Lens panels use, and the `<head>` lines. Your components are
imported by absolute path, so the project's `src/routes` and `index.html` are
never touched; the project keeps its `.env` files and its dependency cache
(`node_modules/.cache/atlas-vite`).

Every route is declared `renderMode = 'spa'`: the workbench mounts arbitrary
components, many of which need a browser, so it is never server-rendered.
zero's router owns the URL: `/<component>/` (the trailing slash is kept, since each
page is a `<component>/index.html` directory), and a link naming a component that
no longer exists, or a path with extra segments, lands on the first component.
Your project's `vite.config.*` applies: its plugins (Tailwind v4's
`@tailwindcss/vite`, a custom transform), `resolve`, `css`, `define` and
`envPrefix`, minus its own `pyreon()` and `zero()`, which Atlas runs itself. So do
your `public/`, `.env` files and PostCSS config. Tailwind v4 scans for class names
from Vite's root, which is the workbench app, so Atlas adds your project as an
`@source` to a CSS file that imports `tailwindcss` without its own `source(...)`.

Editing a component's body is an in-place update: the workbench swaps in the
re-evaluated module and re-mounts the preview, keeping the selection and every
control value. Saving a scanned file also re-derives the catalog in a child
process; when that changes the catalog (a prop, a variant, the config, a new
component), the page reloads with it.

A previewed component gets an empty router of its own: `useRoute()` and
`useRouter()` inside it never see the workbench's router.

`init` reads the workspace declaration you already have (`workspaces` in
`package.json`, or `pnpm-workspace.yaml`), probes each package for components,
and writes the config. It refuses to overwrite an existing one without
`--force` — that file is hand-edited the moment it exists. `--dry-run` prints
it instead.

### Which components are found

Pyreon shapes, verified: `export function C(props: P)`, `export const C = (props: P) => …`, `export const C: ComponentFn<P> = …`, destructured params, `export default` (named or anonymous), `nativeCompat(…)` wrappers, and rocketstyle chains (via the runtime pass — needs `theme` in the config). Scanned in `.tsx`, `.jsx` and `.ts`.

Named gaps, so nobody has to discover them from an empty sidebar:

| Shape | Result |
| --- | --- |
| `import type { Props }` — props typed in another file | ✅ resolved, including through barrels and aliases |
| generic prop (`items: T[]`) | found; that prop is `unknown` |
| `'a' \| 'b' \| (string & {})` | found; no select, no variant axis |
| `styled('div')` | **missed** — no props written anywhere a static reader can see; needs runtime discovery, which today only covers rocketstyle |
| member-call wrapper (`ns.wrap(C)`) | **missed** — deliberate: matching member calls swallowed rocketstyle chains |

**It writes no story files, and there is no flag to.** A per-component file
restating props the component already declares is the thing Atlas exists not to
need: it drifts the moment the component changes and nothing tells you.
Components, controls and scenarios are DERIVED from your source.

Even `init` is optional. With no config at all, a monorepo whose root has no
components has its packages detected automatically — and the scan says so,
rather than producing a catalog from nowhere.

### A project with a compat layer

`pyreon({ compat: 'react' })` in your vite config (or `preact`, `vue`, `solid`,
`svelte`) is read by Atlas too, since 0.63: `scan`, `verify`, `dev`, `build` and
`verify-browser` show the components on that layer. There is nothing to set in
the Atlas config. A vite config that cannot be loaded is reported as a warning,
and the components then run without the layer.

One run has one layer: the one of the folder that it starts in. In a workspace a
warning names the packages that have another one. Run `atlas verify` in each of them.

### Render extensions — what a scenario needs to render like your app

A single `wrapper` holds one provider. Extensions COMPOSE, so packages can ship
their own and a project can stack them:

```tsx title="atlas.config.tsx"
import type { VNodeChild } from '@pyreon/core'
import { I18nProvider } from '@pyreon/i18n'
import { PyreonUI } from '@pyreon/ui-core'
import { i18n } from './src/i18n'
import { theme } from './src/theme'

export const extensions = [
  {
    name: 'theme',
    wrap: (props: { children?: VNodeChild }) => <PyreonUI theme={theme}>{props.children}</PyreonUI>,
  },
  {
    name: 'texts',
    wrap: (props: { children?: VNodeChild }) => <I18nProvider value={i18n}>{props.children}</I18nProvider>,
  },
  { name: 'fonts', setup: () => document.head.append(fontLink()) },
]
```

- **`wrap`** layers around every scenario. First listed is OUTERMOST — the order
  the equivalent JSX would be written by hand.
- **`setup`** runs once at boot, for document-level work a wrapper cannot reach
  because it renders *inside* the preview: a font `<link>`, a global stylesheet,
  `<html lang>`. Return a function to undo it.
- Each `setup` is isolated — one that throws is reported BY NAME and the rest
  still run, rather than taking the workbench down before first paint.
- `wrapper` still works and composes as the INNERMOST layer, so a theme can be
  added outside an existing wrapper without touching it.

Extensions run in the BROWSER. They may use JSX and your own components, but not
`node:*` — a factory needing build-time data takes it as a serializable option.

### Configuration lives in `pyreon.config.ts`

One file for the ecosystem, a section per package (see `@pyreon/config`):

```ts
import { defineConfig } from '@pyreon/config'

export default defineConfig({
  atlas: {
    title: 'Acme Design System',
    projects: [{ name: 'Core', dir: 'packages/core/src' }],
  },
})
```

A per-tool `atlas.config.ts` still works and wins where both exist, so a
partly-finished migration never has the general file override the specific one.

## Shipping the docs — `atlas build`

`atlas dev` needs a checkout and a running Node process. A design system needs a
URL. `atlas build` emits one as plain static files:

```bash
atlas build                          # → ./atlas-dist
atlas build --out docs/components    # somewhere else
atlas build --title "Acme DS"        # site name (tab + chrome)
atlas build --base /my-repo/         # GitHub Pages project site
```

Deploy the directory to Pages, Netlify, Cloudflare, S3 — anything that serves
files. There is no server component. The site is the dev server's app built by
zero's SSG pass: `/` plus one `/<component>/index.html` per component (each the
client shell, so a component URL is a real page on a plain file server, with no
rewrite rules), and a `404.html` shell for hosts that serve one. `--base` must
be absolute (`/` or `/my-repo/`); a relative base is refused before any work.

**What makes this more than `vite build`.** The workbench is not purely a client
app: the Docs source block and the Reactivity Lens are answered by Node over the
dev-server RPC channel, because they read files and run the TypeScript compiler
API. A naive build produces a site that *looks* complete while both sit dark
forever. So `atlas build` precomputes those answers per component and ships them
as data — the Lens still shows real per-expression `live` / `static` verdicts on
a fully static page. An answer that genuinely cannot be computed (no
`@pyreon/compiler` installed) bakes its REASON instead, so the panel says what
is wrong rather than reporting a network error about a request that was never
going to work.

### Naming the site and its pages

`atlas.config.ts` carries presentation alongside the wrapper and theme:

```ts
export default {
  title: 'Acme Design System',
  pages: {
    Button: { title: 'Button (CTA)', group: 'Actions', order: 1 },
    Chip:   { summary: 'A compact, removable label.' },
  },
}
```

`pages` is presentation ONLY. A `title` relabels the sidebar entry and the docs
heading; the component's real `name` is untouched, because that is what the
usage snippet writes, what the source/Lens lookup keys on, and what an agent
imports. `order` pins a component to the top of *its own group* — it cannot pull
it into a different one — and everything unordered keeps its discovery order, so
adding one line does not reshuffle a sidebar.

`--title` wins over `title`, and `atlas dev` reads the same config, so the
workbench and the deployed site cannot end up named differently.

### Monorepos — one site, several packages

```ts
export default {
  title: 'Acme Design System',
  projects: [
    { name: 'Core',  dir: 'packages/core/src' },
    { name: 'Admin', dir: 'packages/admin/src' },
  ],
}
```

Every package is scanned into one catalog and filed under its own name, so the
sidebar reads `Core/Forms/Button`. `atlas dev`, `atlas scan` and `atlas build`
all follow it; `--dir` is ignored when `projects` is set.

**Two packages may both export a `Button`.** That is the case this feature is
actually about. A component's *identity* becomes `project/Name`, so both survive
— in the catalog, in the sidebar, and in their scenario ids (`core-button--…`
vs `admin-button--…`, which otherwise collide in `atlas-catalog.json`, in the
verify verdicts, and in the snapshot filenames).

Its `name` is untouched: `Button` is what you import in both packages, and the
machine surface an agent reads must say so.

Where a bare name is now ambiguous, Atlas **refuses and names the candidates**
rather than picking one:

```
[Pyreon] atlas: "Button" matches 2 components across projects
(Core/Button, Admin/Button). Ask for one of those keys.
```

Authored `scenarios` and `pages` accept either form — `'Core/Button'` to target
one package, or a bare `'Button'` when it is unambiguous.

Single-package projects set no `project`. Unique names keep their existing keys
and scenario ids. Distinct same-named components in different files also survive,
including rocketstyle chains and a chain sharing a plain component's name; use
the qualified keys listed by the ambiguity diagnostic. A barrel re-export of
the same component under the same export name adds no duplicate entry.

The qualifier is the component's directory **relative to its scan root**
(`Glyph@one`, scenario id `example-glyph-one--default`), `/`-separated, so ids
are identical on every machine, checkout location, invocation form and OS. If
you committed baselines for a same-named collision from an older version they
were keyed on a path-dependent id (`example-glyph-src-one--default…png`, or an
absolute checkout path for browser runs) — delete those files and run
`atlas verify-browser --update-snapshots` to record baselines under the stable
ids. Unique names are unaffected. A browser verdict whose id matches nothing in the catalog now
exits non-zero instead of being dropped.

## `atlas check` — the catalog as a guardrail

```bash
$ atlas check Button '{"label":"Save","state":"primry"}'
Button: 1 problem(s):
  · `state` must be one of `primary`, `secondary`, `danger` — got `primry` — did you mean `primary`?
```

Exits non-zero on findings, so it works in a pre-commit hook or a CI step.

This is what the derived catalog is FOR. Atlas already knows `state` accepts
exactly three values — until now that could only be READ, and reading is not
checking. The single most common failure when an AI writes UI code is a
plausible prop value that does not exist: `state="primry"`, `size="medium"`,
`variant="ghost"`. Each typechecks in a JS file, renders without throwing, and
silently does nothing.

It catches invalid values, unknown props, wrong types (including a non-function
for an event handler — the documented footgun), and missing required props,
suggesting the nearest legal name where one is close enough to be a typo rather
than a different value.

Reads `atlas-catalog.json` rather than rescanning, so the answer is instant and
is the SAME one the workbench and the agent guide give.

## Built-in plugins

Every capability is a plugin on one contract. The built-in suite is all pure and
metadata-driven (no rendering required):

- **Scenario generation** — `variantMatrixPlugin` (one scenario per dimension
  cross-product), `statesPlugin` (per interactive boolean state), `edgeCasesPlugin`
  (empty + long-content), `themePlugin` (per theme mode), `defaultScenarioPlugin`.
- **Enrichment** — `tagsPlugin` (auto-categorize by name), `fillDefaultsPlugin`
  (fill required props so scenarios render).
- **Verification** — `a11yPlugin` (static missing-accessible-name check).
- **Docs** — `usageDocsPlugin` (per-component usage summary).
- **AI assets** — `aiAssetsPlugin` (generates agent-usage assets — see below).
- **Bundle** — `recommendedPlugins()` — the curated "great defaults", correctly
  ordered.

- **Runtime verification** — `mountPlugin` (mounts every scenario and drives it).

The remaining DOM-backed checks (axe a11y, visual regression, reactive-prop
liveness) sit on the same mount harness as they land.

### Reading the verdicts — `atlas verify`

A scan reports `41 verified, 2 failing`. That is a count of *scenarios*, and the
question it withholds is the whole finding: **which of the six checks failed?**
So every run prints a per-check tally, and the checks that did not run say why:

```text
$ atlas scan . --no-mount --no-write
atlas scan · . · static (--no-mount)

  components   6
  scenarios   22  2 failing · 12 verified · 8 unverified
  checks      a11y 12/14 ✗
  not run     interaction, ssrParity, leak — mounting is disabled for this run (`--no-mount`) — the
              scan stayed static
              reactivityCoverage, snapshot — browser-only — run `atlas verify-browser` to measure
              this (a Node scan cannot)
```

That row matters more than it looks. On a package where `@pyreon/runtime-server`
does not resolve, the scan reports **every scenario verified** having run
exactly two of the six checks — true, and completely misleading without the tally.

The same discipline applies to a scenario that mounts NOTHING. "Mounts, clicks
and unmounts without throwing" and "SSR agrees with the client" are both true
of an empty container, which is how 1,090 scenarios once verified while 24
components rendered no DOM on the deployed workbench. A scenario the component
owns that produces no element, no text and nothing portaled now FAILS the
interaction check with `empty-render`, and the fix names where the missing
data or render-prop child belongs. Two declarations downgrade it honestly:
`browserOnly: ['Modal']` for a component that returns `null` on the server (a
Node scan evaluates `isServer` before any DOM exists), and `parts: { TabPanel:
'Tabs' }` for a part that only renders inside its parent — the canvas then
shows it there.

`atlas verify <Component>` is the loop for iterating on one component:

```text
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

Discovery still walks the project — a component's file is not known until it
does — but mounting, exercising, hydrating and GC-probing run only for the
match. Measured on `@pyreon/ui-components` (108 components, 1090 scenarios at
the time — the axis fan below has since cut that to ~490): 1.35s full scan
against 0.90s scoped to one component's 60 scenarios. The verify
work drops ~18×; discovery dominates the residual, so this is a **focus** tool
first and a speed tool second.

Every finding is structured — `{ code, message, fix? }`:

```text
  ✗ button--empty  Button
     ✗ a11y [missing-accessible-name] · missing accessible name: "label" is empty
        ↳ src/components/index.tsx
        fix: Give "label" a non-empty value, or an aria-label if the text is genuinely decorative.
```

`code` is the **stable** class (`hydrate-threw`, `reactive-nodes-retained`, …) — what you
grep, quote, or branch on; the message is prose and free to be reworded. `fix` names the
one concrete change, and is present only when there **is** one. It travels *with* the
finding rather than in a lookup table, so the agent guide, the MCP tools and `--json` all
carry the actionable half without a second call.

That is catalog **`version: 2`**. At v1 findings were plain strings, so the MCP server
refuses a v1 catalog by version rather than rendering a blank for every finding.

`--json` emits the same report as data. Three refusals are deliberate: it never
writes `atlas-catalog.json` (a one-component catalog would replace the real one),
an unmatched name exits non-zero with suggestions rather than reporting an empty
green run, and a run where *nothing* could be verified exits non-zero too —
zero failures is not a pass when zero checks ran.

### `--check` — the ratchet

`atlas scan --check` and `atlas verify --check` compare against the **committed**
catalog rather than rewriting it, and exit non-zero on a regression. Absolute counts
answer "how is it now"; they cannot answer "did I help".

The case that makes it worth having: **a check that stops running is a regression**,
even though it makes the counts improve.

```text
# baseline: a mounted scan, committed
$ atlas scan . --check --no-mount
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

Delete a wrapper and every mount-dependent check drops to `skip`: failures vanish,
numbers improve, catalog looks fixed. That is the one way to "fix" a red catalog that
must never read as green.

`--check` never writes the catalog (a ratchet that overwrites its own baseline compares
a run to itself), and a missing baseline is exit 0 with a note rather than a failure.

It exits non-zero on a regression (a check that started failing or stopped running, or
a scenario that disappeared) and on a new failure (a check failing now that did not fail
in the committed catalog, including a failing new scenario). Failures the committed
catalog already has do not fail it: the run names how many it carried over, so `--check`
can be adopted on a catalog that is not green yet.

### Verifying at runtime

`atlas scan` mounts each scenario, clicks every interactive element, and
unmounts, so the catalog reports the class no amount of type inference reaches:
*these args crash it*. The claim is deliberately narrow — mounts, survives
interaction, unmounts, without throwing — and covers a throw inside an effect
or an event handler, neither of which propagates to the caller.

Nobody asked for the payment or the deletion behind those buttons, so Atlas **closes
the requests of your components** while it verifies, in a scan and in
`verify-browser`. Only `GET` and `HEAD` to the workbench's own origin (in the
browser) and `data:` / `blob:` addresses go through. Everything else fails like a
lost connection, so the component shows its failure state, and a
`requests-suppressed` finding names the method, origin and path. Answer such a
request with a mock, or allow its origin:

```ts
// atlas.config.ts — `'self'` is the workbench's own origin, `true` is everywhere
export const allowRequests = ['https://sandbox.example.com']
```

`--allow-requests <origin,origin|all>` does the same for one run. Images, styles
and fonts from a CDN are requests too. A scan does not close UDP, worker threads,
child processes, or (under Bun) the functions of the `Bun` object, and says so when
it runs there. `atlas dev` closes nothing.

Components are loaded through the project's own Vite pipeline, so what gets
mounted is what the project ships. Two consequences worth knowing:

- A component that needs providers (theme, router, i18n) cannot render alone.
  Supply them from `atlas.config.ts`:

  ```ts
  // atlas.config.ts — `wrapper` receives the scenario as `children`
  export function wrapper(props: AtlasWrapperProps) {
    return h(PyreonUI, { theme, mode: props.mode }, props.children as VNodeChild)
  }
  ```

  In the workbench the wrapper also receives the render's APPEARANCE as
  accessors — `mode` (`'light' | 'dark'`), `dark`, and `brand`
  (`{ id, name, accent }`) — per render, so each Lab tile is its own
  appearance. Forward `mode` or the dark workbench shows components in their
  light mode; read `brand` to make the Lab's brand tiles mean something (a
  wrapper that never reads it gets one tile per mode and a note saying so).
  `atlas scan` passes `children` only.

- Modules are transformed in SSR mode, so a component arrives via the
  compiler's `h()` lowering rather than the `_tpl()` template path a browser
  build produces. Both mount; they are known to diverge on reactivity lowering.
  So a runtime check here may report what threw, and never claims a reactivity
  verdict — that belongs to `atlas dev`, where a real browser runs the real
  client build.

Pass `mount: false` to keep a scan purely static; importing a project's modules
runs its top-level code.

#### What a scan costs, and why

The runtime half also runs a leak check — "did nodes this scenario created
survive a GC" — and a forced full collection is by far the most expensive thing
in a scan. It is charged for the CATALOG, not for each scenario: one sweep
answers the question for everything, because a reactive graph that returns to
its baseline after every scenario has been mounted and disposed proves that none
of them retained a node.

Components are grouped until a group holds ~256 scenarios, and each group gets
one sweep — so the run costs a handful of collections rather than thousands, and
scan time is dominated by discovery and mounting rather than by GC. Measured on
a 108-component, 1090-scenario design system (the cross-product era; the same
library is ~490 scenarios under the axis fan), the collection count fell from
2767 to 8 and the scan from ~41s to ~2s.

Take the collection count as the real figure: it is the same on any machine. The
wall-clock ratio is not — the old path was GC-dominated and so degrades much
faster under load than the new one, which makes the speedup look better the
busier the box is (20x to 51x observed). 20x is the conservative end.

The group is also the unit that falls back, which is why it is bounded rather
than "the whole catalog": one leaking component sends its own group down the
slow path, not everything you own.

Nothing is guessed when a catalog is NOT clean. It is re-probed once — exercise
everything again and require the count to keep climbing, which separates
one-time retention (a store registry, a memoized theme) from a per-mount leak —
then resolved per component, and finally per scenario. A real leak is still
attributed to the scenario that causes it; it just costs more to find, which is
the right way round.

`ATLAS_PROFILE=1` reports where a scan's time went, per plugin hook — useful
when a project's own components dominate rather than the framework.

## Canvas addons — the Storybook set, built in

`<Workbench>` ships the addons a component workbench is actually judged on. In
Storybook these are four separate packages you install and configure; here they
are presets in [`src/ui/addons.ts`](./src/ui/addons.ts), rendered by the
**Addons** tab (zoom, grid, measure and layout live in the **Canvas** tab), and exported
so a host can drive its own toolbar from the same data.

| Addon | Storybook equivalent | What it does |
| --- | --- | --- |
| **Viewport** | `addon-viewport` | Pins the canvas to a real unistyle breakpoint (375 / 768 / 1280), capped at the stage so a wide preset never overflows |
| **Backgrounds** | `addon-backgrounds` | Theme surface (default), forced light/dark to check contrast against the other mode, plus a transparency checker |
| **Pseudo state** | `addon-pseudo-states` | Forces `hover` / `focus` / `active` / `disabled` |
| **Outline** | `addon-outline` | Outlines every box in the preview subtree (chrome untouched) |
| **Locale** | `addon-toolbars` / RTL addons | Switches locale (`ctx.locale`) and flips the preview to `dir="rtl"` |
| **Layout** (Canvas tab) | `parameters.layout` | `centered` / `padded` (top-left, 16px gutter) / `fullscreen` (no gutter, the whole stage); `?layout=` in the link |

**The pseudo-state one is genuinely cheaper on this stack.**
`@storybook/addon-pseudo-states` has to rewrite the emitted stylesheet — rename
`:hover` rules to `.pseudo-hover` classes — because a browser will not let you
force a real pseudo class. rocketstyle already models pseudo state as *data*:
`hover` / `active` / `focus` are reserved props that land in
`$rocketstate.pseudo`, and the bases render the matching theme block whenever
the flag is set. So forcing a state is passing a prop, and what paints is the
component's **real** pseudo CSS — the e2e asserts that the forced style and a
genuine pointer hover produce the same declaration.

To opt a catalog in, spread the forced props onto the component you render:

```tsx
render: (v, ctx) => <Button {...ctx.pseudo} variant={v.variant}>{v.label}</Button>
```

`ctx.pseudo` is `{}` when nothing is forced, so the spread is unconditional. It
is a getter, so reading it inside `render` tracks the signal and the preview
re-renders when the addon changes.

This only works for components that declare hover/focus/active in rocketstyle's
**theme keys** (`hover: { … }`) rather than as raw `&:hover { … }` CSS — which
is the idiomatic form anyway, since the bases render those blocks under the real
selector too.

The Locale addon's real value is the **direction** flip, not the tag: `dir="rtl"`
is what exposes hardcoded `margin-left`, one-sided borders and unmirrored icons.
That half needs no catalog cooperation. To translate as well, read `ctx.locale`
(a BCP-47 tag) — e.g. feed it to `@pyreon/i18n`'s `createI18n({ locale })`.

Everything else is a rocketstyle dimension (`size` for viewport, `variant` for
background, `state` for outline, `multiple` for layout), so the addons add **zero inline styles** and
resolve through the same class cache as the rest of the workbench.

## The app shell, theme and `?embed`

The workbench is the Pyreon app shell: a 48px top bar, the catalog column
(220px, draggable), and a main column of scenario strip → canvas → the 13
panels (Controls, Schema, Actions, A11y, Perf, Permissions, Query, Store,
Update cause, Reactive coverage, Lens, Canvas, Addons), split by a draggable,
keyboard-operable divider. Below 860px the catalog is a modal drawer.
Every panel except Controls, Actions, A11y, Canvas and Addons loads its body
the first time its tab opens (`views/panels/lazy.tsx`); the tab strip and `?p=`
links never wait for it.

Four panels read data no other workbench has:

- **Permissions** renders the scenario as every role sees it, side by side,
  each under its own recording `can()`, and judges each render against the
  role's policy (`presets.roles`, or the shipped four): an enabled action whose
  label starts with a known verb (`Delete`, `Remove`, `Save`, `Edit`, …) is
  flagged when the role's consulted key for that verb was denied, or — with no
  `can()` behind it — when the policy withholds the verb from the role. A
  component that consulted nothing is unguarded on every card.
- **Schema** lists where every control came from (`schema`, `rocketstyle
  dimension`, `prop type`, `content seed`, `defineComponent`, or the
  hand-written `catalog`), and under `atlas dev` marks a prop that appeared on
  a rescan as `new` / "added N min ago" (`WorkbenchControl.source` /
  `addedAt`).
- **Reactive coverage** lists every DOM binding of the selected component by
  name — `aria-busy ← loading`, `class ← variant, size, mode, theme` — with its
  kind, how many times it updated after its mount, and a status that is a
  shape and a word (✓ covered, ○ never fired, ↻ rebuilt by a re-mount).
  Uncovered rows come first, each saying what would exercise it (the control
  to change, the state to interact with, the theme switch). The % bar reads
  the same rows. Record re-mounts the preview, so its bindings are counted
  from their first run; the list re-samples while you work. A production
  build has no reactive graph, and the panel says so instead of a score.
- **Control edits update the preview in place.** `render` receives live
  values — one getter per key — so a component's bindings re-run on an edit
  instead of the component being re-mounted. A key the catalog's `render`
  reads itself (to branch on it) still re-mounts the preview when it changes.
  The generated catalog keeps the getters (`mergeArgs` / `setArg` /
  `argReader` from `@pyreon/atlas/core`).
- **Lens** prints a **Fix:** line under a verdict worth acting on — a detector
  footgun's own rewrite (`ReactivityFinding.fix` from `@pyreon/compiler`), or
  how to read a baked-once value live.

**Colours live in one file** — [`src/ui/theme.ts`](./src/ui/theme.ts):

- `CHROME_PALETTES` — the chrome's dark and light palettes (the Pyreon design
  system's ink / paper / ember values). `CHROME_TOKENS` hands components
  `var(--atlas-*)` references, and `chromeThemeCss()` emits both palettes keyed
  on `:root[data-theme]`, so a mode flip is one attribute write. Every text
  role passes 4.5:1 on every surface in both modes — computed in
  `tests/theme-contrast.test.ts`, and audited in the browser at five widths by
  `e2e/atlas-shell.spec.ts`.
- `tokens(brand, dark)` / `THEMES` — the PREVIEW brands (Ember, Aurora,
  Forest, Contrast) a catalog built on Atlas's `el` / `txt` bases styles from.
  The preview renders inside its own `<PyreonUI>` with these, so the chrome and
  the component under test never restyle each other.
- `PREVIEW_COLORS` — the fixed surfaces and debug overlays the preview tools
  paint (forced light / dark backgrounds, the checker, Outline, the A11y
  highlight).

**The mode follows the shared Pyreon preference**: `localStorage['pyreon-theme']`
(`'light' | 'dark'`), otherwise `prefers-color-scheme`. `themeBootScript()` is
the inline `<head>` script that applies it before first paint — `atlas dev` and
`atlas build` inline it; a host that mounts `<Workbench>` itself should too.
The toggle writes the key; a `?dark=0|1` link overrides it for that view.

**`?embed`** renders the bare app for an iframe: the theme toggle is hidden
(the host passes `&dark=`), nothing is written to the host's storage, and the
flag survives the workbench's own URL rewrites.

## Styling convention

Chrome components declare styles as **structured unistyle keys**, not raw CSS
strings:

```ts
export const AddonBody = el
  .attrs({ tag: 'div', css: 'display:flex;flex-direction:column;align-items:stretch;' })
  .theme(() => ({ flex: '1', overflowY: 'auto', padding: '16px' }))
```

Pseudo-states are `hover` / `focus` / `active` / `disabled` **theme keys** (the
bases render them under the real selector *and* when the Pseudo-state addon
forces the flag) — never `&:hover { … }` inside a string.

Before touching this: `animation` in a theme is written after `keyframe`
(`keyframe` + `animation`), so the CSS shorthand with a name of its own stays in
an `extendCss` residual. A key that is no CSS property writes nothing; the
console names it in development.

`.attrs({ css })` and `.theme()` are **not** duplicates — they style different
nodes of Element's structure. Removing the `css` blobs changes 405 computed
properties (measured); keep both.

## AI assets — so agents make no mistakes

Atlas generates the assets an AI agent needs to use the whole library correctly
on the first try, token-efficiently (so agents are fast and cheap):

- `graph.toAgentGuide()` — a **prescriptive, compact** guide: exact allowed prop
  values, a known-correct example, and what to avoid, per component.
- `graph.toLlmsText()` — the browsable `llms.txt`-style catalog.
- `graph.toJSON()` — the full typed machine surface (for MCP / structured tools).
- `graph.search(query)` — ranked search across names, tags, props, and scenarios.

`aiAssetsPlugin({ onAsset })` generates all three assets in the graph stage and
hands them to your sink (write a file, feed an MCP server) — persistence stays
out of the pure core. Example `toAgentGuide()` output:

```text
## Button [form]
required: label(text), state(primary|secondary|danger), size(small|medium|large), disabled(bool)
correct: {"state":"primary","size":"small","label":"Text","disabled":false}
avoid: "Empty" — missing accessible name: "label" is empty
```

## Try it

```sh
bun run --filter='@pyreon/atlas' demo
```

The demo describes three components (Button, TextInput, Badge) and derives a
**verified catalog with ZERO authored stories** — including the verify pipeline
correctly **flagging** the deliberately-empty edge cases:

```text
## Button
Button — 12 scenario(s), 11 passing. Props: label, state, size, disabled.
tags: form
scenarios (12):
  - state=primary · size=small [auto-variant] [pass]
  - …
  - Empty [auto-variant] [FAIL]
  - Long content [auto-variant] [pass]
…
Atlas derived 3 components and 22 verified scenarios (3 flagged) — from ZERO authored stories.

Flagged by the verify pipeline:
  • Button / "Empty": missing accessible name: "label" is empty
```

## Writing a plugin

Every Atlas capability is a plugin on one contract, contributing to one or more
of the four pipeline stages:

```ts
import { defineAtlasPlugin } from '@pyreon/atlas/plugins'

export const myPlugin = defineAtlasPlugin({
  name: 'my-plugin',
  discover(ctx) { /* contribute components */ return [] },
  decorate(ci) { /* enrich a component (scenarios, controls, tags) */ return ci },
  verify(ctx) { /* return the checks this plugin owns */ return {} },
  graph(ctx) { /* run once over the whole assembled graph */ },
})
```

## Roadmap (this package is the foundation)

Shipped: `core` (domain model + engine) and `plugins` (API + built-ins). Next
layers build on top: `auto` (real component discovery + type→control extraction
via the compiler), `verify` (the mount harness + interaction check ship; axe
a11y, reactive-prop liveness and snapshot are next), `graph`/`ai` (MCP server +
grounded generation),
`server` (dev server on `@pyreon/zero`), `ui` (the workbench), and `compat`
(Storybook interop).

**Pyreon-stack only.** The `ui` and `server` layers are built exclusively on the
Pyreon stack — `@pyreon/zero` plus the **public** ui-system packages
(`@pyreon/rocketstyle` / `styler` / `unistyle` / `elements` / `attrs`) over
`@pyreon/core` / `runtime-dom`. Atlas does **not** depend on the private
`@pyreon/ui-components` library; it defines its own components on the ui-system
primitives.

## License

MIT
