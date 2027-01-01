---
title: '@pyreon/cli'
description: Command-line tools for Pyreon — the doctor health audit (15 gates, 0-100 score), Plain Mode readiness/codemod, anti-pattern scanning, package install recipes, project scaffolding, and the context generator for AI tools.
---

`@pyreon/cli` is the command-line companion for Pyreon projects. It ships the `pyreon` binary with these commands: **`pyreon check`** — a fast, file-scoped anti-pattern scan with inline fixes; **`pyreon plain`** — a Plain-Mode readiness report and classic→plain codemod; **`pyreon add`** — installs `@pyreon/*` packages and prints a tailored setup recipe; **`pyreon new`** — scaffolds a new project; **`pyreon mcp`** / **`pyreon atlas`** / **`pyreon loom`** / **`pyreon lathe`** — thin front doors to the MCP server, the Atlas component workbench, the Loom dependency observatory, and the Lathe spec-to-client generator; **`pyreon doctor`** — a project-wide health audit that runs a battery of independent **gates** in parallel, aggregates every finding into a unified report, and computes a **0-100 health score** with a letter grade and a per-category bar chart; **`pyreon context`** — a project-structure scanner that writes a machine-readable summary for AI coding assistants; **`pyreon info`** — an environment report that lists every installed `@pyreon/*` version and flags version skew before it trips the duplicate-instance guard; **`pyreon upgrade`** — the fix for that skew, aligning every `@pyreon/*` dependency to one version; and **`pyreon lint`** — a thin front door to `@pyreon/lint` that forwards every `pyreon-lint` flag.

<PackageBadge name="@pyreon/cli" href="/docs/cli" />

## Installation

:::code-group

```bash [npm]
npm install -D @pyreon/cli
```

```bash [bun]
bun add -d @pyreon/cli
```

```bash [pnpm]
pnpm add -D @pyreon/cli
```

```bash [yarn]
yarn add -D @pyreon/cli
```

:::

The package installs a single `pyreon` binary. Run it through your package manager's runner without a global install:

:::code-group

```bash [npm]
npx @pyreon/cli doctor
```

```bash [bun]
bunx @pyreon/cli doctor
```

```bash [pnpm]
pnpm exec pyreon doctor
```

```bash [yarn]
yarn pyreon doctor
```

:::

`@pyreon/cli` needs no `typescript` of yours: the codemods and the audit gates parse with the copy that `@pyreon/compiler` installs, so your project can be on any version, TypeScript 7 included. It works in any project — the gates that target Pyreon-specific surfaces (SSG conventions, islands, doc claims) skip gracefully when the project isn't a Pyreon repo.

## Why a doctor command?

Pyreon's quality gates have always existed as a sprawl of standalone scripts — `check-distribution`, `check-doc-claims`, `audit-types`, `audit-tests`, the islands/SSG/content auditors. Each prints its own format, exits its own way, and you have to remember to run all of them. `pyreon doctor` is the **single entry point**: one command runs every gate, isolates failures (a gate that throws never takes down the rest), and rolls the results into one scored report you can read at a glance — or pipe into CI, GitHub Actions, or an AI agent.

