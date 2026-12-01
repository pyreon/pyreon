# Tool packages — atlas, lathe, loom, testing, CLI

Read before touching `packages/tools/{atlas,lathe,loom,cli}` or `@pyreon/testing`.

## `@pyreon/atlas` — component workbench

Derives a verified, machine-readable component catalog from source. You write no stories.

### Commands

| Command | What it does |
| --- | --- |
| `atlas init [dir]` | Detects workspace packages and writes `atlas.config.ts`. `--force`, `--dry-run`, `--title`. |
| `atlas scan [dir]` | Builds the catalog; writes `atlas-catalog.json` + `atlas-agent-guide.md`. Exits non-zero when any scenario fails a check. `--no-mount` = static only (never imports project modules). |
| `atlas verify [Component] [dir]` | Re-checks one component for the write → verify → fix loop. `--json`. |
| `atlas check <Component> [json]` | Validates a proposed usage against the derived contract (catches `state="primry"`). Non-zero on findings. |
| `atlas dev [dir]` | Zero-config workbench on the real Vite compiler. |
| `atlas verify-browser [dir]` | Browser half of verification in real Chromium. `--update-snapshots`. Needs `playwright-core` (optional peer). |
| `atlas build [dir]` | Static site. `--out` (default `atlas-dist`), `--title`, `--base`. |

### Scan and scenarios