The output is modeled after [react.doctor](https://www.react.doctor/): a big score banner, per-category bars, and the top findings with actionable fixes inline.

```bash
pyreon doctor
```

```text
  pyreon doctor · project health audit

  Score:  95/100   Grade: A
  Scope:  1 package root(s) from single package (.)
  Scanned: react-patterns 1 · pyreon-patterns 1 · lint 3 · islands-audit 0 · ssg-audit 0 ·
           content-audit 0 · audit-tests 1 · check-dedup 0

  correctness    ██████████░░  84 · 1E 2W
  performance    skipped
  architecture   ████████████ 100 · clean
  testing        ████████████ 100 · clean
  documentation  skipped
  best-practices clean (advisory — not graded)

  ! 1 gate(s) matched no files — their categories were NOT measured:
     distribution — no published packages found under packages/<category>/<pkg> — this gate audits
       the Pyreon framework repo layout

  Top findings (3 of 3):

  ✗ lint/pyreon/no-classname · Use `class` instead of `className` — Pyreon uses standard HTML
     attributes.
     ↳ src/App.tsx:3:30

  ! react-patterns/class-name-prop · 'className' is a React JSX attribute. Use 'class' in Pyreon
     (standard HTML).
     ↳ src/App.tsx:3:30
     fix: class="app"

  ! react-patterns/react-import · Import from 'react' is a React package. Use Pyreon equivalent.
     ↳ src/App.tsx:1:0
     fix: import { ... } from "@pyreon/core"

  Skipped:
    doc-claims          doc-claim audit targets the Pyreon monorepo (scripts/check-doc-claims.ts not
                        present here)
    dependency-fabric   @pyreon/loom is not installed in this project — install it (`pyreon add
                        @pyreon/loom`) to include dependency health in the score, or run `pyreon
                        loom scan .` directly. Not scored rather than assumed healthy.
    native-audit        no @pyreon/primitives importers found (not a multiplatform project)
    audit-leak-classes  leak-class audit targets the Pyreon monorepo (scripts/audit-leak-classes.ts
                        not present here)
    audit-types         enable with --full
    bundle-budgets      enable with --full

  1 error, 2 warnings · 8 gates · 17 ms
```

By default `pyreon doctor` runs the **13 fast gates** (~2-5s on a warm cache). The 2 slow gates are opt-in via `--full`.

## `pyreon check`

A **fast, file-scoped** scan for Pyreon/React anti-patterns — the terminal-native twin of the MCP `validate` tool. It runs the compiler's two static detectors (`detectPyreonPatterns` for "using Pyreon wrong" footguns, `detectReactPatterns` for "from React" mistakes) over source files and prints each finding **with its inline fix**. It exits non-zero on any finding, and when a path you pass does not exist, so it doubles as a pre-commit / CI gate.

```bash
pyreon check                    # scan git-changed .ts/.tsx files, in every folder (the pre-commit inner loop)
pyreon check src/              # scan a directory (recursive; skips node_modules and build folders)
pyreon check src/App.tsx        # scan specific files
pyreon check --fix              # apply the mechanically-safe auto-fixes in place
pyreon check --json             # machine-readable findings for tooling
pyreon check --gha              # GitHub Actions annotations (inline on the PR diff)
```

A scan of a directory skips `node_modules` and build folders: `lib`, `dist` and `build` beside a `package.json` or a `src` folder, and folders like `out`, `.next` and `.vitepress`. In a git repository it also skips the files git ignores. The report names the folders with code that it skipped, in `--json` under `skipped`. To check such a folder, pass it: `pyreon check lib/`. Without paths the folder name does not matter: every changed file that git does not ignore is checked.

To check what a branch changed, pass the list from git without the deleted files, which `--diff-filter=d` leaves out. `--relative` makes it work in a subfolder of the repository too:

```bash
pyreon check $(git diff --name-only --diff-filter=d --relative main)
```

Example output:

```
pyreon check · 3 files · git-changed files

  ✗ signal-write-as-call · `count(value)` does NOT write the signal — `signal()` is the read-only
     callable surface and ignores its arguments. Use `count.set(value)` to assign or
     `count.update((prev) => …)` to derive from the previous value. Pyreon's runtime warns about
     this pattern in dev, but the warning fires AFTER the silent no-op.
     ↳ src/Counter.tsx:4:2
     fix: count.set(5) (auto-fixable: run with --fix)

  ✗ for-missing-by · <For each={...}> requires a `by` prop: it keys the rows, and a <For> without
     one throws when it mounts.
     ↳ src/Counter.tsx:5:9
     fix: <For each={items()} by={(item) => item.id}>

✗ 2 findings in 1 file · 1 auto-fixable with --fix · 3 files checked · 41 ms
```

A file that does not parse is a `syntax-error` finding (the parser's first error and its position) and fails the run: the detectors parse with an error-recovering parser and would otherwise find nothing in it and pass it. `--fix` leaves such a file untouched.

Each finding follows the shared terminal theme: symbol and code, the message, `↳ file:line:col` (a clickable link in terminals that support OSC 8), then `fix:`. An empty run prints `ℹ No changed .ts/.tsx files to check · …` rather than a success mark, and Ctrl-C ends the run with `! interrupted` and exit code 130.

**How it differs from the neighbours:** `pyreon doctor` is the whole-project health audit (all gates + a 0-100 score, slower); `pyreon lint` runs the `@pyreon/lint` **rule set** (a different engine). `pyreon check` is the fast, file-scoped **compiler-detector** pass — the quickest way to answer "did I introduce a Pyreon anti-pattern in this file / my diff?" `--fix` applies `migratePyreonCode` + `migrateReactCode` (only the mechanically-safe fixes; anything else stays reported so it still gates). It changes a `signal`, a `<For>` or a `VNodeChild` only when the file imports it from a `@pyreon/*` package. Where the file does not say that, for example for a `<For>` out of `./ui`, the finding stays and the code too.

**In an app on a compat layer** (`pyreon({ compat: 'react' })` in the Vite config) React is what the code is written in. `pyreon check` and the `react-patterns` gate of `pyreon doctor` say nothing about it there, and `--fix` leaves it as it is. They still check a file that begins with `/** @jsxImportSource @pyreon/core */`, because it is [written for Pyreon](/docs/native-compat). A package without a Vite config, or one whose config computes the option, goes by the `jsxImportSource` of its `tsconfig.json`, and without one by the compat package in its `package.json`. What `pyreon check` and the `pyreon-patterns` gate say about Pyreon's own way follows the layer too: destructured props and an early return are right where the body runs again (everywhere except Solid, and not in a component that [`nativeCompat()`](/docs/native-compat) gets), and a `<For>` or a `useQuery` counts only when the file imports it from a `@pyreon/*` package. Since 0.64, a Vue `setup()` that returns a render function runs once too, and neither of them reports destructured props or an early return in it. The `lint` gate has [its own list](/docs/lint#projects-on-a-compat-layer).

## `pyreon add`

Install one or more `@pyreon/*` packages **and print exactly how to wire each one in** — the root provider to add plus a usage snippet, tailored per package.

```bash
pyreon add query              # installs @pyreon/query (bare name → @pyreon/query)
pyreon add query toast i18n   # several at once
pyreon add query@0.60.0       # a version of your choice
pyreon add @pyreon/form --dry-run   # show the plan + recipe without installing
pyreon add query --json       # machine-readable plan
```

It installs **the version your other `@pyreon/*` packages are on**, not the newest one. They are released together and need each other in exactly one version: with a newer package beside them npm stops with `ERESOLVE`, and Bun installs the two versions side by side. The version comes from the installed `@pyreon/*` packages that the `package.json` of your app names, `@pyreon/core` first, or else from another installed one. Before the first install, while there is no lockfile, it comes from the range in `package.json`. The output says which one it took. A project without a `@pyreon/*` package gets the newest.

Bun writes that exact version into `package.json`, and `bun update` then leaves this package behind the others: raise them with `pyreon upgrade --write` ([below](#pyreon-upgrade)).

When a `@pyreon/*` range in `package.json` does not include the installed version, a package is not installed although there is a lockfile, or the lockfile has another version than `node_modules` (after a `git pull`), `pyreon add` stops and names the step to run first. A version you write yourself (`query@0.60.0`) is not stopped.

It takes **the package manager** from the nearest folder that names one: `packageManager` in `package.json`, or else the lockfile beside it (`bun.lock` → bun, `pnpm-lock.yaml` → pnpm, `yarn.lock` → yarn, else npm). So you don't have to remember which `add` command this project uses. Then it prints the setup:

```
  @pyreon/query — TanStack Query adapter …
  1. Add the provider near your app root:
      import { defineQueryClient, QueryClient, QueryClientProvider } from '@pyreon/query'
      // one client for the app; request-scoped on the server
      export const getQueryClient = defineQueryClient(() => new QueryClient())
      <QueryClientProvider client={getQueryClient()}> <App /> </QueryClientProvider>
  2. Use it:
      const todos = useQuery(() => ({ queryKey: ['todos', id()], queryFn: fetchTodos }))
  Docs: https://pyreon.dev/docs/query
```

Curated recipes exist for the flagship packages (query, toast, i18n, permissions, form, store, router, head) plus the three dev-tool packages that have a command, not a root provider, to reach for (loom, atlas, config — `usage` is the command you run, not JSX to wrap); any other `@pyreon/*` package still installs, with a generic docs pointer. The recipes live in the CLI itself (hand-authored + verified against each package's real API) rather than being generated from manifests — published packages don't ship their manifests, and reaching across packages for them would bloat the CLI's install.

## `pyreon new`

Scaffold a new Pyreon project — a single front door alongside the rest of the `pyreon` commands, instead of a separately-remembered `npm create @pyreon/zero`.

```bash
pyreon new my-app              # web / full-stack app (delegates to @pyreon/create-zero)
pyreon new my-app --native     # multiplatform (SwiftUI + Compose) via @pyreon/create-multiplatform
pyreon new my-app --template blog   # any other flag passes straight through
pyreon new my-app --dry-run    # print the npx command without running it
```

It's a thin, dependency-free delegator: it `npx`-runs the appropriate `create-*` scaffolder (which owns the interactive prompts and templates), pinned to `@latest` so a new project always starts on the freshest templates regardless of how old your globally-installed `@pyreon/cli` is. Your project name and any extra flags pass through untouched.

## `pyreon mcp`

Launch the Pyreon **MCP server** — the [Model Context Protocol](https://modelcontextprotocol.io) server (`@pyreon/mcp`) that serves Pyreon's API reference, pattern catalog, `validate`, `diagnose`, and changelog to AI coding assistants. A single front door alongside the other `pyreon` commands, instead of a separately-remembered package invocation.

```bash
pyreon mcp                 # launch the stdio MCP server (blocks; the client talks over stdin/stdout)
pyreon mcp --dry-run       # print the npx command without launching
pyreon mcp <args>          # any extra flags pass straight through to the server
```

It's a thin, dependency-free delegator: it `npx`-runs `@pyreon/mcp`. Unlike `pyreon new`, it is deliberately **not** pinned to `@latest` — `npx @pyreon/mcp` prefers the **project-local** `@pyreon/mcp` when it's installed, so the served API reference matches *your* installed Pyreon version, and only fetches it on demand when the project doesn't have it. It inherits stdio, so the AI client that spawned `pyreon mcp` communicates with the server directly.

Point your assistant's MCP config at `pyreon mcp` (e.g. as the `command`) to get Pyreon-aware `validate` / `get_api` / `get_pattern` / `diagnose` tools.

## `pyreon atlas`

```bash
pyreon atlas init .              # detect this workspace's packages and write pyreon.config.ts
pyreon atlas scan .              # derive + verify the component catalog (exits non-zero on failing scenarios)
pyreon atlas dev .               # serve the Atlas workbench for this project
pyreon atlas verify <Component>  # re-check ONE component; reports WHICH check failed
pyreon atlas check <Component> '{"state":"primary"}'  # validate a proposed usage against the derived contract
pyreon atlas verify-browser .    # browser-half verification: reactive coverage + visual snapshots
pyreon atlas build .             # compile the workbench into a static, deployable site
pyreon atlas --dry-run <args>    # print the npx command without launching
```

The [Atlas component workbench](/docs/atlas) from the CLI front door. A thin, dependency-free delegator to `@pyreon/atlas` — every arg after `atlas` passes straight through, so `pyreon atlas --help` prints Atlas's own (much larger) flag reference for every subcommand. Like `pyreon mcp` it is deliberately **not** pinned to `@latest`: the project-local `@pyreon/atlas` wins when installed, so the derived catalog matches *your* installed Pyreon version.

## `pyreon loom`

```bash
pyreon loom scan .                # analyze the dependency fabric; red exit on error-severity findings
pyreon loom scan . --strict       # also exit non-zero on warnings
pyreon loom scan . --json         # the full report as JSON on stdout (valid to redirect to a file)
pyreon loom dev .                 # serve the observatory UI (graph / matrix / cycles / impact / manifests)
pyreon loom build .               # prerender the observatory to a standalone static site
pyreon loom --dry-run <args>      # print the npx command without launching
```

The [Loom dependency observatory](/docs/loom) from the CLI front door. A thin, dependency-free delegator to `@pyreon/loom` — every arg after `loom` passes straight through. `scan` needs no extra dependencies; `dev`/`build` need `vite` + `@pyreon/vite-plugin` (and `build` additionally `@pyreon/zero`) as optional peers. Not pinned to `@latest` — the project-local `@pyreon/loom` wins when installed.

## `pyreon lathe`

```bash
pyreon lathe generate ./openapi.yaml    # read a spec, write the @pyreon/http + @pyreon/query client
pyreon lathe check ./openapi.yaml       # regenerate in memory; fail (exit 1) if the committed output is stale
pyreon lathe pull <url>                 # fetch a remote spec to the configured input path
pyreon lathe generate --target multiplatform   # also emit + verify native (Swift/Kotlin) modules
pyreon lathe --dry-run <args>           # print the npx command without launching
```

The [Lathe spec-to-client generator](/docs/lathe) from the CLI front door. A thin, dependency-free delegator to `@pyreon/lathe` — every arg after `lathe` passes straight through. Deliberately **not** pinned to `@latest` (same reasoning as `pyreon mcp`/`pyreon atlas`/`pyreon loom`): the generator that runs is the one pinned alongside the app it generates for, so a newer generator never silently emits against an older runtime.

## `pyreon plain`

A **readiness report** for [Plain Mode](/docs/plain-mode) — Pyreon's compile-time dialect that lets reactive code read as plain JavaScript (`let count = state(0)` instead of `const count = signal(0)`). Dry-run (the default) is per-file: does it already compile clean under plain, convert fully, convert partially with every declined shape named, or have nothing to convert? `--write` applies the classic → plain codemod in place. Test and spec files are skipped unless `--include-tests` is passed (test runners often run without the `pyreon()` plugin, where plain code cannot compile).

```bash
pyreon plain                     # scan the whole tree under cwd (a readiness question is project-level)
pyreon plain src/                # scope to a directory
pyreon plain src/Counter.tsx     # scope to one file
pyreon plain --json              # machine-readable report
pyreon plain --write             # apply the codemod to every fully-convertible binding
```

Example output:

```text
  Plain Mode readiness

  src/Counter.tsx ✓ converts fully (2 bindings)
  src/Editor.tsx ◐ partial (1 convert, 1 declined)
      12:9 [deep-mutation-on-shallow] .push on a state.raw()/non-literal binding needs a manual rewrite

  2 file(s) scanned · 1 already plain · 2 convertible · 0 declined · 0 nothing to convert

  Declined shapes (build-next histogram):
    deep-mutation-on-shallow  1

  Run `pyreon plain --write` to apply.
```

Conversion is per-**binding**: a `let`/`const` converts only when **every** reference to it has a plain form (calls, `.set`, a simple `.update`, `.peek` → `untrack`); anything else stays byte-untouched with a named reason, and an object/array-literal signal becomes `state.raw(...)` rather than changing semantics. With no path arguments it scans the whole project (unlike `pyreon check`, whose no-arg default is git-changed files — a readiness report is a project-wide question, not a per-diff one). It skips the same folders as [`pyreon check`](#pyreon-check) and names the ones with code, in `--json` under `skipped`. The **declined-shape histogram** at the bottom tells you which rewrite is worth building next if a lot of your codebase declines for the same reason.

| Flag | Effect |
| --- | --- |
| `--write` | Apply the codemod to every fully-convertible binding, in place. |
| `--json` | Machine-readable report (`files`, `summary`, `declinedHistogram`, `skipped`). |
| `--include-tests` | Also scan test and spec files (skipped by default). |

## `pyreon doctor`

### How it works

The orchestrator selects a gate set, runs every gate concurrently via `Promise.all`, and hands the results to the aggregator. The gates are fully independent — no shared state, no file-write contention (only `--fix` writes, and the writing gates target disjoint file patterns) — so running them in parallel cuts the fast set from ~5s sequential to ~1-2s wall-clock.

Each gate emits **findings** in a unified shape: a `category` (`correctness` / `performance` / `architecture` / `testing` / `documentation` / `best-practices`), a `severity` (`error` / `warning` / `info`), a stable `<gate>/<rule>` code, a human message, an optional source location, and an optional fix hint. The aggregator sorts findings (errors first, then by category, then by code), tallies totals, and computes the score.

:::note{title="Gate isolation"}
A gate that throws is caught and recorded as a single `<gate>/gate-failed` **error** finding rather than rejecting the whole run. You always get a complete report — a broken gate surfaces as one finding instead of swallowing the other fourteen.
:::

### Explain one error message

`pyreon doctor diagnose` prints the cause, the fix and an example for an error message, from the same catalog as the MCP `diagnose` tool. It checks nothing in the project.

```bash
pyreon doctor diagnose "props.when is not a function"
my-app 2>&1 | pyreon doctor diagnose
pyreon doctor diagnose --json "props.when is not a function"
```

Without a message it reads standard input, so you can pipe a log in; it answers with the first entry of the catalog that matches. It reads the first 1000 characters of each line, so an error text further along in a longer line is missed. Colours and other terminal control characters are dropped. The exit code is 0 when the cause is known and 1 when it is not. `--json` prints `{ "found": true, "cause", "fix" }`, with `fixCode` and `related` where the entry has them, or `{ "found": false, "hint" }`.

### Scan scope — workspace roots

The file-scanning gates (`react-patterns`, `pyreon-patterns`, `lint`, `audit-tests`) resolve their scan scope from the workspace's **own configuration** — the root `package.json` `workspaces` globs or `pnpm-workspace.yaml` — discovered by walking up from the cwd. Multi-root layouts (`apps/* + packages/* + modules/*`) are fully covered, and results are identical from any directory in the repo; a repo with no workspaces is treated as a single package. Per package, `src/**` is scanned when present, always minus tests / fixtures / `.d.ts` (detector fixtures deliberately contain anti-patterns — scoring them would produce a false grade).

The report header shows what was scanned (`Scope: 4 package root(s) from workspaces (…)` plus per-gate file counts), and a gate that matches **no** files is skipped with a warning instead of reading as a clean pass — its category is "not measured" and never contributes a free 100. If nothing at all was measured, the score renders as `—` and `--ci` exits non-zero. Escape hatches: `--roots <glob,...>` overrides discovery for non-standard layouts, and `pyreon.doctor.excludeRoots` globs in the root package.json exclude demo/docs workspaces from grading.

### Gates

There are **15 gates** total: 13 fast (run by default) and 2 slow (opt in with `--full`).

| Gate | Speed | Category | What it checks |
| --- | --- | --- | --- |
| `react-patterns` | fast | `correctness` | "Coming from React" mistakes — `useState`, `useEffect`, `className`, `htmlFor`, `onChange` on inputs, `.value` writes, React-package imports. `*-compat` packages are excluded (exposing `useState`/`className` is their literal purpose), and so is an app on a compat layer, except its files [written for Pyreon](/docs/native-compat). |
| `pyreon-patterns` | fast | `correctness` | "Using Pyreon wrong" mistakes — `<For>` missing `by`, destructured props, signal-write-as-call, and more (the `[detector: …]` anti-pattern codes). Codes a `@pyreon/lint` rule fully owns (`process-dev-gate`, `raw-add-event-listener`, `query-options-as-function`) are **deferred to the `lint` gate** so they aren't double-reported at the wrong severity. |
| `lint` | fast | by rule | Every configured `@pyreon/lint` rule across first-party source (reads your `.pyreonlintrc.json`). Each finding's category is derived from the rule — `performance` rules land in `performance`, `architecture`/`ssr`/`ssg`/`router`/`styling`/`accessibility` in `architecture`, the rest in `correctness`. Opt-in best-practice rules (`meta.optIn`) route to the advisory `best-practices` bucket. |
| `distribution` | fast | `architecture` | Published-package hygiene — every `@pyreon/*` package declares `sideEffects`, and its `files` array does NOT exclude `!lib/**/*.map` (source maps must ship so framework stack traces are readable). Includes a live `npm pack --dry-run` probe of `@pyreon/reactivity` confirming `.map` files land in the tarball. |
| `doc-claims` | fast | `documentation` | Hand-quoted numeric claims in docs match the source of truth — hook-export count, doc-page count, lint-rule count, lint-category count, detector-code count. Catches the drift where one claim site is bumped and the others aren't. Also rejects a package-runner command that names one of our bins without its `@pyreon/` scope (the unscoped form runs whatever npm package has that name; write `npx @pyreon/lathe`, not the bare bin; the same goes for `npm create @pyreon/zero`) in docs pages, READMEs, the examples' Markdown, the site's JSON and the string, template and JSX text of published source (CLI output, diagnostic fixes, generated files; parsed with the TypeScript compiler, so comments and regex literals never count); a file whose commands only ever run in a project that installs the package is listed with its reason in `RUNNER_COMMAND_ALLOWANCES`. |
| `islands-audit` | fast | `architecture` | Cross-file island detectors (same scanner as the MCP `audit_islands` tool): `duplicate-name`, `never-with-registry-entry`, `registry-mismatch`, `nested-island`, `dead-island`. |
| `ssg-audit` | fast | `architecture` | SSG / ISR convention checker — `_404.tsx` placement (`404-outside-layout-dir`), dynamic routes missing `getStaticPaths` (warn — legit under `mode: 'ssr'`/`'isr'`), non-literal `revalidate` exports. |
| `content-audit` | fast | `architecture` | `@pyreon/zero-content` content — `missing-frontmatter-title`, `broken-internal-link`, `orphaned-md-file`. Validated per-config so two apps that both mount `/docs` don't cross-contaminate. |
| `native-audit` | fast | `architecture` | Multiplatform (PMTC) build hazards in `.tsx` files importing `@pyreon/primitives` — `web-only-package-import` (a package that can't render on native) and `native-unsupported-decl` (a top-level `class`, or an `enum` PMTC cannot lower: mixed string / number members, a computed initializer, `declare enum`; string and literal numeric enums lower). Both warnings — they don't break the web build. The audit lives in the optional peer `@pyreon/native-compiler` (`@pyreon/native-compiler/audit`) and is loaded lazily: skips with an install hint when it is absent, and skips when no `@pyreon/primitives` importer is found. |
| `audit-tests` | fast | `testing` | The mock-vnode anti-pattern — tests that build `{ type, props, children }` literals (or a `vnode()` helper) instead of going through real `h()`. Classifies each file HIGH / MEDIUM / LOW. |
| `check-dedup` | fast | `architecture` | Duplicate `@pyreon/*` versions in the lockfile (`bun.lock` / `package-lock.json` / `pnpm-lock.yaml`). Multiple module instances of one Pyreon package break framework contracts; this catches it statically before the runtime sentinel throws. |
| `dependency-fabric` | fast | `architecture` | The workspace's dependency fabric, from `@pyreon/loom` — phantom deps, version drift, runtime cycles, prod-imports-of-dev-deps, peer mismatches. Runs the project's **own** installed loom (resolved through your `node_modules`, never fetched) and **skips** when it isn't installed, so doctor never installs anything mid-audit. Loom's severities are carried through unchanged — `unused-dep` stays `info` because it is lexical evidence, not proof. A finding a `loom.ignore` entry suppressed (with its recorded reason) is left out of the score and shown as a count on the `Suppressed` line. The scan uses `--no-write`: auditing your repo must not leave a `loom-report.json` in it. |
| `audit-leak-classes` | fast | `best-practices` (advisory) | The memory-leak class heuristics (Class A / C / D / I). **Advisory** — false-positive-prone, so findings are VISIBLE but excluded from the grade and from `--ci`. |
| `audit-types` | slow | `architecture` | Typed-but-unimplemented public fields — interface fields with zero non-type references in their owning package (the `mode: "ssg"` typed-but-never-read bug class). Requires `--full`. |
| `bundle-budgets` | slow | `performance` | Each published package's gzipped main-entry size against its locked budget (`over-budget`), packages missing a budget entry (`missing-budget`), and packages the bundler couldn't measure (`bundle-failed`). Requires `--full`. |

When a gate is excluded (slow gates without `--full`, or `--skip`/`--only` filtering), it appears in the report's **skipped footer** with the reason — `enable with --full` for slow gates, `skipped` for user-filtered ones. Some gates self-skip when their target surface is absent: `native-audit` (`@pyreon/native-compiler` not installed, or no `@pyreon/primitives` importer), `audit-types` (no `scripts/audit-types.ts`, i.e. outside the Pyreon monorepo).

### The score

The score is a simple **mean of the included category subscores**. A category with no contributing gate is excluded from the mean rather than counted as a misleading 100 — an unmeasured category shouldn't pull the average up.

Per-finding penalty by severity:

| Severity | Penalty |
| --- | --- |
| `error` | 10 points |
| `warning` | 3 points |
| `info` | 1 point |

Each category subscore is `100 - clamp(sum of penalties, 0, 100)`, so 10 errors saturate a category to 0, 33 warnings cost 99 points, and so on. The mental math is predictable by design: **fix one error, gain 10 points** (capped at 100).

The `best-practices` category is **advisory** — it is scored and displayed (so opt-in best-practice findings stay visible), but it is NEVER folded into the overall mean or grade, and its errors never fail `--ci`. Opinionated rules shouldn't tank an objective health score.

Letter grades:

| Grade | Score |
| --- | --- |
| A | 90-100 |
| B | 80-89 |
| C | 70-79 |
| D | 60-69 |
| F | below 60 |

### Flags

| Flag | Effect |
| --- | --- |
| `--full` | Include the slow gates (`audit-types`, `bundle-budgets`). |
| `--fix` | Auto-fix what's fixable — `lint` rules with auto-fixers + `react-patterns` migrations. Writes to disk; applied fixes surface as `info` findings, residual issues stay as warnings/errors. |
| `--only <gates>` | Run ONLY the listed comma-separated gates. Takes precedence over `--full` and the default set. |
| `--skip <gates>` | Exclude the listed comma-separated gates (applied after `--only`). |
| `--format <text\|json\|gha>` | Output format (default: `text`). |
| `--json` | Shortcut for `--format json` — emits the full `DoctorReport`. |
| `--gha` | Shortcut for `--format gha` — GitHub Actions annotation lines. |
| `--ci` | Exit non-zero on **error** findings only (advisory `best-practices` errors excluded; warnings/info never fail). |
| `--audit-min-risk <high\|medium\|low>` | Minimum risk floor for the `audit-tests` gate (default: `medium`). |
| `--roots <globs>` | Comma-separated globs (relative to cwd) that replace workspace-root discovery for the file-scanning gates. |
| `--help`, `-h` | Print usage. |
| `--version`, `-v` | Print the CLI version. |

Valid gate names for `--only` / `--skip`: `react-patterns`, `pyreon-patterns`, `lint`, `distribution`, `doc-claims`, `islands-audit`, `dependency-fabric`, `ssg-audit`, `content-audit`, `native-audit`, `audit-tests`, `check-dedup`, `audit-leak-classes`, `audit-types`, `bundle-budgets`. An unknown gate name is rejected with an error listing the valid set.

```bash
pyreon doctor                                  # 13 fast gates + score
pyreon doctor --full                           # add audit-types + bundle-budgets (15 gates)
pyreon doctor --only lint,react-patterns       # run a focused subset
pyreon doctor --skip doc-claims                # everything except doc-claims
pyreon doctor --only audit-types --full        # one slow gate in isolation
pyreon doctor --fix                            # auto-fix lint + react-patterns
pyreon doctor --ci                             # CI gate — exit non-zero on errors
pyreon doctor --json                           # full report for AI agents / dashboards
pyreon doctor --gha                            # GitHub Actions inline annotations
pyreon doctor --audit-min-risk high            # only HIGH-risk test-env findings
```

:::warning{title="Plain doctor always exits 0"}
Without `--ci`, `pyreon doctor` is **informational** — it prints the report and always exits 0, so it never breaks an interactive run or a `&&` chain. Use `--ci` to gate a build: it exits non-zero **only** on non-advisory error findings. Warnings and info never fail CI, and advisory `best-practices` errors are excluded (opinionated rules don't break builds).
:::

### Output formats

#### Text (default)

The human-readable renderer (`--format=text`, the default) prints, in order:

1. **Banner** — `pyreon doctor · project health audit`, `Score: N/100   Grade: X`, the scan scope and the per-gate scan counts.
2. **Per-category bars** — a 12-cell bar per category, colored by grade, the score right-aligned, then an `E`/`W`/`i` breakdown (`1E 2W 3i`) or `clean`. The advisory `best-practices` row is labeled `advisory — excluded from grade and --ci` so it's never mistaken for a grade-affecting bucket. A category with no contributing gate shows `skipped`.
3. **Top findings** — up to 10 findings, each as `<glyph> <gate>/<rule> · <message>` (`✗` error, `!` warning, `ℹ` info), then `↳ path:line:col` (and `↳` for each related location), then `fix:` when the gate knows the change. Lines wrap at 100 columns; paths are never truncated. A `…and N more` line points to `--json` for the full list.
4. **Footer** — skipped gates with reasons, then the verdict: total counts, gates run, elapsed.

The look is the shared Pyreon CLI theme from `@pyreon/ansi`, the same one `pyreon-lint` and the `zero build` summary use: truecolor when the terminal advertises it (`COLORTERM=truecolor`), 16 colours otherwise, plain when `NO_COLOR` is set, `TERM=dumb`, or output is piped (`FORCE_COLOR=1` opts back in, `FORCE_COLOR=3` forces truecolor). Light terminals get their own palette via `COLORFGBG` or `PYREON_CLI_THEME=light`; symbols fall back to ASCII (`v x ! i ->`) when the locale is not UTF-8. File paths are OSC 8 hyperlinks in terminals that support them (iTerm2, WezTerm, kitty, VS Code).

#### JSON (`--json` / `--format json`)

Emits the full `DoctorReport` as pretty-printed JSON — the stable shape consumed by AI agents, CI dashboards, and third-party tooling.

```bash
pyreon doctor --json
```

```json
{
  "score": 92,
  "grade": "A",
  "categories": [
    { "category": "correctness", "score": 87, "errors": 1, "warnings": 1, "infos": 0, "grade": "B", "included": true },
    { "category": "performance", "score": 100, "errors": 0, "warnings": 0, "infos": 0, "grade": "A", "included": false },
    { "category": "architecture", "score": 100, "errors": 0, "warnings": 0, "infos": 0, "grade": "A", "included": true },
    { "category": "testing", "score": 100, "errors": 0, "warnings": 0, "infos": 0, "grade": "A", "included": true },
    { "category": "documentation", "score": 100, "errors": 0, "warnings": 0, "infos": 0, "grade": "A", "included": true },
    { "category": "best-practices", "score": 100, "errors": 0, "warnings": 0, "infos": 0, "grade": "A", "included": false }
  ],
  "gates": [
    {
      "gate": "react-patterns",
      "category": "correctness",
      "findings": [
        {
          "category": "correctness",
          "severity": "error",
          "code": "react-patterns/no-usestate",
          "gate": "react-patterns",
          "message": "useState imported from React. Use signal() from @pyreon/reactivity.",
          "location": { "path": "/abs/src/App.tsx", "relPath": "src/App.tsx", "line": 1, "column": 9 },
          "fix": "import { signal } from \"@pyreon/reactivity\"",
          "fixable": false
        }
      ],
      "meta": { "scanned": 42, "elapsedMs": 31 }
    }
  ],
  "findings": [ "…flat list, ordered errors → warnings → info" ],
  "totals": { "errors": 1, "warnings": 1, "infos": 0 },
  "elapsedMs": 1402,
  "timestamp": "2026-06-24T10:00:00.000Z"
}
```

Top-level keys: `score`, `grade`, `categories` (always 6 entries, `included` flags coverage), `gates` (every gate that ran or was skipped, with `meta`), `findings` (the flat sorted list), `totals`, `elapsedMs` (wall-clock), and `timestamp` (ISO, for diffing runs).

:::tip{title="Diffing scores over time"}
The `timestamp` + `score` fields make it easy to track health across commits — write `pyreon doctor --json` to an artifact in CI and compare the score between the base branch and the PR.
:::

#### GitHub Actions (`--gha` / `--format gha`)

Emits one `::error` / `::warning` / `::notice` workflow-command line per finding, which GitHub renders as **inline annotations** in the PR's "Files changed" tab. Doctor `error` → GHA `error`, `warning` → `warning`, `info` → `notice`. A summary `::notice::` header carries the score + totals.

```bash
pyreon doctor --gha
```

```text
::notice::pyreon doctor score: 92/100 (A) — 1 errors, 1 warnings, 0 info
::error title=react-patterns%2Fno-usestate,file=src%2FApp.tsx,line=1,col=9::useState imported from React. Use signal() from @pyreon/reactivity. — import { signal } from "@pyreon/reactivity"
::warning title=react-patterns%2FclassName,file=src%2FApp.tsx,line=3,col=18::className → class (HTML standard attribute).
```

Property values (`file=`, `title=`) are URL-encoded so commas and colons in paths don't truncate the annotation.

### CI usage

The canonical CI shape is `pyreon doctor --ci` (exit non-zero on errors) combined with `--gha` for inline PR annotations:

```yaml
# .github/workflows/health.yml
name: Health
on: [pull_request]
jobs:
  doctor:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: oven-sh/setup-bun@v2
      - run: bun install
      # Inline annotations on the PR (always exits 0 in this mode unless --ci added)
      - run: bunx @pyreon/cli doctor --gha
      # The actual gate — fails the job on any error finding
      - run: bunx @pyreon/cli doctor --ci
```

`--ci` and `--gha`/`--json` are independent: `--ci` controls the **exit code**, the format flags control the **output**. To both annotate and gate in one run, combine them — `pyreon doctor --gha --ci` prints GHA annotations and exits non-zero on errors.

For a focused gate in CI (e.g. only the islands audit on a PR that touched island code):

```bash
pyreon doctor --only islands-audit --ci
```

:::tip{title="Slow gates in CI"}
`--full` adds `audit-types` and `bundle-budgets`, which are the slowest gates (~15-30s for bundle-budgets across 50+ packages). Run them on a schedule or on `main` pushes rather than on every PR, and keep the fast set on the PR path.
:::

### Selecting gates

```bash
pyreon doctor --only islands-audit                         # one gate
pyreon doctor --only audit-tests --audit-min-risk high     # filtered test-env audit
pyreon doctor --only ssg-audit --json                      # SSG audit, machine-readable
pyreon doctor --only native-audit                          # multiplatform PMTC hazards
pyreon doctor --only islands-audit,ssg-audit               # several gates
```

An unknown argument is a usage error (exit 1): an ignored selector would silently widen the run to every gate. The single-purpose flags `--audit-tests`, `--check-islands`, `--check-ssg`, `--check-content` and `--check-native` were removed in 0.54; use `--only <gate>`.

### Gate deep-dives

A few gates are worth understanding in detail.

#### `islands-audit`

The same scanner as the MCP `audit_islands` tool. It flags:

- **`duplicate-name`** (error) — two `island()` calls with the same `name`; only the first hydrates, the rest silently fail.
- **`never-with-registry-entry`** (error) — a `hydrate: 'never'` island paired with a manual `hydrateIslands({ … })` registry entry (which pulls the component into the client bundle, defeating the zero-JS strategy).
- **`registry-mismatch`** (error) — a `hydrateIslands({ X })` entry where `X` has no matching `island()` declaration (typo / removed island).
- **`nested-island`** (error) — an `island()` whose loader-target file also contains an `island()` (the outer's hydration replaces the inner subtree before its loader runs).
- **`dead-island`** (warning) — an `island()` no other source imports (declared but never wired up — warning because it might be intentional mid-refactor).

#### `audit-tests`

Scans every `*.test.{ts,tsx}` for the mock-vnode anti-pattern — tests that hand-construct `{ type, props, children }` literals instead of going through real `h()` from `@pyreon/core`. Mock-only tests pass while the real rendering pipeline stays unexercised, which is exactly how a silent metadata-drop bug shipped once. Each file is classified HIGH / MEDIUM / LOW from the balance of mock-literal count, helper-definition count, helper-call count, and real-`h()`-call count. `--audit-min-risk` sets the floor (default `medium`, so LOW findings are hidden unless you pass `--audit-min-risk low`). Risk → severity: HIGH = error, MEDIUM = warning, LOW = info.

#### `check-dedup`

Parses `bun.lock`, `package-lock.json`, or `pnpm-lock.yaml` (whichever exists) and flags any `@pyreon/*` package resolving to more than one version. Two instances of the same Pyreon package break framework contracts — signal tracking, lifecycle hooks, context propagation — and the runtime singleton sentinel throws on first dual-load. This gate catches the installed-state mismatch statically, before deploy. The fix is to pin a single version and remove the conflicting transitive entries.

#### `audit-types`

A `--full` gate that walks every exported interface in the high-risk Pyreon packages (`zero`, `router`, `core`, `server`, `runtime-server`, `vite-plugin`) and counts non-type references. A public field with **zero** non-type references is the typed-but-unimplemented bug class — a config option that's documented and typed but the runtime never reads. It maps HIGH → error, MEDIUM → warning, LOW → info. Outside the Pyreon monorepo (no `scripts/audit-types.ts`) it skips gracefully.

## `pyreon context`

The `context` command scans your project's structure and writes a machine-readable summary to `.pyreon/context.json`, designed to be fed to AI coding assistants and consumed by `@pyreon/mcp`.

```bash
pyreon context                          # writes .pyreon/context.json
pyreon context --out path/to/ctx.json   # custom output path
```

The scan (delegated to `@pyreon/compiler`'s project scanner) detects:

- **Components** — your Pyreon components.
- **Routes** — file-system routes.
- **Islands** — `island()` declarations.

It writes the JSON, prints a summary, and **ensures `.pyreon/` is in your `.gitignore`** (the directory is a generated artifact, not source). On success:

```text
  ✓ Generated .pyreon/context.json (42 components, 7 routes, 3 islands)
```

The output JSON is stable and pipeable — drop it into an LLM prompt for project-aware assistance, or let `@pyreon/mcp` read it to answer questions about your codebase. Re-run it after structural changes (new routes, new islands) to refresh the snapshot.

## `pyreon info`

The `info` command reports your environment and every installed `@pyreon/*` package version — and flags **version skew** before it bites.

```bash
pyreon info          # environment + installed @pyreon versions + skew check
pyreon info --json   # machine-readable report
```

It prints the CLI version, runtime (node / bun / platform), the project name (and whether it's a `@pyreon/zero` app), and the `@pyreon/*` packages in `node_modules` with their versions. Pyreon ships its packages on **one synced version trajectory**, so a healthy project has them all on the same version:

```text
  ✓ All @pyreon packages on 0.60.0
```

When the installed set spans more than one version, `info` flags it — this is the condition that can trip the `registerSingleton` duplicate-instance guard (`[Pyreon] Duplicate @pyreon/X detected`) and split context/reactivity across instances at runtime:

```text
  ! Version skew — 2 versions installed:
      0.60.0: @pyreon/core, @pyreon/router
      0.59.1: @pyreon/query
```

`info` is **self-contained** — it reads only your `package.json` and `node_modules/@pyreon/*`, so it works in any project (or none) without requiring the framework packages to be installed.

## `pyreon upgrade`

The `upgrade` command is the **fix** for the skew `pyreon info` detects — it rewrites every `@pyreon/*` dependency range in `package.json` to a single version.

```bash
pyreon upgrade              # dry-run: print the alignment plan
pyreon upgrade --write      # apply (rewrite package.json), then install
pyreon upgrade --to {{@version}}  # target a specific version
pyreon upgrade --exact      # pin every one ({{@version}}, not ^{{@version}})
```

By default the target is the **highest** `@pyreon/*` version already present (aligning laggards up); pass `--to <version>` to choose. It is **dry-run by default** — it prints what would change and applies nothing until you pass `--write`:

```text
  pyreon upgrade → align 1 package(s) to 0.60.0

    @pyreon/core  ^0.59.1 → ^0.60.0
```

Each dependency keeps the form it has: `0.59.1` becomes `0.60.0`, `^0.59.1` becomes `^0.60.0`, and `~0.59.1` becomes `~0.60.0`. Any other range becomes `^0.60.0`. With `--exact` every one becomes `0.60.0`.

**In a workspace** the command works on one package: the versions in the `package.json` of the folder you run it in, and the code that belongs to it. Packages below that folder (a `package.json` with a name or dependencies) are left alone. The report names those that need a run of their own, with the command: `not raised` when their versions are below the target, `not read` when they use `@pyreon/*` without a version to start from (`notRaised` and `noVersion` in `--json`). When no `@pyreon/*` dependency of the folder has a version to start from, nothing is changed.

**In a workspace with a version catalog** run it in the root, once: it raises the catalog and migrates the code of every package in the same run. Since 0.62. In 0.61 the command raises nothing there and says what to do by hand.

```text
  packages: this run takes the 12 packages of the workspace that use @pyreon/* to 0.60.0. The codemods start from 0.59.1 in all of them.

  pyreon upgrade → align 2 package(s) to 0.60.0

    pnpm-workspace.yaml, catalog
      @pyreon/core    ^0.59.1 → ^0.60.0
      @pyreon/router  ^0.59.1 → ^0.60.0
```

- It reads the catalogs of Bun (`catalog` and `catalogs` in the root `package.json`, also under `workspaces`) and of pnpm (`catalog` and `catalogs` in `pnpm-workspace.yaml`). Of the named ones it raises those that a package uses.
- A package that has versions of its own is raised with the others. When packages come from different versions, the report says which version the codemods start from in each (`packages` in `--json`), and each entry of `changes` has the `file` it is in.
- In `pnpm-workspace.yaml` only the versions change; comments and quotes stay. It is read line by line, so a catalog written in another way (`catalog: { … }`, an anchor) ends the command with the line, before anything is changed.
- In the folder of one package whose versions are in the catalog, the command changes nothing and prints the one to run in the root.

A range is read as npm reads it: `^0.59` and `0.59.x` start at 0.59.0. For `latest` and `*` the installed version counts. Such a range stays in `package.json`, and the report names the packages your package manager has to update (`toUpdate` in `--json`). A dependency whose range names no version, such as a `file:` or a `catalog:` entry that no catalog has, is named under "not compared" (`notCompared`).

| Exit code | Meaning |
| --- | --- |
| 0 | Done. |
| 1 | Not finished: there was nothing to start from, a file could not be written, a codemod could not work here, the versions are in a catalog of the folder above, or packages below this folder still need a run (`notRaised`). |
| 2 | Done, and the codemods left places to you (`byHand`). When packages below still need a run, the code is 1, and the places are listed all the same. |

After `--write`, run `npm update`, or `bun install`, `pnpm install` or `yarn install`. With npm, `npm install` can stop with `ERESOLVE` here, because the packages in your lockfile still ask for each other in the old version. `npm update` also raises your other packages, within the ranges in your `package.json`.

`workspace:` / `link:` / `file:` / git specifiers and non-`@pyreon` dependencies are left untouched.

### Upgrade codemods

When an upgrade crosses a release with a breaking change that can be migrated mechanically, `pyreon upgrade` also runs that release's **codemod**. It picks every codemod introduced after your lowest declared `@pyreon/*` version and at or before the target, runs them oldest first, and lists the files each would change. Like the dependency rewrite, it is a dry run until you pass `--write`; `--json` reports them under `codemods`.

```text
  codemods for the breaking changes between 0.51.0 and 0.52.0:
    zero-remove-vite-option
      vite.config.ts
```

Codemods only make changes that keep behaviour the same, and a file keeps its line endings. The report has three more parts:

- **by hand** (`byHand` of each codemod in `--json`): the places a codemod leaves to you, with file, line and what to do. A file is listed here with the reason, and stays as it is, when it does not parse already (a merge conflict), or when the rewrite would delete a comment, would not parse, or would split an import below a line directive such as `@ts-expect-error`, or when the codemod fails on it. The other files are still migrated, and `pyreon upgrade` exits with code 2. Keep that list: once `--write` has raised the versions, the next `pyreon upgrade` does not run those codemods again. The list has what a codemod can see in one file, not every use of a changed name: run your type checker after the install, and read the [upgrade guide](/docs/upgrading-to-v1).
- **note** (`note` in `--json`): one sentence about the change as a whole, when a codemod changed or found something.
- **The codemods did not read …** (`skipped` in `--json`): code in build folders (`lib`, `dist` and `build` beside a `package.json` or a `src` folder, and folders like `.next` and `coverage`), and files that git tracks but ignores. If it is your own code, migrate it by hand. `node_modules`, symbolic links, and files that git ignores and does not track are skipped without being named.

```text
  by hand: the codemods leave this place to you:
    src/Email.tsx:12: write `name` after the `register()` spread of a `@pyreon/form` form (the form cannot be followed) (form-register-name-last)
```

When a codemod cannot do its work in the project, for example because the packages are not installed, or when a codemod that reads the types of the whole project fails, the whole upgrade stops: no file and no version is changed, the exit code is 1, and `--json` prints `{ "ok": false, "reason": "stopped", "message": "…" }`, with a `command` when there is one to run after the fix.

Codemods run only when `pyreon upgrade` raises the versions. When yours are at the target already, it says that no codemod ran and prints the command that helps (`note` and `command` in `--json`). If you raised the versions by hand first, see [The versions are raised already](/docs/upgrading-to-v1#the-versions-are-raised-already).

Current codemods:

| Id | Since | What it does |
| --- | --- | --- |
| `zero-remove-vite-option` | 0.52.0 | Removes the `vite` option from `zero({...})` in `vite.config.*`. `zero()` never read it; the old value is kept as a comment so you can move it into `defineConfig`. |
| `zero-placeholder-color` | 0.54.0 | Rewrites the image option `placeholder: 'dominant-color'` to `placeholder: 'color'`. The removed name was an alias, so behaviour is unchanged. |
| `runtime-dom-render-to-mount` | 0.54.0 | Switches the removed `render` (an alias of `mount`) to `mount` in imports from `@pyreon/runtime-dom`. |
| `url-state-debounce-ms` | 0.54.0 | Renames the removed `useUrlState` option `debounce` to `debounceMs` (same value). |
| `router-server-loader-functions` | 0.54.0 | Rewrites `router.preload(path, req)` to `preloadRoute(router, path, req)`, `router.preload(path, _, { skipLoaders: true })` to `router.preloadComponents(path)`, and `router.runServerLoaders(path, req)` to `runServerLoaders(router, path, req)`. |
| `router-tabs-function` | 0.54.0 | Wraps the `tabs` option of `createRouter` in `routerTabs(...)`. |
| `form-use-form-fields` | 0.55.0 | Rewrites the removed `useForm({ fields: [field(…)] })` shape to `useForm({ initialValues, validators })` when the field definitions are inline or declared in the same file. |
| `internal-exports-subpath` | 0.55.0 | Moves imports of the `_` internals and the compat plumbing that left the public entries to their new `./internal` and `@pyreon/core/compat` subpaths (same bindings). |
| `link-unify` | 0.60.0 | One `<Link>`: `RouterLink` becomes `Link`, zero's `<Link href>` becomes `<Link to>`, `prefetch="hover"` becomes `"intent"`, and the members of `useLink()` get their new names. `createLink`, `prefetchRoute`, `LinkRenderProps` and `<zero.Link href>` are listed by hand. |
| `zero-one-page-cache` | 0.60.0 | Moves `createISRHandler(createServer({ … }), options)` into `createServer({ …, config: { mode: 'isr', isr: options } })` when the entry spells both out, and renames `keepCacheFront(fn, server)` to `wrapServer(server, fn)`. Other uses are listed by hand. |
| `router-search` | 0.60.0 | The search of a route: `validateSearch` becomes `search` (`defineSearch(…)` in a table written by hand, the plain export in a route file), `useValidatedSearch` becomes `useSearch`, and `lazyValidateSearch` becomes `lazySearch`. |
| `url-state-own-router` | 0.60.0 | URL cells find the router themselves: removes `setUrlRouter(router)`, and turns `batchUrlUpdates(fn)` into `batch(fn)` of `@pyreon/reactivity`. |
| `zero-revalidate-handler` | 0.60.0 | Renames `vercelRevalidateHandler` to `revalidateHandler`, and its options type, in imports from `@pyreon/zero/server`. A note says what changed in its options. |
| `zero-switch-locale` | 0.60.0 | Renames `setLocale(locale, config)` imported from `@pyreon/zero` to `switchLocale(locale)` (the config is the one `zero({ i18n })` registered). `@pyreon/ambient`'s `setLocale` is left alone, and `const { setLocale } = zero` is listed by hand. |
| `zero-remove-i18n-routing` | 0.60.0 | Removes the `i18nRouting(...)` plugin call from `vite.config.*` and its import. It did nothing (deprecated); its options are kept in a comment so you can move them into `zero({ i18n })`. A use outside the plugins array is listed by hand. |
| `zero-security-defaults` | 0.60.0 | Removes `securityHeaders()` and `compressionMiddleware()` from the `middleware` list of `createServer`: Zero does both by default. Compression options move to `config.compression`. A list built elsewhere, `compose(...)`, route middleware and options it cannot place are listed by hand. |
| `form-register-name-last` | 0.60.0 | Moves a `name` written before a `register()` spread behind it (`<input {...form.register('email')} name="email" />`), because `register()` now returns a `name` of its own. A form it cannot follow in the file is listed by hand. |
| `async-one-component` | 0.60.0 | Gives the content of `<Async>` its data as an accessor (`rows.length` becomes `rows().length`), and rewrites `<QuerySuspense>` to `<Async>` and the `useSuspense…` hooks to `useQuery`, `useInfiniteQuery` and `useQueries`. |
| `validation-field-issue-names` | 0.60.0 | Renames the per-field error type `ValidationError` (from `@pyreon/validation` / `@pyreon/form`) to `FieldError`, and `ValidationIssue` / `SchemaIssue` (validation, store, meta) to `FieldIssue`, with every reference that resolves to the import (namespace members, import types and `{@link}` included). A name the module re-exports keeps its public name (`FieldError as ValidationError`) and is listed by hand. `@pyreon/validate`'s `ValidationError` class is left alone. |
| `form-field-error-writes` | 0.60.0 | Moves direct field-error writes to the form, now that `FieldState.error` is read-only: `form.fields.x.error.set(v)` → `form.setFieldError('x', v)`, and `@pyreon/upload`'s `bindFileField(u, form.fields.x)` → `bindFileField(u, form, 'x')`. A write through a variable holding the field is left for the type checker. |
| `ui-core-use-color-mode` | 0.60.0 | Rewrites the removed `useMode()` of `@pyreon/ui-core` and `@pyreon/meta` to `useColorMode()()` from `@pyreon/core` where it is directly in a component's body, its JSX or its `effect` and `onMount`. Every other use, and each `export *` of the two packages, is listed by hand. |
| `native-compiler-validators` | 0.60.0 | Moves imports of the Swift and Kotlin validators (`validateSwift…`, `validateKotlin…`, `is…Available`) from `@pyreon/native-compiler` to `@pyreon/native-compiler/validators` (same bindings). |
| `one-name-per-concept` | 0.60.0 | Gives options, results, functions, types, import paths and CSS variables the one name each concept has now (`isSubmitting` becomes `pending`, `timeout` becomes `timeoutMs`). It reads the project's types, so the same word of your own code or of another library stays. Run it before you install the new packages: it needs the types of the old ones. |
| `core-update-hooks` | 0.62.0 | Lists each use of `onUpdate` and `onErrorCaptured`, which left `@pyreon/core`, with what takes its place. It rewrites nothing. |
| `router-guard-order` | 0.62.0 | Changes nothing and lists places to read, because every navigation now runs the global guards before the `middleware` and `beforeEnter` of the routes: each global guard, each `beforeEnter` of a route above one with a `middleware`, each `beforeLeave` of a route with `children`, each `onBeforeRouteLeave`, a router whose options come from a package or a function, and a second `<RouterView>` in one component, which shows the same page as the first one. |
| `unistyle-css-names` | 0.63.0 | Gives the style keys for the sides of a border the CSS names: `borderWidthTop` becomes `borderTopWidth`, `borderRadiusTopLeft` becomes `borderTopLeftRadius`, `borderWidthX` becomes `borderXWidth`. It follows what `.theme()`, `.states()` and the other steps of a component get, also from functions, constants and other files. It lists what may be something else (a key in another object, a type, a place that reads the key), a style that has both names, and a side written before the whole, which wins now. |

For every breaking change on the way to 1.0, with the codemod that covers it or the step you take by hand, see [Upgrading to 1.0](/docs/upgrading-to-v1).

Every `@pyreon/zero` changeset that bumps a minor version states how to upgrade in an `Upgrade:` line: `none`, the codemod id, or the manual step. That line appears in the changelog. While Pyreon is `0.x`, a breaking change ships as a minor bump; for the rules from 1.0, see [Stability, Versioning & Direction](/docs/stability-and-direction).

## `pyreon lint`

`pyreon lint` is the unified front door to `@pyreon/lint` — it forwards **every** `pyreon-lint` flag verbatim.

```bash
pyreon lint                  # lint . with the recommended preset
pyreon lint src --fix        # auto-fix fixable findings
pyreon lint --preset strict  # any pyreon-lint flag works
pyreon lint --format json    # text (default) | json | compact
pyreon lint --watch          # re-lint on change
pyreon lint --lsp            # language-server mode (inlay hints + diagnostics)
```

`pyreon lint` and the standalone `pyreon-lint` binary share **one** implementation (the exported `runCli` entry), so the two can never drift. It exits non-zero when there are lint errors — drop it into CI exactly like `pyreon-lint`.

## Programmatic API

`@pyreon/cli` exports its core functions so you can run the doctor or generate context from your own scripts (CI runners, custom dashboards, editor extensions):

```ts
import { doctor, generateContext } from '@pyreon/cli'
import type {
  DoctorOptions,
  DoctorReport,
  GateName,
  ContextOptions,
  ProjectContext,
} from '@pyreon/cli'

// Run the doctor and inspect the report
const exitCode = await doctor({
  cwd: process.cwd(),
  fix: false,
  json: false,
  ci: true,
  full: false,
  only: ['lint', 'react-patterns'] as GateName[],
})
// In --ci mode, the returned number is the count of non-advisory error
// findings (the CLI exits 1 when it's > 0). Without --ci, it's the total
// finding count and the CLI exits 0.

// Generate the project context programmatically
const context: ProjectContext = await generateContext({
  cwd: process.cwd(),
  outPath: '.pyreon/context.json',
})
console.log(context.components.length, 'components')
```

`doctor(options)` returns a `Promise<number>` (the exit-code-shaped count described above) and prints the chosen format to stdout. `generateContext(options)` returns the scanned `ProjectContext` and writes it to disk.

## Reference

### Commands

| Command | Description |
| --- | --- |
| `pyreon check [paths] [--fix] [--json\|--gha]` | Fast, file-scoped Pyreon/React anti-pattern scan (compiler detectors) with inline fixes. No paths → git-changed files. Exits non-zero on findings. |
| `pyreon plain [paths] [--write] [--json] [--include-tests]` | Plain-Mode readiness report + classic→plain codemod. No paths → the whole tree under cwd. |
| `pyreon add <pkg...> [--dry-run] [--json]` | Install `@pyreon/*` packages in the version the project is on (PM auto-detected) and print a tailored setup recipe for each. |
| `pyreon new [name] [--native]` | Scaffold a new Pyreon project (delegates to `@pyreon/create-zero`, or `-multiplatform` with `--native`). |
| `pyreon mcp [args]` | Launch the Pyreon MCP server (delegates to `@pyreon/mcp`; prefers the project-local install). |
| `pyreon atlas [args]` | Component workbench (delegates to `@pyreon/atlas`: `init`/`scan`/`check`/`dev`/`verify`/`verify-browser`/`build`). |
| `pyreon loom [args]` | Dependency observatory (delegates to `@pyreon/loom`: `scan`/`dev`/`build`). |
| `pyreon lathe [args]` | Spec-to-client generator (delegates to `@pyreon/lathe`: `init`/`generate`/`check`/`diff`/`pull`). |
| `pyreon doctor [options]` | Project-wide health audit with a 0-100 score. Runs 13 fast gates by default; `--full` enables 2 slow gates. |
| `pyreon context [--out <path>]` | Generate `.pyreon/context.json` for AI tools. |
| `pyreon info [--json]` | Environment + installed `@pyreon/*` versions + version-skew check. |
| `pyreon upgrade [--to <v>] [--write] [--exact] [--json]` | Align every `@pyreon/*` dependency to one version. Dry-run by default. |
| `pyreon lint [paths] [--fix] [--watch] […]` | Run `@pyreon/lint` (forwards every `pyreon-lint` flag). |
| `pyreon --help` / `-h` | Show usage. |
| `pyreon --version` / `-v` | Show the CLI version. |

### `doctor` options

| Flag | Type | Default | Description |
| --- | --- | --- | --- |
| `--full` | boolean | off | Include slow gates (`audit-types`, `bundle-budgets`). |
| `--fix` | boolean | off | Auto-fix `lint` + `react-patterns` findings (writes to disk). |
| `--only <gates>` | comma list | — | Run ONLY these gates. |
| `--skip <gates>` | comma list | — | Skip these gates. |
| `--format <fmt>` | `text\|json\|gha` | `text` | Output format. |
| `--json` | boolean | off | Shortcut for `--format json`. |
| `--gha` | boolean | off | Shortcut for `--format gha`. |
| `--ci` | boolean | off | Exit non-zero on non-advisory error findings. |
| `--audit-min-risk <r>` | `high\|medium\|low` | `medium` | Minimum risk for the `audit-tests` gate. |
| `--roots <globs>` | comma list | workspace-discovered | Override scan-root discovery for the file-scanning gates (relative to cwd). |

### Gates at a glance

| Gate | Speed | Default category | Severity range |
| --- | --- | --- | --- |
| `react-patterns` | fast | `correctness` | error / warning / info |
| `pyreon-patterns` | fast | `correctness` | warning |
| `lint` | fast | per-rule | error / warning / info |
| `distribution` | fast | `architecture` | error |
| `doc-claims` | fast | `documentation` | error |
| `islands-audit` | fast | `architecture` | error / warning |
| `dependency-fabric` | fast | `architecture` | error / warning / info |
| `ssg-audit` | fast | `architecture` | error / warning |
| `content-audit` | fast | `architecture` | error / warning |
| `native-audit` | fast | `architecture` | warning |
| `audit-tests` | fast | `testing` | error / warning / info |
| `check-dedup` | fast | `architecture` | error |
| `audit-leak-classes` | fast | `best-practices` (advisory) | info |
| `audit-types` | slow (`--full`) | `architecture` | error / warning / info |
| `bundle-budgets` | slow (`--full`) | `performance` | error / warning |

### Score formula

| Concept | Value |
| --- | --- |
| Error penalty | 10 points |
| Warning penalty | 3 points |
| Info penalty | 1 point |
| Category subscore | `100 - clamp(sum of penalties, 0, 100)` |
| Overall score | mean of *included* category subscores |
| Advisory category | `best-practices` — scored + shown, excluded from grade & `--ci` |
| Grade A / B / C / D / F | 90+ / 80-89 / 70-79 / 60-69 / `<60` |

### Exports

| Export | Kind | Description |
| --- | --- | --- |
| `doctor(options)` | function | Run the health audit; returns the exit-code-shaped finding count. |
| `generateContext(options)` | function | Scan the project and write `.pyreon/context.json`. |
| `DoctorOptions` | type | Options for `doctor()`. |
| `DoctorReport` | type | The aggregated report shape (`--json` output). |
| `GateName` | type | Union of all 15 gate names. |
| `ContextOptions` | type | Options for `generateContext()`. |
| `ProjectContext` | type | The scanned project shape. |