- Controls come from props; scenarios from variant axes, including rocketstyle dimensions. Distinct same-named components retain separate file identities in both discovery passes; runtime re-exports deduplicate only when both the export name and component value match. Static claims are file-qualified, so they cannot suppress a different chain sharing the name.
- Variant scenarios fan one axis at a time (`Σ|axis|`). `matrix: 'full'` opts into the full `Π|axis|` product. `Default` uses the component's own default per axis (`props.x ?? 'v'`; unset when optional with none), never the union's first member.
- Every component gets a `Default` scenario. An authored `Default` in `atlas.config.ts` is the base for every derived scenario, and its args stay live (render-prop children and `h()` trees reach the canvas intact).
- Edge cases target a content prop.
- Every scenario gets placeholder content derived from the rendered tag (`__rs_attrs` / `__rs_component`) or the base a chain renders through (e.g. `open: true` for `ModalBase`). One `materializeContent` applies it in the verify harness, the SSR-parity check and the workbench render; keep it single-sourced.
- A scenario that mounts no DOM (no element, no text, nothing portaled) fails `interaction` with `empty-render`. An `auto-edge` scenario reports it without failing.
- Config escape hatches: `browserOnly: [...]` for components that return `null` on the server; `parts: { TabPanel: 'Tabs' }` for components that only render inside a parent (the canvas shows the parent's opening scenario).

### Verification

- Six checks per scenario, listed once in `CHECK_KEYS` (`atlas/src/core/types.ts`): `a11y`, `interaction`, `reactivityCoverage`, `leak`, `snapshot`, `ssrParity`. Iterate that list; never hand-write a copy.
- The report names which check failed: a `checks` row (`a11y 18/20 ✗ · interaction 43/43 · …`, from `formatCheckTally`) plus `not run` rows with reasons (`formatNotRun`). The human output uses the shared `@pyreon/ansi` look (header first, verdict last); `--json` is the machine surface and is snapshot-locked (`src/cli/tests/machine-output-lock.test.ts`).
- `N verified` counts scenarios, not checks. A scenario that ran two of six checks still counts as verified, so read the `not run` rows.
- Findings are `{ code, message, fix? }` (catalog v2); `code` is stable. MCP refuses a v1 catalog.
- `atlas verify <Component>` verifies only the match and never writes the catalog. An unmatched name or a run that verified nothing exits non-zero.
- `--check` (on `scan` and `verify`) ratchets against the committed catalog: non-zero on a regression or a failure the baseline did not have (a failing new scenario included), zero for failures the baseline already has, never rewrites the baseline, missing baseline = exit 0. A check that stopped running counts as a regression — losing coverage makes the counts improve.
- `atlas verify-browser` measures reactive coverage on the page's own devtools-bridge instance and diffs snapshots against `./atlas-snapshots`, merging verdicts into `atlas-catalog.json`.

### Workbench and static build

- The workbench is a `@pyreon/zero` app shipped in the package (`packages/tools/atlas/app/`): `index.html`, `src/entry-client.ts`, and file routes `/`, `/[component]` and `/[...rest]` under ONE `_layout.tsx` that renders `<Workbench>` (the leaves render nothing, so moving between components never remounts it). zero's router OWNS the component URL: `app/src/shell.tsx` hands the workbench a `WorkbenchRoute` (`id()` from the route params, `go()` = `router.replace`), and the model never parses or builds a path (`location.pathname` guessing wrote `/sub/old-name/button/` for a stale link). A route naming no catalog id (stale link, extra segments → the catch-all) selects the default component and navigates the router there. The client router uses `trailingSlash: 'add'` (`startClient({ trailingSlash })`): every page is a `<id>/index.html` directory. Without a `route` prop (an embedded workbench) the selection travels in `?c=`. `atlas dev` serves it (`src/dev/server.ts`) and `atlas build` builds it (`src/build/static.ts`) with the same chain — `@pyreon/vite-plugin`, `zero({ mode: 'ssg' })`, `atlasDevPlugin` — set up in `src/dev/zero-app.ts`. Never add a second entry or HTML shell for one of the two commands.
- The Vite root is the APP (zero routes `<root>/src/routes`); project files are imported by absolute path, the project's workspace is in `server.fs.allow` (from its realpath), `projectDirs()` points the root-relative defaults that belong to the project back at it: `envDir`, `publicDir` (served in dev, copied by the build) and `cacheDir` (`<project>/node_modules/.cache/atlas-vite`; zero writes its temporary SSG/SSR entry there, never into the installed app, which may be read-only). `src/dev/project-vite.ts` loads the project's own `vite.config.*` (`loadConfigFromFile`) and merges its `plugins` (minus its own `pyreon()` / `zero()`, by name), `resolve` (alias stays the scan's), `css` (a relative `css.postcss` resolved against the project; PostCSS searched from the project by default), `define` and `envPrefix`. Tailwind v4 scans from Vite's root, so `tailwindSourcePlugin` appends `@source "<project>"` to a CSS root importing `tailwindcss` without its own `source(...)` (verified by hand with real Tailwind; Tailwind is not a repo dependency, the rule is unit-tested). The scan's module loader does NOT apply the project's plugins or `define` (only `resolve.alias`). `pyreon({ projectContext: false })`: the dev server's `.pyreon/context.json` would otherwise describe the app and land in the install (`!app/.pyreon` in `files` as well). Every route is `renderMode = 'spa'` (the workbench mounts browser components; it is never server-rendered) and the layout loads the workbench with `lazy()` behind `import.meta.env.SSR`, so zero's SSG pass never evaluates or bundles the catalog in Node. The build passes `ssg.paths` = `/` + one path per catalog id (`pageIds` guards each as a directory name); zero writes the client shell at each. `zero({ port, base })` is passed explicitly — zero's `config` hook otherwise wins over the inline Vite config (port 3000, base `/`). `--base` must be absolute.
- `atlasDevPlugin` supplies `virtual:atlas/catalog`, `virtual:atlas/shell` (the title), the `/__atlas/rpc` channel (dev) and a `transformIndexHtml` hook for the title, theme boot, fonts and, in a build, the baked RPC answers (function replacers: titles and component source are user text and may carry `$&`). The verify bridge (`__ATLAS_VERIFY__`) lives in `app/src/verify-bridge.ts` behind `import.meta.env.DEV` and imports the UI from the same subpath as the shell, so the page holds one UI module. Shipped app files import the package's PUBLIC subpaths (`@pyreon/atlas/ui`, `@pyreon/loom/ui`, `@pyreon/loom/core`), never `../../src/…`: the publish strips `src/` from a package that builds to `lib/`. Gate: `check-shipped-src-imports` (validate-fast); real proof: `published-package.test.ts` in atlas and loom builds from the packed tarball (`scripts/emulate-published-install.ts`).
- Previews (canvas, Theme Lab tiles, role cards) render inside an empty MEMORY router of their own (`isolated()` in `model.ts`): a previewed component's `useRoute()` / `useRouter()` never reach the workbench's (or an embedding host's) router. The preview containers carry `data-allow-reload`, which the router's plain-`<a href>` dev warning honours on an ancestor, so a component's own links do not warn about the workbench's router.
- Component edits are in-place HMR: the generated catalog binds its component modules with `let` and exports `__atlasHot` (module id, real path + as written → setter); `app/src/hot.ts` chains onto `globalThis.__pyreon_hmr_swap__` (which `@pyreon/vite-plugin`'s per-module accept calls), swaps the namespace and calls `restartPreview({ theme: false })`, delegating anything else to the previous handler. Installed in the shell's `onMount`, after every router the mount creates. A memory router never claims that hook (router change), so the preview's own router cannot take it from the page's. A rescan that re-derives a byte-identical catalog sends no reload; a changed catalog (props, variants, config, a new component) invalidates it and reloads. Locked by the atlas-dev e2e "component edits are in-place HMR".
- `vite`, `@pyreon/vite-plugin`, `@pyreon/zero` (and `@pyreon/head` / `server` / `runtime-server`, which zero's generated SSG entry imports from the app directory) are optional peers; `atlas scan` needs none. `app/` must stay in the package's `files`; it is typechecked by its own `app/tsconfig.json` (`typecheck` runs both).
- The app shell (`src/ui/Workbench.tsx`): top bar → catalog | scenario strip → canvas → panels. Panel tab order IS registration order (`views/panels/registerBuiltinPanels.ts`); ids are stable (`p=why`, `p=data`, `p=reactivity` in links) even where titles read "Update cause", "Query", "Reactive coverage". Below 860px (`COMPACT_QUERY` in `model.ts`) the catalog is a modal drawer.
- Colours live ONLY in `src/ui/theme.ts`: `CHROME_PALETTES` (chrome, dark + light, emitted as `--atlas-*` custom properties keyed on `:root[data-theme]`), `tokens(brand, dark)` (preview brands, rendered inside the preview's own `<PyreonUI>`), `PREVIEW_COLORS` (preview tools). A component never carries a raw hex. Text roles pass 4.5:1 in both modes — `tests/theme-contrast.test.ts` computes it, `e2e/atlas-shell.spec.ts` audits the rendered page at 320/390/768/1024/1440.
- The mode is the shared `pyreon-theme` preference (else the OS), applied before first paint by `themeBootScript()` in the dev/build shells. `?dark=` in a link overrides it and is written to the URL only when it differs from the preference. `?embed` = guest mode: no theme toggle, no storage writes, the flag survives URL rewrites.
- unistyle DROPS an unmapped theme key and wraps `backgroundImage` in `url()` — gradients and `font-variant-numeric` go in `extendCss`.
- `atlas dev` re-derives the catalog when a scanned file changes (debounced; a failed rescan keeps the previous catalog). The canvas opens on `Default` with all its args; a link carries only edits.
- `atlas build` bakes the node-answered panels (Docs source, Reactivity Lens) into each page, so a serverless deploy keeps real verdicts. An uncomputable answer bakes its reason.
- Heavy panel bodies are lazy (`views/panels/lazy.tsx`): metadata in `registerBuiltinPanels.ts`, the body a chunk loaded on first open. The shell keeps a panel's node across tab switches by RE-MOUNTING it, so a lazily built body is memoised (`built ??=`) and a panel must not rely on a build-time `effect()` surviving a switch — drive imperative writes from refs and the code that changes the data (the coverage bar does).
- Live preview values (`src/ui/live-args.ts`): the workbench preview calls `render` with one GETTER per key, each a value-gated eager computed, so an edit updates bindings in place. A key `render` reads while rendering is a remount key (watcher in `model.ts`). Never spread or `Object.assign` the args on the way to the component — the generated catalog uses `mergeArgs` / `setArg` / `argReader` (core/content.ts); a spread silently brings back a re-mount per edit (atlas-dev e2e "updates a DERIVED component in place"). Theme Lab tiles and role cards keep plain snapshot values.
- Reactive coverage = named bindings (`binding-rows.ts`, lazy with the panel): `model.previewScope()` brackets each preview mount with id probes (`MountMark`, mounted first and last INSIDE the subtree — a probe in `preview()` would claim the canvas's own reactive child), maps live-value cells to control keys and the per-restart theme cells to `theme`/`mode`, and ignores Atlas's own nodes. `bindingRows` merges a binding across re-mounts by name + position. Recording calls `restartPreview()` (a session only sees nodes created inside it) and re-samples on `previewMounts`. verify-browser re-mounts per scenario with `restartPreview({ theme: false })`.
- Permissions: one card per role via `model.previewAs(roleId)` (a fresh recording `can()` per render); verdicts from `judgeRole` (`permission-sets.ts`). Schema: `schemaRows` over `WorkbenchControl.source` (set by each producer: `prop-type`, `dimension`, `content`, `spec`) and `addedAt` (`dev/control-history.ts`, bounded by the current catalog). Lens "Fix:": `lensFix` (`lens-client.ts`) over `ReactivityFinding.fix`. Layout: `?layout=`, a `multiple` dimension on Stage / Frame / PreviewSurface.
- - `e2e/atlas-ui-components.spec.ts` builds the real ui-components library and checks every page.

### Config and monorepos

- `atlas.config.ts` is optional: theme, wrapper, presets, authored `play` scenarios, `title`, `pages`. `pages` is presentation only and never overrides the real `name` (it drives imports and source lookup).
- `projects: [{ name, dir }]` merges packages into one catalog. Identity is `componentKey` = `project/Name` (bare `Name` outside a monorepo). An ambiguous bare name refuses and lists candidates; `pages` / `scenarios` accept `Core/Button` or a bare `Button` (every match).
- No singleton sentinel by design: the scan loader loads projects that themselves import atlas.

## `@pyreon/lathe` — OpenAPI client generator

OpenAPI 3.x in; `@pyreon/validate` schemas, `@pyreon/http` endpoints, `@pyreon/query` hooks, mock fixtures and `@pyreon/atlas` scenarios out.

### Commands

- `lathe generate [spec]` — write the client.
- `lathe check [spec]` — generate in memory; fail if output is stale (the `gen-docs --check` contract).
- `lathe pull <url>` — fetch a remote spec to the configured input path.
- Options: `--target web|multiplatform`, `--out` / `--output` (default `./src/gen`), `--base-url`, `--plugins a,b`, `--client pyreon|fetch|axios|ky`, `--validator pyreon|zod`, `--strict-native`, `--fail-on-breaking`, `--json`, `--watch` / `-w`.

### Input

- YAML 1.2 core through the `yaml` package: anchors and merge keys resolve; duplicate keys, multi-document streams, custom tags and non-JSON values are refused with a line number.
- Anything the IR cannot represent becomes a `note` with a stable code and JSON pointer.
- Output is deterministic; an unchanged spec regenerates byte-identically.
- A spec is untrusted input. Every local `$ref` goes through ONE check (`localRefEscape` in `input/bundle.ts`, called from `collectDocuments*`): it must lie inside the root spec's directory (realpath'd when the caller passes `realpath`; `refRoot` widens it). Every remote read goes through `refOriginPolicy` in `cli/pull.ts`: own origin only, redirects followed by hand and re-checked, `refOrigins` / `--ref-origin` to widen. `bundle()` has a node budget (1M + 10 per input node). Emitted file stems pass `isWindowsDeviceName` (`core/naming.ts`). New readers or file-name sources must route through these, not add their own.

### Output layout

- A layered graph, not one barrel: `index.ts` (production), `dev.ts` (fixtures/factories, node-safe), `endpoints/index.ts` + `queries/index.ts` per layer, per-tag files.
- An emitted `package.json` declares `sideEffects`, so the graph tree-shakes regardless of the consuming app's config.
- Dev isolation is structural: `index.ts` never names `./faker`, `./mocks` or `./components`. The entry-point tests run with and without the marker; the no-marker half catches regressions. `/* @__PURE__ */` per declaration does not fix this.
- Plugins: `types`, `schemas`, `client`, `queries`, `mocks`, `faker` (`createX(overrides?)`; spec constraints win over realism), `components`, `atlas`, `docs` (Markdown for the generated client, including native reach), `mcp`, `swift` / `kotlin` (plain `Codable` / `@Serializable` model files in `swift/Models.swift` and `kotlin/Models.kt`, configured by `nativeModels`; `emit/native-models.ts` lowers once into shared declarations, then prints per language, so the two platforms cannot disagree about a shape. Proven by compiling and running a decode program with real `swiftc` / `kotlinc` + the serialization plugin, and never passed to the `format` hook).
- `responseValidation: 'off'` (project or `operations.<id>`) emits those endpoints TYPES ONLY (`isUnchecked` in `emit/client.ts`): the response is a parse-function TYPE in the generics (`(raw: unknown) => Items`, inferred by `@pyreon/http`'s `ValidatorOutput` and the adapters' `Infer`), error keys map to the identity `unchecked` from `client.ts` so `err.matched` still works, stream events parse with a cast, and every model is an `import type`. Nothing reaches the schema modules or the validator; `response-validation-off.test.ts` bundles one endpoint to prove it. A runtime `configureApi({ validate: 'strict' })` has nothing to check those endpoints against — documented, by design.
- Every read hook takes `args` FIRST (optional when the operation has no input) and `options` second, with a `key: (base) => key` option; `queryKey` stays omitted. A hook that took options first let `meta` land in TanStack's query meta (#4841).

### `target: 'multiplatform'`

- PMTC sees one file's top level, so the native target emits one self-contained module per tag.
- It runs the real native compiler over its output and asserts the positive markers (`PyreonQuery<`, `PyreonStream<`, `PyreonZodSchema_`) and no leaked web-only symbols. Zero warnings is not evidence. A `does NOT compile` warning counts as broken; an absent compiler skips loudly.
- Per-operation reach is reported in spec terms (`lathe/src/core/generate.ts`):
  - a relative or missing `baseUrl` makes every operation `web-only` (PMTC bakes the request URL at compile time);
  - a non-stream `POST`/`PUT`/`PATCH`/`DELETE` with a JSON body (or none) and a typed JSON response (or no content) reaches native through a generated `<Op>Mutation` component: `useMutation<T, E, Vars>(op.mutation())` lowered by `@pyreon/query`'s native plugin to `PyreonMutation`, the request built at the `mutate({ params, json })` call inside the component, `children(mutate, data?, isPending, error)`. A non-JSON body or response, a required query/header/cookie parameter, a path param named `json`/`children`, or `hook: false` stays `web-only` with the reason. The reach report and the emitter ask ONE predicate (`hasNativeMutationComponent` / `nativeMutationBlocker`); the verifier wants `PyreonMutation<` wherever the source says `useMutation`;
  - GET operations with path parameters reach native — the param becomes a component prop and lowers through `useQuery`;
  - a stream-only operation (SSE / NDJSON) with a typed event, or SSE read as text, reaches native through a generated `<Op>Stream` component (`useStream` over `@pyreon/http/stream` → the native `PyreonStream` runtime). Non-GET streams are triggered with `enabled` and a `json` body prop; an untyped stream stays `web-only` and names the missing event type. The reach report and the emitter ask ONE predicate (`hasNativeStreamComponent`).
- Native TYPES go through ONE view (`emit/native-types.ts`, used by model declarations and `nativeTs`): PMTC declares a struct only for a named object with fields and drops every other alias SILENTLY, so a `$ref` to a non-struct model is expanded in place, a nullable struct model is declared as its object and referenced as `Name | null` (#4923), and an inline object as an array item / map value is hoisted to a named declaration. Only struct models get a `zodSchema(…)` / `s.object(…)` binding; a map is `record(string(), V)` on the native path too, lowered by `@pyreon/validation`'s recogniser (#4924), `V?` for a nullable value. A hoisted name is claimed before its fields are viewed, and the names PMTC's own inline-object lift will take (`<owner><Field>`, PMTC's casing) are reserved first, so the two never collide. The recogniser builds every SYNTHESIZED type name (`<Binding>_<Key>_Value` / `_Item`, union cases) from identifier-safe segments made unique per schema tree: a spec property name is untrusted input. A shape whose every field is dropped lowers to an empty struct with a warning naming the fields, never to a verbatim `zodSchema(…)`. Free-form JSON (`unknown`) has no native type: `native-free-form-json` note, walked over the models AND the native view of each `web+native` operation's response, body and stream event.
- A non-Pyreon `--client` with `target: 'multiplatform'` is refused.

## `@pyreon/loom` — dependency observatory

- `loom scan [dir]` reads the workspace like an install tool (npm/bun/yarn/pnpm globs, including `packages/*/*`) and reports the fabric as data. Writes `loom-report.json` next to the root manifest; exits non-zero on error-severity findings. Flags: `--strict`, `--no-imports`, `--no-write`, `--json` (report only on stdout).
- `loom dev [dir]` (`--port=`) serves the observatory UI, built on the public Pyreon UI stack. Theme = the shared `pyreon-theme` key (legacy `loom:theme` read as a fallback), else the OS, dark by default; `THEME_BOOT` (dev server) and `app/index.html` apply it before first paint and must stay identical. Palette in `src/ui/theme.ts`, contrast computed in `tests/theme.test.ts`. Layout = the tool-app design (`Loom.html`): 48 px top bar, 240 px list by depth, 42 px view bar, 340 px rail (290 at ≤1100), 28 px status bar; list drawer ≤860, rail drawer ≤760. High-cardinality rows (list, chips, graph, matrices, tables) are plain elements + global classes in `global-css.ts`; selection reaches the graph and matrices as ONE `<style>` string (`selection-css.ts`). The report's `gate` (`{ strict, exit }`) and `issue.ignored` feed the top bar and status bar. Layout locked by `e2e/loom-layout.spec.ts` (5 widths × 2 themes, no overflow).
- `loom build [dir]` prerenders it to a static site (`--out=`, default `loom-dist`; `--base=`). `vite`, `@pyreon/vite-plugin` and `@pyreon/zero` are optional peers; `scan` needs none.
- Report: internal graph (depths, runtime cycles only, blast radius), external version usage, and 8 finding codes: `version-drift`, `internal-range`, `cycle`, `phantom-dep`, `phantom-type-dep`, `prod-import-of-dev-dep`, `unused-dep` (info), `stale-ignore`. `internal-range` owns every edge to a workspace member, peers included; the old `peer-mismatch` warning could only fire on an edge `internal-range` had already reported, so it was retired and its fact moved into the `internal-range` finding: the message, `details.peerMajorMismatch: true`, and a severity floor (`peerMajorFloor` in `report.ts`: a `loom.severity` override to `info` leaves such a finding at `warning`). `RETIRED_CODES` (`core/retired-codes.ts`) turns a config that still names `peer-mismatch` (severity key or ignore `code`) into a targeted error (#4391).
- `buildReport` reports a `loom.ignore` entry that does nothing as `stale-ignore` (warning, `loom.severity`-overridable): one that matches NO finding at any severity (judged on the findings before suppression, so an entry for a live `info` finding — an `unused-dep`, a code lowered while it is burned down — stays live), or one whose every match an EARLIER entry already takes ("shadowed by …", `details.shadowedBy`). The finding points at where the entry is declared (`details.declaredIn`: `package.json`, or the `pyreon.config.*` file via `LoomSettings.ignoresFrom`), not the package it names. Under `--no-imports` entries for lexical codes (or with no `code`) are skipped. Locked by `core.test.ts` "stale loom.ignore entries", including "the monorepo has none".
- Type-aware: type-only imports/exports and `.d.ts` files are tracked apart from runtime imports; tsconfig `paths` aliases are never packages. The import scan strips comments and template literals.
- Config: root `package.json` `loom` key or a `loom` section in `pyreon.config.*` (same shape; `package.json` wins per key): `devPaths` (globs that are not shipping source), `ignore` (`[{ pkg?, dep?, code?, reason }]`, reason required), `strict`, per-code `severity`.
- Reads declared manifests only — no lockfile or registry.
- Served to agents by MCP `get_dependency_fabric`.
- No singleton sentinel (tool precedent).

## `@pyreon/testing` — public test kit

- Testing-Library parity: `render` / `screen` / `cleanup`, the full query families, `fireEvent`, `waitFor` / `waitForElementToBeRemoved`, `renderHook`.
- `fireEvent` dispatches real bubbling events through Pyreon's delegation root.
- `renderHook` runs the hook once; `rerender` updates the reactive props signal.
- jest-dom matchers via `@pyreon/testing/matchers`; the `/vitest` setup file adds auto-cleanup + matchers.
- Pyreon-specific matchers: `expectSignal` / `expectEffect` (fire counts, re-runs) and `expectGarbageCollected` / `expectNoReactiveLeak`.
- Subpaths gated on optional peers, not re-exported from the main entry:
  - `/form` — `renderForm`, `fillForm` / `submitForm` by accessible label through real events, `expectForm`;
  - `/ui` — `renderWithTheme` + reactive `setMode`, `expectComputedStyle` (real-browser territory);
  - `/router` — `renderWithRouter` is async and settles the initial route via `router.preload`; its router defaults to `mode: 'memory'` (no `location` writes between tests), so `useLoaderData` is populated on first render; `navigate()` resolves post-commit; `expectRouter.toBeAt` matches a pattern or a concrete path;
  - `/store` — `installStoreReset` / `withFreshStore`;
  - `/i18n` — `renderWithI18n` + `setLocale`;
  - `/toast` — `expectToast` / `findToast` / `clearToasts` (store-level, string messages only);
  - `/query` — `renderWithQueryClient` / `createTestQueryClient` (retry off, `gcTime: Infinity`).
- Every harness takes `wrapper` for provider composition.
- Conventions: fluent assertions (`expectForm(form).toBeValid()`), never `expect.extend`; wraps `@testing-library/dom` + `jest-dom`.
- Browser package. Distinct from the private `@pyreon/test-utils` (framework-internal helpers).

## `pyreon` CLI

- `pyreon check [paths]` — file-scoped compiler-detector scan (`detectPyreonPatterns` + `detectReactPatterns`) with inline fixes. No paths → git-changed `.ts/.tsx`. `--fix` applies `migratePyreonCode` + `migrateReactCode`; `--json`. Non-zero on findings. Terminal twin of MCP `validate`. A file that does not parse is a `syntax-error` finding and `--fix` skips it.

### Unparseable input never gets a clean verdict

The detectors, codemods and Reactivity Lens parse with `ts.createSourceFile`, which recovers from syntax errors, and oxc (the lint engine) does too: on broken input they return nothing, and "nothing" used to become a clean verdict. Every surface that turns "no findings" into a pass checks first:

- `findSyntaxErrors(code, filename)` in `@pyreon/compiler/analyze` is the one "did this parse?" answer, using the detectors' parser in the filename's mode (`.ts` → TS, `.jsx`/`.js` → JSX-enabled JS, else TSX). `pyreon check` and `auditIslands` use it.
- MCP source-taking tools (`validate`, `explain_reactivity`, `migrate_react`, `migrate_pyreon`, `componentSource` of `diagnose` / `explain_error`) go through `prepareSnippet` in `packages/tools/mcp/src/snippet-input.ts`: empty input, non-JS/TS filenames and markdown are reported; ONE surrounding fence is stripped (a fenced block otherwise PARSES, as a chain of tagged template literals, so the detectors see a string); a syntax error is the verdict, with partial-tree findings listed under it. The `✓ No issues found…` and `Found N issues:` texts for valid input are quoted verbatim in docs and promo material: do not change them.
- `@pyreon/lint` reports a parse error as one fatal `pyreon-lint/parse-error` diagnostic and runs no rules on that file.
- The lint LSP lints each document with its nearest `.pyreonlintrc.json`; with none, it uses the client's `initializationOptions.preset` (validated with `isPresetName`; an unknown name falls back to `recommended`). The VS Code extension (`packages/tools/lint/vscode`) sends its `pyreonLint.preset` setting that way, and `vscode-preset-setting.test.ts` keeps the setting's enum equal to `PresetName`.

A new tool or command that reports "clean" for source text must do the same.
- `pyreon add <pkg…>` — installs `@pyreon/*` packages with the lockfile's package manager and prints a setup recipe from `add-recipes.ts` (manifests are not shipped, so recipes cannot come from them). Bare names normalize (`query` → `@pyreon/query`). `--dry-run`, `--json`.
- `pyreon new [name] [--native]` — delegates to `npx @pyreon/create-zero@latest` (or `@pyreon/create-multiplatform@latest` with `--native`); other args pass through; `--dry-run` prints the command.
- `pyreon mcp [args]` — delegates to `npx @pyreon/mcp` without `@latest`, so a project-local `@pyreon/mcp` (matching the installed Pyreon version) wins. Inherits stdio. `--dry-run` passes through.
- `pyreon plain [paths] [--write] [--json]` — Plain Mode readiness report (per-file convertibility, each declined shape named, histogram). `--write` applies the classic → plain codemod. No paths → whole tree under cwd.
- `pyreon lint` (forwards every `pyreon-lint` flag via `runCli`), `pyreon info` (env + `@pyreon/*` version skew), `pyreon upgrade` (align versions, then run the versioned codemods the upgrade crosses — `packages/tools/cli/src/codemods`; a `@pyreon/zero` minor changeset must carry `Upgrade: none | codemod <id> | manual — <reason>`, gated by `check-breaking-changeset-codemod`).
- `pyreon atlas`, `pyreon lathe`, `pyreon loom` forward to those tools.
- Every command exits through `exitAfterFlush(code)` (`@pyreon/ansi`), never a bare `process.exit` after printing: on a pipe that cut `--json` reports off at 64 KiB (#4799). Reports (`--json`, doctor, check, plain, lint) print through `writeOut(text)`, not `console.log`, which Bun truncates on a full pipe; tests that capture with a `console.log` spy add `stdoutToConsoleLog()` (`cli/src/tests/stdout-to-console.ts`). Hand-written bins (`pyreon-lint`, `atlas`, `pyreon-native`) import it from their own `lib/`. Locked by `cli/src/tests/no-bare-exit-after-output.test.ts`.
- The `pyreon` bin is `bin/pyreon.js`, which calls `runPyreonCli(argv)`. `lib/index.js` is the library entry (`doctor`, `generateContext`) and runs nothing on import: `zero doctor` imports `doctor` from it, and when it was also the bin it ran the whole CLI a second time (two reports; `zero doctor --json` was two JSON documents). The repo's scripts run the source through `bun packages/tools/cli/src/main.ts …`; `index.ts` has no self-run of any kind (an `import.meta.main` guard ships in `lib/` and fires again inside a consumer's bundle). Locked by `piped-output-whole.test.ts`.

## `pyreon doctor`

- `doc-claims/unscoped-runner-command` scans docs pages, every README, and the string, template-literal and JSX text (`stringLiteralText`, a TypeScript-parser walk: comments, code and regex literals blanked — a hand-rolled scanner misread regex literals) of `packages/*/*/src` outside tests/fixtures/`.d.ts`. A command that is right as written (it only runs inside a project that installs the package) goes in `RUNNER_COMMAND_ALLOWANCES` as file → bins + reason — never a blanket skip.
- `doc-claims/unknown-document-format` scans docs pages, every README and every `packages/*/*/src/manifest.ts` for a plain `render(x, '<format>')` call whose format is neither a literal of `@pyreon/document`'s `OutputFormat` (read from `types.ts`) nor registered with `registerRenderer('<format>', …)` in the same file (#4307: `'markdown'` instead of `'md'`). Placeholders like `'<format>'` and method calls (`engine.render(…)`) are not read.
- 15 gates: react-patterns, pyreon-patterns, lint, distribution, doc-claims, islands-audit, ssg-audit, content-audit, native-audit (needs the optional peer `@pyreon/native-compiler`; skips with an install hint when absent), audit-tests, check-dedup, audit-leak-classes, dependency-fabric, plus the slow audit-types and bundle-budgets. Sources: `packages/tools/cli/src/doctor/gates/`.
- `doctor --only islands-audit` audits the nearest package manifest, including flat apps and author `src/lib`; pass the workspace root explicitly to compare packages and examples across the repo.
- Flags: `--full`, `--fix`, `--json`, `--gha`, `--ci`, `--only`, `--skip`, `--roots`, `--format`, `--audit-min-risk`. Anything else is a usage error (an ignored selector would widen the run to every gate).
- `--fix`: the writing gates (react-patterns, then lint — they scan the same files) run first and in sequence; every other gate runs after them, so it reads the fixed source. Every applied edit is an `info` finding (`react-patterns/auto-fixed-*`, `lint/auto-fixed-<rule>`), and nothing the run fixed is reported as still open.
- 0–100 score. The advisory `best-practices` category is excluded from the grade and from `--ci`.
- `dependency-fabric` runs the project's own `@pyreon/loom` (resolved, never fetched) and skips when absent.
- File-scanning gates take their scope from the workspace's own `workspaces` / pnpm globs (`doctor/utils/workspace-roots.ts`, cwd-independent, multi-root aware). `pyreon.doctor.excludeRoots` in the root `package.json` excludes roots.
- An empty scan is a skip with a warning, never a clean pass (`meta.emptyScan`). A skipped category is excluded from the mean, never scored 100. A run where nothing was measured renders `—` and fails `--ci` (`report.measured`).

## `.mcp.json` launcher

The repo's MCP server is launched through `bash -c` with an UNBRACED `$CLAUDE_PROJECT_DIR`, because no working directory is guaranteed. Claude Code substitutes `${VAR}` / `${VAR:-default}` in `.mcp.json` args from its own environment, where `CLAUDE_PROJECT_DIR` is unset, so a braced form becomes `.` before bash runs; the unbraced form reaches bash, which reads it from the server's environment (the `test -n … || CLAUDE_PROJECT_DIR=$PWD` guard covers a genuine absence). When testing a change, simulate both expansion stages, not just the bash one.
