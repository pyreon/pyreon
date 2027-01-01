---
title: '@pyreon/lint'
description: Pyreon-specific linter — 146 rules across 26 categories for signals, JSX, lifecycle, SSR, performance, architecture, routing, SSG, opt-in best practices (frontend a11y/CLS, query/rx/form/i18n/router/storage library usage), and a readable style preset. CLI, programmatic API, watch mode, AST cache, and an LSP server.
---

`@pyreon/lint` is a framework-specific linter that catches Pyreon anti-patterns at the AST level — bare signal reads in JSX, props destructuring that breaks reactivity, browser globals in SSR code, bundler-coupled dev gates, and dozens more. It is powered by [`oxc-parser`](https://oxc.rs) for fast ESTree/TS-ESTree parsing, ships a CLI (`pyreon-lint`), a programmatic API (`lint` / `lintFile`), watch mode, an AST cache, and an LSP server for editor integration.

<PackageBadge name="@pyreon/lint" href="/docs/lint" />

It is **complementary to `oxlint`/`eslint`**, not a replacement: those catch general JS/TS issues; `@pyreon/lint` catches mistakes specific to Pyreon's signal model, JSX semantics, SSR contract, and package architecture. Every rule message is prescriptive — it states the fix — so the output is directly actionable by humans and AI assistants alike.

## Installation

:::code-group

```bash [npm]
npm install -D @pyreon/lint
```

```bash [bun]
bun add -d @pyreon/lint
```

```bash [pnpm]
pnpm add -D @pyreon/lint
```

```bash [yarn]
yarn add -D @pyreon/lint
```

:::

## Quick Start

```bash
# Lint the current directory with the recommended preset
pyreon-lint

# Strict mode for CI (warnings become errors), errors-only output
pyreon-lint --preset strict --quiet

# Auto-fix fixable issues
pyreon-lint --fix

# List every rule
pyreon-lint --list
```

Add it to your `package.json` scripts:

```json
{
  "scripts": {
    "lint:pyreon": "pyreon-lint --preset recommended",
    "lint:pyreon:ci": "pyreon-lint --preset strict --quiet"
  }
}
```

`pyreon-lint` exits with code `1` when there are any **errors** (warnings and infos do not fail the process; use `--preset strict` to promote warnings to errors for CI gating), and when a path you pass does not exist. For a list from git, leave out the deleted files: `pyreon-lint $(git diff --name-only --diff-filter=d --relative main)`.

## CLI Usage

```bash
# Lint specific paths
pyreon-lint src/ app/

# Watch mode — re-lint on file changes
pyreon-lint --watch src/

# JSON output for tooling integration
pyreon-lint --format json

# Compact one-line-per-diagnostic output
pyreon-lint --format compact

# GitHub Actions annotations (inline on the PR diff)
pyreon-lint --format gha

# Override a specific rule's severity
pyreon-lint --rule pyreon/no-classname=off

# Override a rule's options (JSON object)
pyreon-lint --rule-options 'pyreon/no-window-in-ssr={"exemptPaths":["src/foundation/"]}' src/

# Use a custom config / ignore file
pyreon-lint --config ./custom-lint.json --ignore ./.customignore

# Start the LSP server (stdin/stdout JSON-RPC) for editor integration
pyreon-lint --lsp
```

### Flags

| Flag                          | Description                                                                                  |
| ----------------------------- | -------------------------------------------------------------------------------------------- |
| `[path...]`                   | Files or directories to lint (default: `.`). Directories are walked recursively.            |
| `--preset <names>`            | Preset or comma list composed left to right: `recommended` (default), `strict`, `app`, `lib`, `best-practices`, `readable`, `readable-strict`. Overrides the config file's `preset` |
| `--fix`                       | Apply auto-fixes for fixable diagnostics, writing changes back to disk                       |
| `--format <fmt>`              | Output format: `text` (default), `json`, `compact`, `gha` (GitHub annotations)               |
| `--quiet`                     | Only show errors (hide warnings and infos)                                                   |
| `--watch`                     | Watch mode — re-lint on file changes (`fs.watch` recursive + 100ms debounce + AST cache)     |
| `--list`                      | List all rules (`id`, category, severity, description, `[fixable]`) and the total count      |
| `--rule <id>=<sev>`           | Override one rule's severity, e.g. `--rule pyreon/no-window-in-ssr=off`                       |
| `--rule-options <id>=<json>`  | Override one rule's options on this run; `<json>` must be a JSON **object**                   |
| `--config <path>`             | Path to a config file (skips the auto-discovery walk)                                         |
| `--ignore <path>`             | Path to a custom ignore file                                                                 |
| `--lsp`                       | Start the LSP server over stdin/stdout JSON-RPC                                               |
| `--init`                      | Write a `.pyreonlintrc.json` for this project (`lib` or `app` preset); refuses to overwrite an existing config |
| `--why-off <rule-id>`         | Explain why a rule is off (or on) for this config, with the edit that changes it, then exit   |
| `--version`, `-v`             | Print the version                                                                            |
| `--help`, `-h`                | Print usage                                                                                  |

:::tip
`--rule` only sets a rule's **severity**; `--rule-options` only sets a rule's **options**. They can be combined. A `--rule-options` override is silently ignored for a rule whose effective severity is `off` (turning the rule on requires `--rule <id>=error` or a config entry).
:::

## Configuration

### Config file

Create `.pyreonlintrc.json` in your project root:

```json
{
  "$schema": "./node_modules/@pyreon/lint/schema/pyreonlintrc.schema.json",
  "preset": "recommended",
  "rules": {
    "pyreon/no-classname": "off",
    "pyreon/no-eager-import": "warn",
    "pyreon/no-window-in-ssr": [
      "error",
      { "exemptPaths": ["src/foundation/"] }
    ]
  },
  "include": ["src/"],
  "exclude": ["generated", ".test."]
}
```

The `$schema` reference enables IDE autocomplete + validation while editing the config in VSCode, IntelliJ, Zed, or any JSON-aware editor.

#### `LintConfigFile` shape

| Field     | Type                                    | Description                                                                         |
| --------- | --------------------------------------- | ----------------------------------------------------------------------------------- |
| `preset`  | `'recommended' \| 'strict' \| 'app' \| 'lib' \| 'best-practices'` | Base preset; rule entries below override it.               |
| `rules`   | `Record<string, RuleEntry>`             | Per-rule severity / options. Overrides the preset.                                  |
| `include` | `string[]`                              | Substring patterns — a file is linted only if its path matches one of them.         |
| `exclude` | `string[]`                              | Substring patterns — a matching file is skipped (takes precedence over `include`).  |

:::note
`include` / `exclude` are **substring matches against the file path**, not full glob patterns. `"exclude": ["generated", ".test."]` skips any path containing `generated` or `.test.`. The directory walk additionally skips dot-directories, `node_modules` and build output (see [Ignore file](#ignore-file)), and only considers JS/TS files.
:::

#### Rule entries

Each entry in `rules` is either a **bare severity** or a `[severity, options]` **tuple** (ESLint-style):

```json
{
  "rules": {
    "pyreon/no-classname": "off",
    "pyreon/no-window-in-ssr": ["error", { "exemptPaths": ["packages/core/runtime-dom/"] }],
    "pyreon/require-browser-smoke-test": ["error", { "additionalPackages": ["@my-org/widgets"] }]
  }
}
```

Severities are `"error"`, `"warn"`, `"info"`, or `"off"`.

#### `package.json` field

Instead of a standalone file, you can put the config under a `"pyreonlint"` field in `package.json`:

```json
{
  "pyreonlint": {
    "preset": "strict",
    "rules": {
      "pyreon/no-inline-style-object": "off"
    }
  }
}
```

#### Discovery order

`loadConfig(cwd)` walks up from the working directory toward the filesystem root, returning the nearest config it finds. The walk stops at the repository root (the first ancestor containing `.git`), so a config outside the checkout never applies. Within each directory the search order is:

1. `.pyreonlintrc.json`
2. `.pyreonlintrc`
3. `pyreonlint.config.json`
4. `package.json` `"pyreonlint"` field

`--config <path>` bypasses the walk and loads that file directly.

#### Resolution precedence

For a single run, rule severity/options are resolved in this order (later wins):

1. The base **preset** (`--preset` flag → config-file `preset` → `recommended`)
2. Config-file `rules` entries
3. CLI `--rule <id>=<sev>` severity overrides / programmatic `ruleOverrides`
4. CLI `--rule-options <id>=<json>` options overrides / programmatic `ruleOptionsOverrides`

### Per-rule options & `exemptPaths`

Several rules read an `exemptPaths: string[]` option — each entry is a substring matched against the file path, letting you opt specific files/directories out of a rule **without hardcoding paths in the rule source** (which would ship to every consuming project). Rules that honor `exemptPaths` today:

`no-window-in-ssr`, `prefer-isserver`, `no-bare-signal-in-jsx`, `no-unbatched-updates`, `no-props-destructure`, `no-imperative-effect-on-create`, `no-heavy-import-only-in-handler`, `dev-guard-warnings`, `no-error-without-prefix`, `no-process-dev-gate`, `no-module-signal-in-server-package`, `no-query-selector-cast-in-test`, `require-browser-smoke-test`, `vitest-config-uses-shared`, `no-raw-addeventlistener`, `no-raw-setinterval`, and every opt-in best-practice rule (`frontend/*`, `query-options-as-function`, `rx-prefer-pipe`, `i18n-prefer-trans-for-rich-jsx`, `prefer-typed-search-params`, `no-storage-write-as-call`, `no-signal-in-form-initial-values`).

`require-browser-smoke-test` additionally accepts `additionalPackages: string[]` to opt new browser packages into its coverage check.

```json
{
  "rules": {
    "pyreon/no-window-in-ssr": ["error", { "exemptPaths": ["src/client-only/"] }]
  }
}
```

#### Option validation

Each rule that takes options declares an option shape in `meta.schema` (`Record<string, 'string' | 'string[]' | 'number' | 'boolean'>`). The runner validates user-supplied options once per `(rule, options)` pair:

- **Unknown option key** → a `warn`-severity config diagnostic; the rule still runs.
- **Wrong-typed value** → an `error`-severity config diagnostic; the rule is **disabled for the run**.

These config-level diagnostics surface on `LintResult.configDiagnostics` (and on stderr / the JSON reporter) so CI, the LSP, and JSON consumers all see them alongside file diagnostics.

### Ignore file

Create `.pyreonlintignore` (same format as `.gitignore`):

```text
# Ignore generated code
src/generated/
**/*.gen.ts

# Ignore test fixtures
src/tests/fixtures/
```

`.gitignore` patterns are respected automatically in addition to `.pyreonlintignore`. Only the ignore files in the directory you run the linter from are read, not those in its parent or child folders. Pass `--ignore <path>` to load a custom ignore file.

Patterns work as in git: the last one that matches decides. A `!pattern` brings back what an earlier pattern in the same file excluded, so `lib` followed by `!src/lib` lints `src/lib/`. It cannot bring back a file whose folder is excluded.

Without any pattern, the linter skips `node_modules`, folders that start with a dot, and build output: a `lib` or `dist` folder beside a `src` folder or the `package.json` of a package. Any other `lib` or `dist` folder, like `src/lib/`, is linted. A `package.json` that only sets how Node loads a folder, like `{ "type": "module" }` in `src/`, is not one of a package.

When a skipped `lib` or `dist` folder has code in it and git does not ignore it, the run names it on stderr, and in `--format json` under `skipped`. If it is your own code, pass the folder as a path too: `pyreon-lint . lib`. With `--quiet` there is no such note.

## Files that do not parse

oxc recovers from syntax errors and returns a partial program, so rules run on a broken file would find little and report it clean. A file with a parse error instead gets one `error` diagnostic, `pyreon-lint/parse-error` (`Parsing error: <oxc message>` at the error's position), and no rules run on it and no fixes are applied, the ESLint convention. It counts toward the error total, so `pyreon-lint`, the LSP and the `lint` gate of `pyreon doctor` all fail on it.

## Inline suppression

Suppress a diagnostic on the **immediately following line** with a comment. Two equivalent syntaxes are accepted — `pyreon-lint-ignore` (short) and `pyreon-lint-disable-next-line` (long-form, the convention several rule docstrings use):

```tsx
// pyreon-lint-disable-next-line pyreon/no-peek-in-tracked
if (next === editor.value.peek()) return // intentional loop-prevention read

// pyreon-lint-ignore pyreon/no-window-in-ssr
const w = window.innerWidth // guarded elsewhere

// pyreon-lint-ignore
// ^ omitting the rule id suppresses EVERY rule on the next line
const x = someBroadlyFlaggedExpression()
```

Omitting the rule id suppresses all rules on the next line; including it suppresses only that rule. The comment must match exactly — word-boundary matching means a typo like `// pyreon-lint-ignored` is **not** treated as a suppression (so a misspelled directive fails loudly rather than silently disabling the rule).

Both forms take a comma list of ids and a trailing reason after `--`. Give one; the next reader needs to know why the exception exists:

```tsx
// pyreon-lint-disable-next-line pyreon/max-jsx-depth, pyreon/no-nested-ternary-branch -- mirrors the spec's table layout
```

To turn a rule off for a **whole file**, use `pyreon-lint-disable-file`. The reason is **mandatory**: a file-level disable without one is ignored and reported, because nobody could ever tell when it is safe to remove.

```ts
// pyreon-lint-disable-file pyreon/padding-before-return -- hot path: kept dense on purpose, see BENCHMARKS.md
```

Omit the ids (`// pyreon-lint-disable-file -- vendored copy of upstream`) to turn off every rule for the file.

## Presets

`@pyreon/lint` ships five base presets and two layers. The first four base presets cover the common lifecycle (dev → CI → app/library); `best-practices` opts you into the full opinionated rule surface. The `readable` and `readable-strict` **layers** add the readability rules on top of any base preset — see [Readable preset](/docs/lint-readable).

`preset` takes one name or a list composed **left to right**. A base preset sets every rule; a layer sets only its own, so it never undoes the base:

```json
{ "preset": ["recommended", "readable"] }
```

`["strict", "readable"]` keeps strict's errors and adds readability **warnings**. Put layers last: a base preset after a layer resets it. A layer on its own (`"preset": "readable"`) sits on `recommended`. The CLI takes the same list as `--preset recommended,readable`.

| Preset           | Built from                                | Use for                                    |
| ---------------- | ----------------------------------------- | ------------------------------------------ |
| `recommended`    | Every non-opt-in rule at its default severity | Day-to-day development                  |
| `strict`         | `recommended` with all `warn` → `error`   | CI and pre-commit gating                   |
| `app`            | `recommended` minus library-only rules    | Pyreon **applications**                    |
| `lib`            | `strict` with all architecture rules forced to `error` | Pyreon **packages / libraries**   |
| `best-practices` | `recommended` **plus every opt-in rule enabled** (except `style`) | Projects that want the full a11y/CLS + library-usage best-practice surface |
| `readable` (layer) | The readability rules at `warn`, p99 thresholds | Any project — blank lines, component sections, JSX depth, ternaries, signal-read form |
| `readable-strict` (layer) | `readable` plus block padding, p95 thresholds | New code |

### `recommended`

All rules at their declared default severity, **except** opt-in best-practice rules (`meta.optIn`), which are forced **off** so they never add unexpected noise.

### `strict`

`recommended` with every `warn` promoted to `error`. `info` rules stay `info`; `off` (opt-in) rules stay `off`. This is the CI/pre-commit preset — any warning now fails the run.

### `app`

`recommended` with the **library-only** architecture rules turned off, because applications don't ship as packages with those obligations:

- `pyreon/dev-guard-warnings` → `off`
- `pyreon/no-error-without-prefix` → `off`
- `pyreon/no-circular-import` → `off`
- `pyreon/no-cross-layer-import` → `off`
- `pyreon/require-browser-smoke-test` → `off`

:::warning{title="no-process-dev-gate stays ON in the app preset"}
A `typeof process` guard is dead code in the browser build of an app too, so `pyreon/no-process-dev-gate` is kept on in `app`. `import.meta.env.DEV` is fine there, and the rule reports it only in a package that others import. (`recommended`/`strict`/`lib` keep the rule on too.)
:::

### `lib`

`strict`, plus every architecture rule forced to `error`:

- `pyreon/no-circular-import`
- `pyreon/no-cross-layer-import`
- `pyreon/dev-guard-warnings`
- `pyreon/no-error-without-prefix`
- `pyreon/no-process-dev-gate`
- `pyreon/require-browser-smoke-test`

For Pyreon packages and libraries — the strongest preset.

### `best-practices`

`recommended` **plus every opt-in best-practice rule enabled** (`meta.optIn`) at its declared severity — **off in all other presets by design**, so you opt in explicitly. The mechanism is per-rule, not per-category: `query`, `rx`, `i18n`, `storage`, `http`, and `portable` are wholesale opt-in (every rule in the category), `frontend` is half opt-in (6 of its 12 rules ship on by default — see [Accessibility is on by default](#accessibility-is-on-by-default)), and a handful of individually opt-in rules sit inside otherwise-mandatory categories (`reactivity`, `jsx`, `performance`, `ssr`, `form`, `styling`, `router`, `security`, `web-perf`, `js` — marked `ᵒ` in [Categories at a glance](#categories-at-a-glance)). Library-scoped opt-in rules still self-gate on your `package.json` dependencies even under `best-practices`, so you only see rules for libraries you actually use.

### Opt-in best-practice rules

Rules tagged opt-in (`meta.optIn`) are **off in `recommended` / `strict` / `app` / `lib`**. Enable them either wholesale via `--preset best-practices` / `"preset": "best-practices"`, or per-rule:

```json
{
  "preset": "recommended",
  "rules": {
    "pyreon/require-img-alt": "error",
    "pyreon/query-options-as-function": "error",
    "pyreon/rx-prefer-pipe": "off"
  }
}
```

Per-rule config in your config file **always wins** over the preset — enable one, disable another, change severity, or scope with `exemptPaths`.

#### Dependency auto-detection

Library-scoped opt-in rules — every rule in `query`, `rx`, `i18n`, `storage`, and `http`; `form`'s `no-signal-in-form-initial-values`; `router`'s `prefer-typed-search-params`; `ssr`'s `no-private-env-in-client`; and `frontend`'s `prefer-zero-image` / `no-discarded-optimize-fields` — only activate when the linted project actually declares the relevant `@pyreon/*` package in its `package.json` (`dependencies` / `devDependencies` / `peerDependencies` / `optionalDependencies`). A project that doesn't use `@pyreon/query` never sees `query-options-as-function` — zero config, zero noise. The check (`isProjectDependency`) walks up to the nearest `package.json` and is cached per manifest. Per-rule config still overrides if you want to force a rule on or off regardless of deps.

#### Projects on a compat layer

With `pyreon({ compat: 'react' })` in the Vite config the app is React code, and React's own way is right in it. The linter reads that option in the nearest Vite config, up to the folder of the package, and these rules follow it:

| Rule | In a project on a layer |
| --- | --- |
| `no-classname`, `no-htmlfor`, `no-context-destructure` | Silent with `react` and `preact`. |
| `no-onchange` | Silent with every layer. React and Preact call `onChange` on each keystroke, and in Vue, Solid and Svelte it is the browser's own change event. |
| `no-map-in-jsx`, `no-ternary-conditional`, `no-and-conditional`, `prefer-show-over-display` | Silent with every layer except `solid`, which has a `<For>` and a `<Show>` too. |
| `no-props-destructure` | Silent with every layer except `solid`. A component that [`nativeCompat()`](/docs/native-compat) gets is still checked: it runs once and cannot use the hooks of the layer. |
| `no-window-in-ssr`, `no-dom-in-setup` | `useEffect` and its relatives, Vue's `onMounted`, Solid's `createEffect` and Svelte's `afterUpdate` are safe, like `onMount`. So is the callback of `watch`, but not with `{ immediate: true }`, which runs it in the setup, or with options that the linter cannot read. |
| `no-missing-cleanup`, `require-abort-on-unmount` | Solid's `onCleanup` and Svelte's `onDestroy` count as the cleanup, in `onMount` or beside it. In Solid the advice is `onCleanup`, because `onMount` takes no cleanup there. |
| `no-raw-addeventlistener`, `no-raw-localstorage` | Silent with every layer. `useEventListener` and `useStorage` work there too, [once for each run of the body](/docs/native-compat#without-nativecompat), but what the framework has for this is right. |
| `no-raw-setinterval` | Silent with every layer except `svelte`. |
| `prefer-isserver`, `prefer-cx`, `prefer-style-modifier`, `prefer-use-is-active`, `no-inline-style-object`, `no-raw-css-string` | Silent with every layer: they suggest functions of Pyreon. |
| `no-iterate-children-without-resolve` | Silent with every layer. In Solid, children can be a function too, and `children()` of `solid-js` resolves them. |
| Rules about an export of Pyreon: `no-missing-for-by` about `For`, `no-peek-in-tracked` about `effect`, `query-options-as-function` about `useQuery`, `no-submit-without-validation` about `useForm`, and so on | On in a file that imports the export from a package of Pyreon. Solid and Chakra UI have a `<For>` too, and TanStack Query a `useQuery`. |
| `no-mutate-store-state`, `no-store-outside-provider` | On when the project depends on `@pyreon/store`. |

A name that comes from a file of your own does not say whose it is. With `import { effect } from './state'`, rules such as `no-async-effect`, `no-imperative-effect-on-create` and `no-unbatched-updates` are silent in a project on a layer. Import it from the package of Pyreon, or set the rule by its id.

The linter reads the Vite config and does not run it. Where that does not say which layer it is, the types of the JSX do, and then `package.json`. This is the case for a package of components beside the app, which has no Vite config, and for an option that the config computes, as in `compat: process.env.LAYER`:

1. `jsxImportSource` in `tsconfig.json`, also in one that it extends: `@pyreon/core` is Pyreon, `@pyreon/react-compat` is React. Vue code works with the types of `@pyreon/core` too, so with `@pyreon/vue-compat` in `package.json` they do not count and the next step decides.
2. The compat package in `package.json`, also in `devDependencies`: with `@pyreon/react-compat` there the code counts as React. When there are several, a file goes by the framework that it imports.

If the linter takes a package for React that you wrote for Pyreon, set `"jsxImportSource": "@pyreon/core"` in its `tsconfig.json`. If it takes one for Vue, begin its files with the comment below. [Atlas](/docs/atlas#a-project-with-a-compat-layer) runs the Vite config, so it always has the real option. The two can differ only where the option is computed.

What you set by its id wins: `"pyreon/no-onchange": "error"` under `rules` turns the rule on in a project on a layer too. A preset or a group does not.

A file that begins with `/** @jsxImportSource @pyreon/core */` is [written for Pyreon](/docs/native-compat), so every rule checks it as in any Pyreon app. A file that names a layer there, as in `/** @jsxImportSource @pyreon/react-compat */`, counts as React code for the linter in any project. The comment does not put the file on the layer: only the option of the plugin does.

## Rules

### Performance

Linting is embarrassingly parallel — a file's diagnostics depend only on that file and the resolved config — so runs above a few hundred files are split across a worker pool instead of walking one core. The config is resolved **once** on the main thread and handed to workers as data, so no worker re-reads `.pyreonlintrc.json` or can disagree with its siblings about what is enabled.

Three properties are deliberate:

- **Results are re-sorted by path.** Workers finish in whatever order they finish; output that shifted between runs would make CI diffs useless.
- **Small runs stay sequential.** Below the threshold, spawning workers costs more than the work — a tool that is slower on `lint one-file.ts` to be faster on the whole repo is a bad trade.
- **Whether the pool is used is DECIDED, never discovered by failing.** `planRun()` reports the reason a run is sequential — `below-threshold`, `source-entry` (a `.ts` entry can't be loaded by a worker, which is the workspace/dev layout), or `entry-missing`. Attempting a spawn that is known to fail and catching the result would make a genuine worker crash indistinguishable from routine unavailability.
- **A worker that genuinely fails is NOT silent.** On a read-only run it prints why and completes sequentially. Under `--fix` it stops with guidance instead: workers that already succeeded have written their files, and re-running over a half-modified tree is only safe if every fixer is idempotent — an assumption the code cannot enforce.

The programmatic `lint()` stays synchronous for the LSP and watch mode; `lintAsync()` is the parallel driver, and a test locks that the two produce identical diagnostics over the same corpus.

### Autofix

`--fix` applies fixes that are unambiguous. A fix may carry **several edits** — `prefer-isserver` rewrites `typeof window !== 'undefined'` to `isClient` *and* adds the import, as one fix — and a multi-edit fix is applied whole or not at all, because half of that pair is broken code.

Fixes that overlap or touch are **deferred**, not applied blind: the first in source order wins, the other stays reported for a later pass, so run `--fix` again while it still reports fixable findings. The result of a file has to parse. If it does not, nothing is written, and the file gets one `pyreon-lint/broken-fix` error that names the rules. An editor offers no action for such a fix. A fix keeps what the code does, apart from the one thing its rule is about. Where that is not possible, the rule reports the finding without a fix:

- `no-signal-call-write`, `consistent-signal-read`, `no-storage-write-as-call`, `use-by-not-key` and `query-options-as-function` go by the import, never by the name alone. They change the code when the file imports its `signal`, `useStorage`, `For` or `useQuery` from a `@pyreon/*` package and has the name for nothing else. One from another package, from `./ui` or from an auto-import stays as it is.
- `no-signal-call-write` fixes `count(5)` → `count.set(5)`, but leaves `count(prev => prev + 1)` alone — that reads as *update* intent, and `.set(fn)` would store the function as the value. It also leaves a call whose result is used, like `const next = count(5)`, because `.set()` returns nothing. A `signal` from another package is not reported: in `alien-signals`, `count(5)` writes.
- `consistent-signal-read` leaves `each={rows}` and any other component prop alone in a package that ships its JSX without the Pyreon compiler. There `each={rows()}` is read once, and the bare signal is right.
- `prefer-isserver` refuses to fix through a namespace or type-only import, where adding a specifier would produce code that doesn't compile. The same goes for a file that binds `isServer` itself, for example as a variable, a parameter or an enum, and for one without imports that starts with a comment or a directive.
- `no-process-dev-gate` leaves an expression with a comment in it, and one after which a statement would start with `(`. Without a semicolon before it, that calls the end of the line above.
- `query-options-as-function` leaves options that call a hook, `await`, or make a new value each time, like `crypto.randomUUID()`. Move that above the query first, then wrap the options.
- `no-classname`, `no-htmlfor`, `no-autofocus` and `no-positive-tabindex` fix DOM elements only. A component decides itself what its props mean. An attribute is not renamed when the element already has the new name.
- `no-peek-in-tracked` has no fixer at all: `.peek()` inside a tracked scope is frequently intentional loop-prevention, so rewriting it would turn "skip writes during a write" into an infinite loop.

Reading fixes programmatically? `Diagnostic.fix` is `Fix | readonly Fix[]` — normalize with `fixEdits(d.fix)`.

### Getting started

```bash
pyreon-lint --init   # writes .pyreonlintrc.json
pyreon-lint .
```

`--init` picks the preset from your project rather than always writing `recommended` — a package with an entry point gets `lib` (which enables the library-author rules), anything else gets `app`. It points `$schema` at the installed schema so your editor completes rule ids and rejects typos, and it **refuses to overwrite** an existing config.

The file it writes is deliberately minimal — a schema reference and a preset, nothing else. Scaffolding every rule at its current severity would freeze today's defaults into your file, so a later improvement to `recommended` would never reach you.

The linter also works with **no config at all**, defaulting to `recommended`.

### Security

A `security` group, on by default in every standard preset:

| rule | what it catches |
| --- | --- |
| `no-script-url` | `javascript:` / `vbscript:` in `href`, `src`, `action`, `formaction`, `poster`, `ping` — code execution in the page origin wearing a link's clothing |
| `no-target-blank-without-rel` | `target="_blank"` without `rel="noreferrer"` — the destination receives the full referring URL |

Both are deliberately conservative: they read **static values only**. A dynamic `href={u}` or `rel={r}` might well be correct, and a rule that can't prove otherwise stays quiet — a security rule that cries wolf is one people switch off.

`no-script-url` normalizes the way a browser does before matching the scheme, so it catches the bypasses a naive prefix check misses: leading control characters, and embedded ones like `java\tscript:`. `no-target-blank-without-rel` still reports `rel="noopener"` alone — modern browsers imply `noopener`, but nothing implies `noreferrer`, and the referring URL can identify a user or tenant. Its autofix only **adds** a missing `rel`; a partially-correct one is reported and left alone rather than silently rewritten.

### Accessibility is on by default

Six a11y rules ship **on** in every standard preset — `require-img-alt`, `anchor-is-valid`, `no-autofocus`, `no-redundant-role`, `no-positive-tabindex` and `primitive-media-needs-label`. Each is an unambiguous WCAG failure with a counterpart in oxlint's `correctness` tier, so a fresh Pyreon app gets the same a11y floor an ESLint user expects. `primitive-media-needs-label` is dependency-gated, so it stays silent unless you use `@pyreon/primitives`.

What remains opt-in is deliberately a different class: **layout shift** (`img-requires-dimensions`, `content-visibility-needs-intrinsic-size`), **heuristic detection** that can't see across components (`heading-order`, `color-contrast`), and **`@pyreon/zero` preferences** (`prefer-zero-image`, `no-discarded-optimize-fields`). Enable those with the `best-practices` preset or per rule.

### Rule groups

Every rule belongs to one of eleven **groups** — the axis the 26 categories don't capture: *what knowledge does this rule require, where does the file run, and which platforms must it survive?*

| group | rules | what it is |
| --- | --- | --- |
| `pyreon` | 54 | Framework semantics — reactivity, JSX, lifecycle, SSR/SSG. Nothing outside Pyreon can know these. |
| `isomorphic` | 6 | Runs on BOTH sides — the hydration contract for a file that renders on server and client. |
| `backend` | 7 | Server-role files — handlers, loaders, adapters. |
| `web-perf` | 7 | Client-role files — main thread, teardown, network. |
| `portable` | 6 | Must survive iOS + Android through PMTC. |
| `security` | 3 | Exploitable shapes — script URLs, referrer leakage. |
| `a11y` | 15 | Accessibility — standard markup plus Pyreon's own surfaces (toast, dialog, overlay, primitives). |
| `pkg` | 27 | Per-library. Each self-activates on a declared dependency, so you only see rules for libraries you use. |
| `js` | 3 | Language-level shapes oxlint cannot express on its own. |
| `style` | 7 | How code reads — blank lines, component sections, JSX depth, ternary shape, signal-read form. Off in every base preset; the [`readable` layers](/docs/lint-readable) turn it on. |
| `internal` | 6 | Encodes the Pyreon repository itself. **Never on in a shipped preset.** |

Categories live underneath, so a query rule is `group: 'pkg'`, `category: 'query'`. Set a whole group in one line — applied after the preset and **before** per-rule entries, so an explicit rule always wins:

```json
{
  "preset": "best-practices",
  "groups": { "a11y": "off" },
  "rules": { "pyreon/require-img-alt": "error" }
}
```

### Options shared by more than one rule

Some options are a property of the project, not of one rule. `portablePaths` names the directories whose source has to survive three targets — and **five** rules in the `portable` group need that same answer. Repeating it per rule turns your config into a hand-maintained copy of the rule registry: add a sixth portable rule and it is silently inert in every project that listed the other five.

`settings` says it once:

```json
{
  "preset": "recommended",
  "groups": { "portable": "warn" },
  "settings": { "portablePaths": ["src/"] }
}
```

A key is seeded into a rule's options **only when that rule declares it** in its own schema, so a shared key can never reach a rule that would reject it as unknown. Per-rule options still win, so you can widen the shared answer and narrow it for one rule:

```json
{
  "settings": { "portablePaths": ["src/"] },
  "rules": {
    "pyreon/no-out-of-subset-construct": ["warn", { "portablePaths": ["src/shared/"] }]
  }
}
```

A `settings` key that no rule declares is reported as a config error — a typo here would otherwise be as silent as a typo'd rule id.

`pyreon-lint --list` groups its output the same way. There is deliberately no `js` or `ts` group: those are for general JS/TS correctness rules, which this package does not have yet, and an empty group would advertise coverage that doesn't exist.

### Why isn't a rule firing?

A rule can be silently inert for five independent reasons, and four of them are invisible in your config: its severity is `off`; it is an **opt-in** best-practice rule; it is **monorepo-scoped**; it is **dependency-gated** and your project doesn't declare the library it covers; or your project runs on a [compat layer](#projects-on-a-compat-layer) where the code it reports is right. They compose, so a rule is often off for more than one reason and fixing one changes nothing.

`--why-off` reports every reason that applies, each with the edit that lifts it:

```bash
pyreon-lint --why-off pyreon/rx-prefer-pipe
```

```
  pyreon/rx-prefer-pipe

  ✗ WILL NOT RUN — severity: off

  [severity-off]
    The resolved config sets this rule to `off`.
    fix: Set `"pyreon/rx-prefer-pipe": "info"` in .pyreonlintrc.json.

  [opt-in]
    This is an opt-in best-practice rule, so every standard preset forces it off.
    fix: Select the `best-practices` preset, or enable this rule by id.

  [dependency-missing]
    This rule only applies to projects using `@pyreon/rx`, which is not a declared dependency here.
    fix: Nothing to fix — the rule is correctly silent. Add `@pyreon/rx` if you meant to use it.
```

The dependency and the compat layer are looked up from a path, so pass one (`pyreon-lint --why-off <id> src/Nav.tsx`) when you want that reason evaluated. For a file the answer is the one of a run: it reads the first comment and the imports of the file. A folder stands for the files of its project. An unknown id exits non-zero and suggests the near miss. Programmatic equivalent: `explainRuleState(id, { config, filePath })`.

There are **146 rules across 26 categories**. Six of them are **monorepo-scoped** (`meta.scope: 'monorepo'`) — `no-circular-import`, `no-cross-layer-import`, `no-error-without-prefix`, `no-query-selector-cast-in-test`, `require-browser-smoke-test`, `vitest-config-uses-shared`. They encode the Pyreon repository's own conventions (its layer order, its private internal packages, its `[Pyreon]` error prefix) rather than anything about Pyreon-the-framework, so **every preset a consumer selects forces them off**, `best-practices` included. The Pyreon repo re-enables them by id in its own `.pyreonlintrc.json`, which keeps that dependency visible in config instead of hidden inside a shared preset. `query`, `rx`, `i18n`, `storage`, `http`, and `portable` are wholesale opt-in best-practice categories — off in the standard presets. `frontend` is mixed (6 of 12 on by default); the rest of the opt-in surface is individual rules scattered across otherwise-mandatory categories, marked `ᵒ` below. Run `pyreon-lint --list` for the authoritative list with live severities.

### Categories at a glance

| Category          | Rules | Opt-in? | Purpose                                                             |
| ----------------- | ----- | ------- | ------------------------------------------------------------------ |
| `reactivity`      | 18    | 2 of 18 | Signal/effect/computed correctness — tracking, batching, leaks     |
| `jsx`             | 12    | 2 of 12 | Pyreon JSX semantics — `class`/`for`, `<For>`/`by`, props, `<Show>`|
| `lifecycle`       | 6     |         | `onMount`/`effect` setup-vs-mount, cleanup, idempotent `init*`     |
| `performance`     | 5     | 1 of 5  | Keyed lists, lazy imports, leak-prone timers                       |
| `ssr`             | 5     | 1 of 5  | Browser globals, hydration mismatch, per-request state             |
| `architecture`    | 11    |         | Import layering, dev gates, error prefixes, test/config contracts  |
| `store`           | 3     |         | `defineStore` ids, mutation discipline, provider scope             |
| `form`            | 4     | 1 of 4  | `useField`/`register`, validation, field arrays                    |
| `styling`         | 8     | 2 of 8  | Inline style objects, dynamic `styled()`, theme/cx, rocketstyle `.attrs()`, no styles through props (`css`, raw CSS text, theme-owned inline style) |
| `hooks`           | 3     |         | Prefer auto-cleanup hooks over raw listeners/timers/storage        |
| `accessibility`   | 3     |         | Dialog / overlay / toast ARIA                                      |
| `router`          | 5     | 1 of 5  | `<Link>` vs `<a>`, navigate-in-render, fallback, active state      |
| `ssg`             | 3     |         | `@pyreon/zero` route exports (`getStaticPaths`, `revalidate`, `loader`) |
| `security`        | 3     | 1 of 3  | Exploitable shapes — reverse tabnabbing, `javascript:` URLs, unsanitized `innerHTML` |
| `frontend`        | 12    | 6 of 12 | Accessibility + layout-shift (CLS) + asset optimization            |
| `query`           | 2     | ✅ all  | `@pyreon/query` options-as-function, `queryFn` signal forwarding   |
| `rx`              | 1     | ✅      | `@pyreon/rx` pipe composition                                      |
| `i18n`            | 1     | ✅      | `@pyreon/i18n` `<Trans>` for rich JSX                              |
| `storage`         | 1     | ✅      | `@pyreon/storage` `.set()` vs call-write                           |
| `http`            | 2     | ✅ all  | `@pyreon/http` path encoding, fetch without a timeout signal       |
| `isomorphic`      | 6     |         | Server/client render must agree — locale, timezone, ids, env branches, iteration order |
| `backend`         | 7     |         | Server-role request handlers — blocking I/O, unvalidated input, shared mutable state, leaked secrets |
| `web-perf`        | 7     | 1 of 7  | Client-role runtime perf — reflow, LCP hints, third-party scripts, passive listeners, rAF leaks |
| `portable`        | 6     | ✅ all  | Must survive iOS + Android — PMTC subset, canonical primitives, `nativeCompat()` |
| `js`              | 3     | 1 of 3  | Language shapes oxlint cannot express — swallowed errors, ESM `require()`, dropped error cause |
| `style`           | 7     | ✅ all  | How code reads — blank lines, component sections, JSX depth, ternary shape, signal-read form ([readable preset](/docs/lint-readable)) |

Opt-in (`ᵒ`) rules below are off in `recommended`/`strict`/`app`/`lib` — enable via `best-practices` or per-rule config; library-scoped ones additionally auto-gate on `package.json` deps.

### Reactivity (18)

| Rule                                  | Severity | Fixable | Description                                                                        |
| -------------------------------------- | -------- | ------- | ---------------------------------------------------------------------------------- |
| `pyreon/no-bare-signal-in-jsx` ᵒ       | info     |         | `{count()}` won't be reactive — wrap in `() => count()`                            |
| `pyreon/no-signal-in-loop`            | error    |         | `signal()` inside loops creates signals on every iteration                         |
| `pyreon/no-signal-in-props`           | warn     |         | `<C x={sig()} />` in a file the Pyreon compiler does not lower (tests, compat) reads the value once |
| `pyreon/no-async-effect`              | error    |         | `async` in `effect`/`renderEffect`/`computed` — reads after `await` aren't tracked |
| `pyreon/no-context-destructure`       | warn     |         | Destructuring `useContext()` breaks reactivity when the provider uses getters      |
| `pyreon/no-signal-call-write`         | error    | yes     | `sig(value)` does NOT write — use `sig.set(value)` / `sig.update(fn)`              |
| `pyreon/no-nested-effect`             | warn     |         | `effect()` inside `effect()` — use `computed()`                                    |
| `pyreon/no-peek-in-tracked`           | error    |         | `.peek()` inside effect/computed bypasses tracking                                 |
| `pyreon/no-unbatched-updates`         | warn     |         | 3+ `.set()` calls without `batch()`                                                |
| `pyreon/prefer-computed`              | warn     |         | `effect()` that only sets a signal — use `computed()`                              |
| `pyreon/no-effect-assignment`         | warn     |         | `effect(() => signal.update(...))` — use `computed()`                              |
| `pyreon/no-signal-leak`               | warn     |         | Signal created but never read                                                      |
| `pyreon/storage-signal-v-forwarding`  | error    |         | Signal-like wrapper callable missing `_v` forwarding — breaks the `_bindText` fast path |
| `pyreon/no-iterate-children-without-resolve` | error |     | Iterating `props.children` at the VNode level (`cloneVNode`, `.map`/`.filter`, `.props`) must first unwrap a possible compiler accessor via `resolveChildren(…)` |
| `pyreon/no-guard-only-signal-reads-in-effect` | info |    | Every reactive read in an `effect()` sits behind a non-reactive guard (`if (ref.current) { … }`) — the first run can short-circuit before any read, so the effect subscribes to nothing and never re-runs |
| `pyreon/plain-mode-footgun`           | error    |         | Every [Plain Mode](/docs/plain-mode) compile-time warning as an error — mutating SHALLOW state, assigning to `derived`, an unlowerable `signalOf`, … Set `projectWide: true` when the app uses `pyreon({ plain: true })` |
| `pyreon/no-stale-for-item-field`      | error    |         | A keyed `<For>` row reads a field of its item (`t.done`, a destructured `{ done }`, or `props.todo.done` in a same-file child given the item) while the same file replaces items under their key (`{ ...t, done }` in a `.map`, `.with`, `splice`, `xs[i] =`). The web row runs once per key and keeps the first value; iOS/Android redraw. A value the `by` key reads (a composite `` `${t.id}:${t.done}` ``, a `join`, a key function in scope) is not reported, matched by exact path (`t.node.id` does not cover `t.node.title`); a key it cannot see into (an imported `keyOf`) still reports, naming the function. Read the live value by key through a call (`isDone(t.id)`) or give the field its own signal. Takes `exemptPaths` |
| `pyreon/no-unguarded-async-signal-write` ᵒ | warn |     | An async function writes captured signal state after an `await` with no staleness guard — a slow earlier response resolves last and clobbers newer data (leak class F) |

### JSX (12)

| Rule                            | Severity | Fixable | Description                                   |
| ------------------------------- | -------- | ------- | --------------------------------------------- |
| `pyreon/no-classname`           | error    | yes     | Use `class` not `className`                   |
| `pyreon/no-htmlfor`             | error    | yes     | Use `for` not `htmlFor`                       |
| `pyreon/use-by-not-key`         | error    | yes     | Use `by` not `key` on `<For>`                 |
| `pyreon/no-props-destructure`   | error    |         | Destructuring props breaks reactivity. [Plain Mode](/docs/plain-mode) files are left alone: there it is live |
| `pyreon/no-map-in-jsx`          | warn     |         | Use `<For>` instead of `.map()`               |
| `pyreon/no-onchange`            | warn     | yes     | Use `onInput` not `onChange` on inputs        |
| `pyreon/no-ternary-conditional` ᵒ | warn   |         | Use `<Show>` instead of ternary               |
| `pyreon/no-and-conditional` ᵒ   | warn     |         | Use `<Show>` instead of `&&`                  |
| `pyreon/no-index-as-by`         | warn     |         | Index keys cause reconciliation bugs          |
| `pyreon/no-missing-for-by`      | error    |         | `<For>` without `by` defeats keyed reconciliation |
| `pyreon/no-children-access`     | info     |         | Raw `props.children` in renderer files        |
| `pyreon/no-line-comment-in-jsx` | error    |         | A `//` line in JSX child position is not a comment — JSX has no line comments, so it renders as literal text on web and, through PMTC, on iOS and Android. Use `{/* … */}` |

### Lifecycle (6)

| Rule                                    | Severity | Description                                                                       |
| --------------------------------------- | -------- | ----------------------------------------------------------------------------------- |
| `pyreon/no-missing-cleanup`             | warn     | `onMount` with timer/listener, and neither a cleanup that it returns nor an `onUnmount` |
| `pyreon/no-mount-in-effect`             | warn     | `onMount()` inside `effect()` runs every re-execution                             |
| `pyreon/no-effect-in-mount`             | info     | A pure reactive `effect()` inside `onMount()` belongs at setup                    |
| `pyreon/no-dom-in-setup`                | warn     | DOM access in component setup — use `onMount`                                     |
| `pyreon/no-imperative-effect-on-create` | warn     | `effect()` doing DOM/IO/timer work at component setup — move it into `onMount()`  |
| `pyreon/init-fn-needs-idempotency`      | warn     | Exported `init*` fn called without a refcount/boolean guard registers effects N times |

### Performance (5)

| Rule                                    | Severity | Description                                                            |
| --------------------------------------- | -------- | ------------------------------------------------------------------------ |
| `pyreon/no-effect-in-for`               | warn     | `effect()` inside `<For>` creates N effects                            |
| `pyreon/no-heavy-import-only-in-handler`| warn     | Heavy module imported statically but used only in a deferred scope — use a dynamic `import()` |
| `pyreon/promise-race-needs-cleartimeout`| warn     | `Promise.race([work, setTimeout-reject])` without `clearTimeout` in `finally` leaks the timer |
| `pyreon/no-eager-import`                | info     | Static import of heavy packages — use `lazy()`                         |
| `pyreon/prefer-show-over-display` ᵒ     | info     | Conditional `display` style — use `<Show>`                             |

### SSR (5)

| Rule                                 | Severity | Fixable | Description                                                 |
| -------------------------------------- | -------- | ------- | ----------------------------------------------------------- |
| `pyreon/no-window-in-ssr`            | error    |         | Browser globals outside `onMount`/typeof guard              |
| `pyreon/no-mismatch-risk`            | warn     |         | `Date.now()`/`Math.random()` in render — hydration mismatch |
| `pyreon/prefer-request-context`      | warn     |         | Module-level state in SSR handlers                          |
| `pyreon/prefer-isserver`             | warn     | yes     | Prefer `isServer`/`isClient` from `@pyreon/reactivity` over hand-rolled `typeof window`/`typeof document` |
| `pyreon/no-private-env-in-client` ᵒ  | warn     |         | Raw `process.env.X` / `import.meta.env.X` reads in client-reachable `@pyreon/zero` code — use `publicEnv()` from `@pyreon/zero/env` with a `ZERO_PUBLIC_`-prefixed var (auto-gated on `@pyreon/zero`) |

### Architecture (11)

| Rule                                       | Severity | Fixable | Description                                                                |
| -------------------------------------------- | -------- | ------- | ------------------------------------------------------------------------- |
| `pyreon/no-circular-import`                | error    |         | Violates package dependency layer order                                    |
| `pyreon/no-cross-layer-import`             | error    |         | Core importing from UI-system                                              |
| `pyreon/dev-guard-warnings`                | error    |         | `console.warn` without a dev guard                                         |
| `pyreon/no-process-dev-gate`               | error    | yes     | Bundler-coupled dev gate — use bundler-agnostic `process.env.NODE_ENV`     |
| `pyreon/require-browser-smoke-test`        | error    |         | Browser-categorized package with no `*.browser.test.{ts,tsx}` under `src/` |
| `pyreon/no-module-signal-in-server-package`| error    |         | Module-scoped signals in server packages race between requests — use per-request state |
| `pyreon/no-query-selector-cast-in-test`     | error    |         | In tests, `el.querySelector(x) as T` should use `query()` from `@pyreon/test-utils` |
| `pyreon/vitest-config-uses-shared`         | error    |         | Per-package vitest config must use `defineNodeConfig`/`defineBrowserConfig` |
| `pyreon/no-deep-import`                     | warn     |         | Deep import into `@pyreon/*/src/` internals                                |
| `pyreon/no-error-without-prefix`           | warn     | yes     | Error message without a `[Pyreon]` prefix                                  |
| `pyreon/island-import-from-client`         | warn     |         | Import `island` from `@pyreon/server/client` (or `@pyreon/zero`), never the `@pyreon/server` barrel — the barrel drags `node:*` and the server singleton into client bundles |

### Store (3)

| Rule                               | Severity | Description                                      |
| ------------------------------------ | -------- | ------------------------------------------------ |
| `pyreon/no-duplicate-store-id`     | error    | Duplicate `defineStore()` IDs                    |
| `pyreon/no-mutate-store-state`     | warn     | Direct `.set()` on store signals outside actions |
| `pyreon/no-store-outside-provider` | warn     | Store hook in SSR without provider               |

### Form (5)

| Rule                                        | Severity | Description                                        |
| ---------------------------------------------- | -------- | -------------------------------------------------- |
| `pyreon/no-unregistered-field`              | warn     | `useField()` without `register()`                  |
| `pyreon/no-id-with-register-spread`         | warn     | `id` beside, or `name` before, `{...form.register(…)}` |
| `pyreon/no-submit-without-validation`       | warn     | `useForm({ onSubmit })` without validators         |
| `pyreon/prefer-field-array`                 | info     | `signal([])` in form files — use `useFieldArray()` |
| `pyreon/no-signal-in-form-initial-values` ᵒ | warn     | `useForm({ initialValues: { x: sig() } })` snapshots the signal once — pass the plain value / use a reactive field |

### Styling (8)

| Rule                               | Severity | Description                                        |
| ------------------------------------ | -------- | ------------------------------------------------- |
| `pyreon/no-inline-style-object`    | warn     | Inline style object creates a new object each render |
| `pyreon/no-dynamic-styled`         | warn     | `styled()` inside component body                   |
| `pyreon/no-theme-outside-provider` ᵒ | warn   | `useTheme()` without provider                      |
| `pyreon/prefer-cx`                 | info     | String concatenation for class names — use `cx()`  |
| `pyreon/no-signal-read-in-attrs-callback` | warn | Signal/computed read inside a rocketstyle `.attrs()` callback — the callback runs once at setup, so the read captures a dead value (auto-gated on `@pyreon/rocketstyle`) |
| `pyreon/prefer-style-modifier`     | warn     | `css` on a component — a fixed look becomes a named `.multiple()` modifier (`multiple="look"`), a caller-chosen value a typed `.params()` param (`columns={3}`); the message carries both snippets (the param first when the CSS interpolates a value), the modifier built from the declarations of a plain `css` template. Not an autofix: the fix edits the component's definition. Keep `css` for a selector or an at-rule, with a suppression comment (auto-gated on `@pyreon/elements`; skips HTML elements, `@pyreon/coolgrid` and the slot props, which a root modifier cannot reach) |
| `pyreon/no-raw-css-string`         | error    | Raw CSS text (a string or an untagged template, also per breakpoint or through an `as` cast) in `css` / `contentCss` / `beforeContentCss` / `afterContentCss` on a component, in JSX, `h()` or `.attrs({ … })` — unchecked text the type no longer accepts (auto-gated on `@pyreon/elements`; skips `@pyreon/coolgrid`) |
| `pyreon/no-theme-props-in-style` ᵒ | warn     | Inline `style` on a rocketstyle / Element component fixing a layout or theme-owned property to a literal value — use a modifier, a typed prop or a variant. Computed values and custom properties are never flagged (auto-gated on `@pyreon/elements`) |

### Hooks (4)

| Rule                             | Severity | Description                                            |
| ---------------------------------- | -------- | ------------------------------------------------------ |
| `pyreon/no-raw-addeventlistener` | info     | Use `useEventListener()` — auto-cleanup                |
| `pyreon/no-raw-setinterval`      | info     | Use `onMount` with cleanup return                      |
| `pyreon/no-raw-localstorage`     | info     | Use `useStorage()` — reactive, SSR-safe                |
| `pyreon/no-uncalled-hook-accessor` | error  | `!user`, `user === null`, `user.name` or a template string with the state of `useAuth`, `usePush`, `useGeolocation`, `useWebSocket`, `usePayments`, `useMap`, `useCrashReporter` or `useBackgroundTasks` — it is an accessor, read it with `user()`. Auto-fixable. TypeScript reports only `if (user)`, `user && …` and `user ? … : …` |

### Accessibility (3)

| Rule                  | Severity | Description                                       |
| ----------------------- | -------- | ------------------------------------------------- |
| `pyreon/dialog-a11y`  | warn     | `<dialog>` without `aria-label`/`aria-labelledby` |
| `pyreon/overlay-a11y` | warn     | `<Overlay>` without role/aria attributes          |
| `pyreon/toast-a11y`   | warn     | Toast component without `role="alert"`            |

### Router (5)

| Rule                                      | Severity | Description                                          |
| -------------------------------------------- | -------- | ----------------------------------------------------- |
| `pyreon/no-href-navigation`               | warn     | `<a href>` instead of `<Link>` in router apps        |
| `pyreon/no-imperative-navigate-in-render` | error    | `navigate()` in component body causes infinite loops |
| `pyreon/no-missing-fallback`              | warn     | Route config without a catch-all / 404 route         |
| `pyreon/prefer-use-is-active`             | info     | `location.pathname ===` — use `useIsActive()`        |
| `pyreon/prefer-typed-search-params` ᵒ     | info     | Manual `new URLSearchParams(...)` — use `useSearch()` or `useUrlState(search)` (auto-gated on `@pyreon/router`) |

### SSG (3)

Route-scoped (`src/routes/`) rules for `@pyreon/zero` static-site generation.

| Rule                                 | Severity | Description                                                                          |
| --------------------------------------- | -------- | ------------------------------------------------------------------------------------ |
| `pyreon/revalidate-not-pure-literal` | error    | A route's `revalidate` must be a number literal >= 0 or `false`, declared `const` — anything else is a build error (same reader as the build) |
| `pyreon/missing-get-static-paths`    | warn     | Dynamic route (`[id].tsx` / `[...slug].tsx`) without `export const getStaticPaths` — silently skipped by SSG auto-detect. App-mode-aware via the `appMode` option: `["warn", { "appMode": "ssr" }]` stays quiet for undeclared routes (they render per-request) and fires only on explicit `renderMode = 'ssg'` declarations |
| `pyreon/invalid-loader-export`       | error    | `export const loader` is not callable — crashes the SSR runtime with `loader is not a function` |

### Security (3)

Exploitable shapes — a different question from "is this idiomatic Pyreon?", so this is its own group and teams gate on it separately.

| Rule                                  | Severity | Fixable | Description                                                                                          |
| ---------------------------------------- | -------- | ------- | ----------------------------------------------------------------------------------------------------- |
| `pyreon/no-target-blank-without-rel`  | warn     | yes     | `target="_blank"` without `rel="noopener noreferrer"` — the destination receives the full referring URL, and in older browsers the opened page can navigate its opener |
| `pyreon/no-script-url`                | error    |         | `javascript:`/`vbscript:` URLs execute in the page origin — use a `<button onClick>` for an action    |
| `pyreon/no-unsanitized-inner-html` ᵒ  | warn     |         | `dangerouslySetInnerHTML={{ __html: X }}` where `X` is not a literal or the result of a sanitizer — Pyreon assigns `__html` raw, so an interpolated value is a direct XSS vector |

### Frontend (12)

Accessibility, layout-shift (CLS) and asset-optimization checks. 6 of the 12 rules are **on by default** — unambiguous WCAG/CLS failures with an oxlint `correctness`-tier counterpart. The other 6 (marked `ᵒ`) are opt-in — enable via the `best-practices` preset or per-rule config; the `@pyreon/zero`/`@pyreon/primitives`-gated ones additionally auto-activate only in a project that depends on that package.

| Rule                                                | Severity | Fixable | Description                                                                              |
| ------------------------------------------------------ | -------- | ------- | ------------------------------------------------------------------------------------------ |
| `pyreon/require-img-alt`                            | error    |         | `<img>` without an `alt` attribute — required for a11y (`alt=""` for decorative is fine)  |
| `pyreon/img-requires-dimensions` ᵒ                  | warn     |         | `<img>` without both `width` & `height` — causes layout shift (CLS); set intrinsic dimensions |
| `pyreon/no-positive-tabindex`                       | warn     | yes     | `tabIndex={n}` where n > 0 breaks natural tab order — use `0` (autofix) or `-1`           |
| `pyreon/no-discarded-optimize-fields` ᵒ             | warn     |         | A raw `<img src={x.src}>` that discards the rest of a `?optimize` descriptor (CLS + no responsive images; auto-gated on `@pyreon/zero`) |
| `pyreon/no-autofocus`                               | warn     | yes     | `autoFocus` disorients screen-reader/keyboard users by moving focus on load (autofix removes it) |
| `pyreon/no-redundant-role`                          | warn     | yes     | An ARIA `role` that duplicates the element's implicit role (autofix removes it). `role="list"` on `ul` and `ol` is allowed: Safari needs it when the bullets are hidden |
| `pyreon/anchor-is-valid`                            | warn     |         | `<a>` that isn't a valid link — missing `href`, or `href` is `""`/`#`/`javascript:`       |
| `pyreon/heading-order` ᵒ                            | warn     |         | A skipped heading level (e.g. `<h1>` → `<h3>`) breaks the screen-reader outline           |
| `pyreon/color-contrast` ᵒ                           | warn     |         | A low-contrast `color`/`background` literal-hex pair in a style object (below the WCAG AA `4.5:1` ratio)  |
| `pyreon/content-visibility-needs-intrinsic-size` ᵒ  | warn     |         | `content-visibility: auto` with no `contain-intrinsic-size` — the browser estimates the box then corrects it on render, shifting everything below (CLS) |
| `pyreon/prefer-zero-image` ᵒ                        | info     |         | Raw `<img>` in a `@pyreon/zero` project — prefer `<Image>` for lazy-load + srcset + blur (auto-gated on `@pyreon/zero`) |
| `pyreon/primitive-media-needs-label`                | error    |         | In `@pyreon/primitives` projects, every `<Image>`/`<Icon>` needs an `accessibilityLabel` (or `alt`/`aria-label`), or `accessibilityHidden` if decorative (auto-gated on `@pyreon/primitives`) |

### Query (2) ᵒ

Auto-gated on a `@pyreon/query` dependency.

| Rule                               | Severity | Description                                                                                          |
| ------------------------------------- | -------- | ---------------------------------------------------------------------------------------------------- |
| `pyreon/query-options-as-function` | error (**fixable**) | `useQuery`/`useInfiniteQuery`/`useQueries` with an options **object literal** — `--fix` wraps it in `() => ({ ... })` so `queryKey` tracks signals and refetches reactively (`useMutation` excluded). Also a proactive MCP `validate` detector (flagged before commit). |
| `pyreon/query-fn-must-forward-signal` | warn  | A `queryFn` that performs a request must forward the `AbortSignal` it is given, or TanStack cancellation silently does nothing |

### Rx (1) ᵒ

Auto-gated on a `@pyreon/rx` dependency.

| Rule                    | Severity | Description                                                                                  |
| ------------------------- | -------- | -------------------------------------------------------------------------------------------- |
| `pyreon/rx-prefer-pipe` | info     | Nested rx transforms (`map(filter(src, …), …)`) — compose in one `pipe(src, (xs) => …, (xs) => …)` (plain-function steps; rx transforms are not curried) for a single computed instead of N |

### I18n (1) ᵒ

Auto-gated on a `@pyreon/i18n` dependency.

| Rule                                    | Severity | Description                                                                                  |
| ------------------------------------------ | -------- | -------------------------------------------------------------------------------------------- |
| `pyreon/i18n-prefer-trans-for-rich-jsx` | info     | `{t('…')}` interleaved with JSX element siblings (rich content) — use `<Trans>` for safe JSX interpolation. Plain-text `{t('title')}` never fires (zero-FP) |

### Storage (1) ᵒ

Auto-gated on a `@pyreon/storage` dependency.

| Rule                             | Severity | Fixable | Description                                                                              |
| ----------------------------------- | -------- | ------- | ---------------------------------------------------------------------------------------- |
| `pyreon/no-storage-write-as-call`| error    | yes     | Writing to a storage signal by calling it (`s(x)`) reads-and-discards — use `s.set(x)`/`s.update(fn)` (autofix to `.set`) |

### HTTP (2) ᵒ

Auto-gated on a `@pyreon/http` dependency.

| Rule                                    | Severity | Description                                                                                          |
| ------------------------------------------ | -------- | ------------------------------------------------------------------------------------------------------ |
| `pyreon/no-unencoded-path-interpolation` | warn     | Interpolating a value into an HTTP path skips URL encoding — a value containing `/` escapes its segment. Use the `params` option |
| `pyreon/no-untimed-raw-fetch`            | info     | A raw `fetch()` with no `signal` has no deadline — a server that never responds hangs the promise forever |

### Isomorphic (6)

A file that renders on both the server and the client needs its output to be identical on first render, or hydration mismatches.

| Rule                                   | Severity | Description                                                                                  |
| ----------------------------------------- | -------- | ---------------------------------------------------------------------------------------------- |
| `pyreon/no-locale-dependent-format`    | warn     | Locale-dependent formatting with no explicit locale differs between the server and the browser — the SSR HTML and the first client render disagree on ordinary-looking text |
| `pyreon/no-timezone-dependent-date`    | warn     | Local-timezone date reads render differently on a UTC server and in the visitor's browser — the same expression produces different text on each side |
| `pyreon/no-unstable-render-id`         | error    | A random value in an `id` / label-association attribute differs between the server and client render, so every pairing built from it breaks at hydration — use `createUniqueId()` |
| `pyreon/no-node-builtin-in-component`  | error    | A static `node:` import in a file that renders JSX drags a Node builtin into the client bundle — the documented break is a failed resolve or a dead externalized chunk |
| `pyreon/no-env-branch-in-render`       | warn     | An environment branch that decides rendered OUTPUT (rather than behaviour) makes the server tree and the first client tree disagree |
| `pyreon/require-stable-iteration-order`| warn     | Rendering from `Object.keys()` / a `Set` relies on insertion order, which is stable within one process and not between two — the server and client can order the same data differently |

### Backend (7)

Server-role request-handler correctness — files that run once per request, on the server only.

| Rule                                      | Severity | Description                                                                                  |
| ---------------------------------------------- | -------- | ---------------------------------------------------------------------------------------------- |
| `pyreon/no-sync-fs-in-request-path`         | warn     | A synchronous fs/process call inside a server-side function blocks the event loop for every concurrent request. Module-scope boot-time reads are not flagged |
| `pyreon/no-floating-promise-in-handler`     | warn     | A dropped promise in a server function is a dropped failure — the handler returns success while the rejection lands in a log as an unhandled rejection |
| `pyreon/no-unvalidated-request-body`        | warn     | A request body read into a binding with nothing validating it — the type annotation asserts nothing at runtime, and the usual failure is a bad row rather than an exception |
| `pyreon/no-await-in-loop-over-io`           | warn     | An awaited I/O call inside a loop runs N sequential round-trips where `Promise.all` would run one batch — on a request path that scales linearly with data nobody controls |
| `pyreon/require-request-signal-forwarding`  | warn     | An outbound fetch that ignores the inbound request's abort signal keeps working after the client hangs up — a connection spent on a response nobody will read |
| `pyreon/no-module-mutable-in-handler`       | error    | Request state written to a module-level binding is shared by every concurrent request — one request overwrites another between its own write and read, so a handler finishes using someone else's data |
| `pyreon/no-secret-in-shared-module`         | error    | A non-public env var read in a file that client code can import, so a secret can end up in the browser bundle without failing the build. A file that runs only on the server is named `*.server.ts` or is in a `server/` folder |

### Web Perf (7)

Client-role runtime performance — files that run in the browser, after hydration.

| Rule                                       | Severity | Description                                                                                  |
| ----------------------------------------------- | -------- | ---------------------------------------------------------------------------------------------- |
| `pyreon/no-close-before-handler-teardown` | warn     | `close()` before detaching a socket's handlers leaves a window where a buffered frame still fires into a disposed scope — null the handlers first, then close |
| `pyreon/no-layout-thrash`                 | warn     | A layout read after a style write inside a loop forces one synchronous reflow per iteration — invisible at ten items, a frozen tab at a thousand |
| `pyreon/require-abort-on-unmount`         | warn     | A fetch started in `onMount` with no `AbortController` keeps running after unmount — its `.then` writes into a disposed scope and retains the component until the response settles |
| `pyreon/require-img-loading-hint` ᵒ       | info     | An `<img>` with no `loading` hint competes for bandwidth with on-screen content — the usual way LCP is delayed by images nobody has scrolled to |
| `pyreon/no-blocking-third-party-script`   | warn     | A `<script src>` without `defer` or `async` blocks the HTML parser while a third-party domain you do not control is fetched and executed |
| `pyreon/prefer-passive-listener`          | warn     | A scroll / wheel / touch listener without `{ passive: true }` forces the browser to wait for JS before scrolling — every frame of every scroll blocks on the main thread |
| `pyreon/no-unbounded-raf-loop`            | warn     | A `requestAnimationFrame` whose id is discarded can never be cancelled — a self-scheduling callback then outlives its component, holding its whole closure |

### Portable (6) ᵒ

Opt-in — must survive iOS + Android through the Pyreon Multi-Target Compiler (PMTC). All off in the standard presets.

| Rule                                        | Severity | Description                                                                                  |
| ------------------------------------------------ | -------- | ---------------------------------------------------------------------------------------------- |
| `pyreon/no-web-only-import-in-portable`      | error    | A web-only package imported from shared source that must reach iOS and Android — PMTC refuses it at build time; this refuses it at authoring time |
| `pyreon/prefer-canonical-primitive`          | warn     | A raw DOM element in portable source — PMTC lowers only the canonical primitives, and a `<div>` has no SwiftUI or Compose counterpart to lower to |
| `pyreon/require-native-compat-marker`        | warn     | A component using `provide()` / `onMount()` without `nativeCompat()` — in a React or Preact compat app its body runs again with each render, so its hooks start again and a signal made in it loses its value. A test that renders once cannot see it |
| `pyreon/no-css-in-js-in-portable`            | error    | CSS-in-JS in portable source — the styler stack emits real CSS into a real stylesheet, and neither native target has one |
| `pyreon/no-out-of-subset-construct`          | warn     | A construct outside the PMTC subset (`enum`, `class`, `try`/`throw`, regex literal, `JSON.*`, computed key) in a file meant to reach iOS and Android — reported at authoring time rather than at the next native build |
| `pyreon/no-platform-branch-without-fallback` | warn     | A `<Web>` / `<NativeIOS>` / `<NativeAndroid>` branch with no sibling for the other targets renders NOTHING there — a blank region on a device rather than an error in source |

### JS (3)

Language-level shapes oxlint cannot express — each needs project context (a package's `type` field) rather than AST-only reasoning.

| Rule                                        | Severity | Description                                                                                  |
| ------------------------------------------------ | -------- | ---------------------------------------------------------------------------------------------- |
| `pyreon/no-catch-without-rethrow-or-report` ᵒ | warn     | A catch block that neither rethrows nor reports turns a failure into a mystery — the crash is a bug report, the swallow is a support ticket six months later |
| `pyreon/no-require-in-esm`                  | error    | `require()` in a `"type": "module"` package throws at runtime — and Bun defines `require` in ESM, so a bun-run test suite cannot catch it |
| `pyreon/require-error-cause`                | warn     | Re-throwing inside `catch` without `{ cause }` discards the original error — the surviving stack points at where you noticed, not where it broke |

### Style (7) ᵒ

How code reads. Every rule is opt-in (`info` by default) and turned on by the `readable` / `readable-strict` layers. Full guidance with examples: [Readable preset](/docs/lint-readable).

| Rule                                          | Fix | Description |
| --------------------------------------------- | --- | ----------- |
| `pyreon/padding-between-declarations`        | ✅  | A blank line between adjacent top-level statements or class members when either spans lines |
| `pyreon/padding-before-return`               | ✅  | A blank line before a `return` that follows a multi-line statement or 3+ statements |
| `pyreon/padding-between-component-sections`  | ✅  | A blank line between a component's setup, behaviour and render sections |
| `pyreon/padding-around-multiline-blocks`     | ✅  | A blank line around a multi-line `if` / `for` / `try` / `switch` inside a function (`readable-strict`) |
| `pyreon/max-jsx-depth`                       |     | A component's JSX nests at most `max` deep (6; 5 in strict) — names the subtree to extract |
| `pyreon/no-nested-ternary-branch`            |     | No ternary inside another's test or consequent; flat chains up to `maxOutcomes` (4; 3 in strict) |
| `pyreon/consistent-signal-read`              | ✅  | One signal-read form in JSX: `count()` (default), or `{count}` with `form: "bare"` where the bare form type-checks; fixed only where the compiler emits the same code |

## Notable Rules

### `pyreon/no-process-dev-gate` (auto-fixable)

Pyreon ships libraries to npm; consumers compile with whatever bundler they use — Vite, Webpack (Next.js), Rolldown, esbuild, Rollup, Parcel, or Bun. Two dev-gate patterns are broken in library code and this rule flags both:

- `typeof process !== 'undefined' && process.env.NODE_ENV !== 'production'` — dead code in real Vite browser bundles, because Vite does not polyfill `process`. The whole expression statically folds to `false` and the dev warning never fires.
- `import.meta.env.DEV` (and `(import.meta as ViteMeta).env?.DEV === true`) — Vite/Rolldown-only. Under Webpack/Next.js, esbuild, Rollup, Parcel, or Bun, `import.meta.env` is `undefined` and the warning never fires, even in development.

```ts
// ❌ flagged — dead in real Vite browser bundles
if (typeof process !== 'undefined' && process.env.NODE_ENV !== 'production') warn()
// ❌ flagged — Vite/Rolldown-only, undefined elsewhere
if (import.meta.env.DEV) warn()

// ✅ auto-fixed to the bundler-agnostic convention
if (process.env.NODE_ENV !== 'production') warn()
```

Every modern bundler auto-replaces `process.env.NODE_ENV` at consumer build time and tree-shakes the dev branch to zero bytes in production — no consumer config needed. The companion rule `pyreon/dev-guard-warnings` recognises `if (process.env.NODE_ENV === 'production') return` as a valid early-return guard so warnings in the function body don't fire spuriously. Server-only packages are exempt because they always run in Node where `process` is real. **`import.meta.env.DEV` is reported in libraries only.** An application is built by its own bundler: its `package.json` has no `main`, `module`, `browser` or `exports`, also not under `publishConfig`. A package with one of them is a library, also when it is `private`, because other packages of the workspace import it. A `package.json` with neither a name nor dependencies, like `{ "type": "module" }` in `src/`, is not a package, and the rule asks the one above it. Code that assigns to `import.meta.env.DEV` is not reported. The `typeof process` guard is reported in both.

:::warning{title="Don't copy the typeof-process pattern from other codebases"}
The `typeof process !== 'undefined' && process.env.NODE_ENV !== 'production'` pattern works in Node (and in vitest) but is dead code in browser bundles. Vitest passing is not proof the gate works for real users.
:::

:::warning{title="Don't test by deleting globalThis.process"}
Vitest's own `import.meta.env` depends on `process`, so `delete globalThis.process` breaks the *fixed* gate too — not because the gate is wrong, but because vitest can't resolve it. Don't add `process: { env: {...} }` polyfills to `vite.config.ts` as a workaround either — fix the source.
:::

:::warning{title="Don't use the rule for server-only packages"}
Server-only packages are correctly exempt — they always run in Node where `process` is real.
:::

### `pyreon/require-browser-smoke-test`

Every browser-categorized package must ship at least one `*.browser.test.{ts,tsx}` file under `src/`. The rule fires once per package on its `src/index.ts`, walks the package directory for browser smoke tests, and reports if none exist. This locks in the browser smoke harness: without it, new browser-running packages can silently ship without real-Chromium coverage, and happy-dom masks environment-divergence bugs (mock-vnode metadata drops, `typeof process` dead code, event-delegation bugs that only surface in a real browser). The default browser-package list mirrors `.agents/rules/browser-packages.json`; extend via `additionalPackages`, opt out via `exemptPaths`. **Off** in `app`, forced to **error** in `lib`.

```json
{
  "rules": {
    "pyreon/require-browser-smoke-test": [
      "error",
      {
        "additionalPackages": ["@my-org/my-browser-pkg"],
        "exemptPaths": ["packages/experimental/"]
      }
    ]
  }
}
```

:::warning{title="A trivial smoke test passes the gate but gives zero signal"}
`require-browser-smoke-test` is a **gate**, not a quality check. A `sanity.browser.test.ts` with `expect(1).toBe(1)` satisfies it but proves nothing — review the actual test contents on PR.
:::

:::warning{title="Don't hardcode the browser-package list in the rule"}
The list lives in `.agents/rules/browser-packages.json` (the single source of truth), not in the rule source. Use `additionalPackages` to extend it.
:::

### `pyreon/no-imperative-effect-on-create`

`effect()` is for pure reactive subscriptions (signal reads driving signal writes). When an `effect()` callback at component-body scope does imperative work — `fetch()`, `setTimeout`/`setInterval`, `requestAnimationFrame`/`requestIdleCallback`, `queueMicrotask`, or `document.*` / `window.*` / `localStorage.*` / `sessionStorage.*` access — that work allocates per instance and runs synchronously during component setup, which compounds badly under many instances. Move it into `onMount(() => { ... })`:

```tsx
// ❌ flagged — imperative work in a per-instance effect
effect(() => {
  document.addEventListener('keydown', onKey)
})

// ✅ imperative work belongs in onMount
onMount(() => {
  document.addEventListener('keydown', onKey)
  return () => document.removeEventListener('keydown', onKey)
})
```

Work that must re-run when a signal changes stays an effect, created after mount: `onMount(() => { effect(() => { document.documentElement.dataset.theme = theme() }) })`. `pyreon/no-effect-in-mount` judges an effect by the same detector, so it accepts an imperative effect inside `onMount` and flags only a pure one there; every effect is accepted in exactly one placement. For `document.title` and other head tags, use `useHead(() => ({ title: 'Count: ' + count() }))` from `@pyreon/head`.

Pure effects (`effect(() => sum.set(a() + b()))`, `effect(() => console.log(count()))`) are **not** flagged. Foundation hooks (`@pyreon/hooks`, `@pyreon/rx`) are exempt via `exemptPaths` — they're the abstraction layer that wraps timers/listeners for users.

### `pyreon/no-async-effect`

`async` functions passed to `effect()`, `renderEffect()`, or `computed()` only track signal reads up to the first `await` — reads after an `await` happen in a detached microtask with no active tracking context, so the effect never re-runs when those signals change. Read every tracked signal synchronously before the first `await`, or move the async work into an event handler / `onMount`.

### `pyreon/no-signal-call-write` & `pyreon/no-signal-in-props`

`no-signal-call-write` flags `sig(value)` where `sig` was declared `const sig = signal(...)` / `computed(...)` — the callable form is read-only; the argument is ignored. Use `sig.set(value)` or `sig.update(fn)`. `signal` has to come from a `@pyreon/*` package: one that your own file re-exports is not reported. The same goes for `useStorage` in `no-storage-write-as-call`. `no-signal-in-props` flags `<Comp x={sig()} />` only in files the Pyreon compiler does not lower (test files under vitest's JSX transform, compat projects, a foreign `@jsxImportSource`), where the prop is read once at mount; pass an accessor there. A project with `@pyreon/solid-compat` is no such case since 0.64: its props stay live. In a compiled file `x={sig()}` becomes a reactive prop (`_rpd(sig)`) and is the taught form, so the rule stays silent.

### `pyreon/no-context-destructure`

Destructuring `useContext()` (`const { mode } = useContext(Ctx)`) captures the value once at setup time. If the provider exposes values via getters (`get mode()`), destructuring evaluates the getter immediately and the value becomes static. Keep the context object reference and read properties lazily inside reactive scopes: `const ctx = useContext(Ctx)` then `ctx.mode`.

### `pyreon/no-iterate-children-without-resolve`

Library code that iterates `props.children` at the VNode level — `cloneVNode(children, …)`, `(Array.isArray(children) ? children : [children]).map/filter(…)`, or reading `children.props` — must first unwrap a possible compiler-emitted accessor function. The compiler's prop-inlining wrap can deliver `props.children` as a function; iterating it directly silently produces `{type: undefined}` → `<undefined>` DOM tags. Resolve at body entry with `resolveChildren(…)` or `typeof X === 'function' ? X() : X`.

### `pyreon/query-options-as-function` (auto-fixable, dep-gated)

`@pyreon/query` hooks take options as a **function** so `queryKey` can read signals and refetch reactively. An options **object literal** captures the key once. `--fix` wraps it:

```tsx
// ❌ flagged — captures id() once
useQuery({ queryKey: ['user', id()], queryFn: fetchUser })

// ✅ auto-fixed — refetches when id() changes
useQuery(() => ({ queryKey: ['user', id()], queryFn: fetchUser }))
```

`useMutation` is excluded (its options are imperative — no tracking). This rule is also a proactive MCP `validate` detector, so an AI assistant flags it before commit, not just after running lint.

## Programmatic API

```ts
import { lint, listRules } from '@pyreon/lint'

// Lint a directory tree
const result = lint({ paths: ['src/'], preset: 'recommended' })
console.log(result.totalErrors, result.totalWarnings, result.totalInfos)

// Surface config-level diagnostics (malformed rule options, etc.)
for (const d of result.configDiagnostics) console.log(d.severity, d.ruleId, d.message)

// Enumerate every rule's metadata
for (const rule of listRules()) {
  console.log(`${rule.id} (${rule.category}, ${rule.severity})${rule.fixable ? ' [fixable]' : ''}`)
}
```

### `lint(options)` — the high-level entry

`LintOptions`:

| Field                  | Type                                  | Description                                                              |
| ---------------------- | ------------------------------------- | ------------------------------------------------------------------------ |
| `paths`                | `string[]` (required)                 | Files / directories to lint (directories walked recursively)             |
| `preset`               | `PresetName`                          | Base preset; defaults to the config-file preset or `recommended`         |
| `fix`                  | `boolean`                             | Apply auto-fixes and write changed files back to disk                    |
| `quiet`                | `boolean`                             | Drop warnings + infos from each file's diagnostics                       |
| `ruleOverrides`        | `Record<string, Severity>`            | Per-rule severity overrides (highest priority for severity)              |
| `ruleOptionsOverrides` | `Record<string, RuleOptions>`         | Per-rule options merged on top of config-file options                    |
| `config`               | `string`                              | Path to a specific config file (skips auto-discovery)                    |
| `ignore`               | `string`                              | Path to a custom ignore file                                             |

Returns `LintResult`: `{ files, totalErrors, totalWarnings, totalInfos, configDiagnostics, skipped }`. `skipped` names the folders with code that the run left out as [build output](#ignore-file). Each `files[i]` is a `LintFileResult` (`{ filePath, diagnostics, fixed?, fixedSource? }`). With `fix: true`, the diagnostics whose fix was written move from `diagnostics` to `fixed` (not counted in the totals); a fixable diagnostic whose fix was deferred because it overlapped another fix stays in `diagnostics`, so a second `--fix` pass applies it.

```ts
// Severity + options overrides on a single run
lint({
  paths: ['.'],
  ruleOverrides: { 'pyreon/no-classname': 'off' },
  ruleOptionsOverrides: {
    'pyreon/no-window-in-ssr': { exemptPaths: ['src/foundation/'] },
  },
})
```

### `lintFile(...)` — the low-level single-file entry

For tooling that owns the file-gathering loop (watchers, editors, custom CI). Takes a parsed-or-to-be-parsed source string, the rule set, a config, and an optional AST cache:

```ts
import { lintFile, allRules, getPreset, AstCache } from '@pyreon/lint'
import type { ConfigDiagnostic } from '@pyreon/lint'

const cache = new AstCache()
const config = getPreset('recommended')
const configSink: ConfigDiagnostic[] = []

// First call parses + caches the AST (FNV-1a hash keyed by source text)
const r1 = lintFile('app.tsx', source, allRules, config, cache, configSink)

// Same source → cache hit, no re-parse
const r2 = lintFile('app.tsx', source, allRules, config, cache, configSink)
```

`lintFile(filePath, sourceText, rules, config, cache?, configDiagnosticsSink?)` returns `LintFileResult`. Pass a `configDiagnosticsSink` array to collect malformed-option diagnostics; without it they print to stderr. Inline suppression comments and option validation are applied inside `lintFile`, so every entry point (CLI, `lint`, watcher, LSP) behaves identically.

### `applyFixes(source, diagnostics)`

Apply every fixable diagnostic to a source string and return the result. Fixes are sorted by position descending and applied end-to-start so earlier offsets stay valid:

```ts
import { applyFixes } from '@pyreon/lint'

const fixed = applyFixes(source, fileResult.diagnostics)
```

(`lint({ fix: true })` and `pyreon-lint --fix` use this internally and write the result back to disk.)

### `getPreset(name)`, `allRules`, `listRules()`

```ts
import { getPreset, allRules, listRules } from '@pyreon/lint'

const config = getPreset('strict')   // resolve a preset to a LintConfig
allRules                              // Rule[] — the full rule set (used by lintFile)
listRules()                           // RuleMeta[] — id, category, severity, fixable, description
```

### `loadConfig` / `loadConfigFromPath`

```ts
import { loadConfig, loadConfigFromPath } from '@pyreon/lint'

const fromCwd = loadConfig(process.cwd())            // walks up for .pyreonlintrc.json / package.json field
const fromFile = loadConfigFromPath('./lint.json')   // load a specific file
```

`loadConfig` returns `LintConfigFile | null`; `loadConfigFromPath` returns the parsed JSON or `null` if missing/invalid.

### `createIgnoreFilter`

```ts
import { createIgnoreFilter } from '@pyreon/lint'

const isIgnored = createIgnoreFilter(process.cwd(), './.customignore')
isIgnored('/abs/path/to/file.ts') // boolean — honors .pyreonlintignore + .gitignore + the custom file
```

### `AstCache`

```ts
import { AstCache } from '@pyreon/lint'

const cache = new AstCache() // FNV-1a hash keyed by source text — share across lintFile calls in watch mode
```

The cache keys parsed ASTs by a hash of the source text, so re-linting an unchanged file (the common case in watch mode and the LSP) skips re-parsing entirely.

### Reporters

```ts
import { formatText, formatJSON, formatCompact } from '@pyreon/lint'

console.log(formatText(result))     // human-readable, colorized when stdout is a TTY
console.log(formatJSON(result))     // machine-readable
console.log(formatCompact(result))  // one line per diagnostic
```

### `isProjectDependency` / file-role utilities

```ts
import { isPathExempt, isProjectDependency, isTestFile } from '@pyreon/lint'

isProjectDependency('/abs/path/to/file.ts', '@pyreon/query') // true if the file's package.json lists it
isTestFile('/abs/src/foo.test.ts')                            // true

// In your own rule: is this file listed in the rule's `exemptPaths` option?
if (isPathExempt(context)) return {}
```

`@pyreon/lint` also re-exports import-analysis helpers used by the rules themselves — `extractImportInfo`, `getLocalName`, `importsName`, `isPyreonImport`, `isPyreonPackage`, and the `LineIndex` offset→line/column mapper — for authors building their own AST tooling on top of the same primitives.

### Watch mode

```ts
import { watchAndLint } from '@pyreon/lint'

watchAndLint({
  paths: ['src/'],
  preset: 'recommended',
  format: 'text', // 'text' | 'json' | 'compact'
})
```

`watchAndLint` uses `fs.watch` (recursive) with a 100ms debounce and the shared `AstCache`, clearing the screen and re-printing on each change. It accepts the same `LintOptions` fields as `lint` plus a required `format`.

## LSP server

`@pyreon/lint` ships a Language Server Protocol server for in-editor diagnostics and **inlay hints** that surface the compiler's reactivity analysis at the cursor:

```bash
pyreon-lint --lsp
```

```ts
import { startLspServer } from '@pyreon/lint'

startLspServer() // speaks JSON-RPC over stdin/stdout
```

The server lints each document with the config that governs its directory — the nearest `.pyreonlintrc.json`, re-read when the file changes — so the editor shows exactly what the CLI reports. A document with no `.pyreonlintrc.json` above it is linted with the preset the client sends as `initializationOptions.preset` (a preset name or a list of them; an unknown name falls back to `recommended`). The VS Code extension sends its `pyreonLint.preset` setting (`recommended`, `strict`, `app`, `lib`, `best-practices`, `readable`, `readable-strict`) that way; a project's own config always wins.

It advertises `codeActionProvider` with a **quick fix** for every auto-fixable finding (plus "fix all of this rule in this file") and a **`source.fixAll.pyreon`** action that applies every non-overlapping fix in the document — the same edits `--fix` makes. Run it on save in VS Code:

```json
// .vscode/settings.json
{
  "editor.codeActionsOnSave": { "source.fixAll.pyreon": "explicit" }
}
```

The server also advertises `textDocumentSync: full` and `inlayHintProvider: true`. On `textDocument/didOpen` / `didChange` it publishes diagnostics; on `textDocument/inlayHint` it renders structural reactivity facts as end-of-span ghost text. When the `PYREON_LPIH_CACHE` environment variable points at a live-program-inlay-hints cache file, the server also overlays **live runtime data** — signal fire counts, effect re-runs — at the source line that created each primitive (`🔥 signal fired N×`). `PYREON_LPIH_PATH_MAP` (format `from1=to1;from2=to2`) remaps host paths to container paths for dev-container / remote setups.

## CI integration

```yaml
# .github/workflows/lint.yml
- name: Pyreon lint
  run: bunx @pyreon/lint --preset strict --quiet
```

`--preset strict` promotes every warning to an error so the job fails on any deviation; `--quiet` keeps the output to errors only. The `--format json` output (`{ files, totalErrors, totalWarnings, totalInfos, configDiagnostics, skipped }`) feeds dashboards and custom gates. For a ratcheted burn-down (counts may only decrease), pair the JSON output with a baseline file.

## API Reference

### Functions

| Export                                     | Signature                                                                                                       | Description                                                              |
| ------------------------------------------ | --------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------ |
| `lint`                                     | `lint(options: LintOptions): LintResult`                                                                        | High-level entry: gather files, apply preset/overrides, lint, count      |
| `lintFile`                                 | `lintFile(filePath, sourceText, rules, config, cache?, configDiagnosticsSink?): LintFileResult`                 | Low-level single-file API with optional AST cache + config-diag sink     |
| `listRules`                                | `listRules(): RuleMeta[]`                                                                                       | Metadata for every rule                                                  |
| `applyFixes`                               | `applyFixes(sourceText: string, diagnostics: Diagnostic[]): string`                                             | Apply all fixable diagnostics to a source string                         |
| `getPreset`                                | `getPreset(name: PresetName): LintConfig`                                                                       | Resolve a preset name to a concrete config                               |
| `loadConfig`                               | `loadConfig(cwd: string): LintConfigFile \| null`                                                               | Walk up from `cwd` for a config file / `package.json` field              |
| `loadConfigFromPath`                       | `loadConfigFromPath(filePath: string): LintConfigFile \| null`                                                  | Load a specific config file                                              |
| `createIgnoreFilter`                       | `createIgnoreFilter(cwd: string, ignorePath?: string): (path: string, isFolder?: boolean) => boolean`                           | Build an ignore predicate from `.pyreonlintignore` + `.gitignore`        |
| `watchAndLint`                             | `watchAndLint(options: LintOptions & { format: string }): void`                                                 | Watch directories and re-lint on change (debounced, cached)              |
| `startLspServer`                           | `startLspServer(): void`                                                                                        | Start the LSP server over stdin/stdout JSON-RPC                          |
| `formatText` / `formatJSON` / `formatCompact` | `(result: LintResult): string`                                                                               | Render results in text / JSON / compact form                            |
| `isProjectDependency`                      | `isProjectDependency(pkg: string, filePath: string): boolean`                                                   | Dep-gating used by opt-in rules                                          |
| `isPathExempt`                             | `isPathExempt(filePath: string, exemptPaths: string[]): boolean`                                                | The `exemptPaths` substring-match helper                                 |
| `isTestFile`                               | `isTestFile(filePath: string): boolean`                                                                         | Classify a path as a test file                                           |
| `extractImportInfo` / `getLocalName` / `importsName` / `isPyreonImport` / `isPyreonPackage` | (import-analysis helpers)                                                     | Building blocks for AST tooling over imports                             |

### Values & classes

| Export       | Type             | Description                                                              |
| ------------ | ---------------- | ----------------------------------------------------------------------- |
| `allRules`   | `Rule[]`         | The full rule set, in registration order                                |
| `AstCache`   | `class`          | FNV-1a hash–keyed parsed-AST cache for repeat runs                      |
| `LineIndex`  | `class`          | Maps byte offsets to `{ line, column }`                                 |

### Types

| Export                                        | Description                                                       |
| --------------------------------------------- | ----------------------------------------------------------------- |
| `LintOptions`                                 | Input to `lint` (`paths` required; preset/fix/quiet/overrides/…)  |
| `LintResult`                                  | `{ files, totalErrors, totalWarnings, totalInfos, configDiagnostics, skipped }` |
| `LintFileResult`                              | `{ filePath, diagnostics, fixed?, fixedSource? }`                 |
| `Diagnostic`                                  | `{ ruleId, severity, message, span, loc, fix? }`                  |
| `ConfigDiagnostic`                            | Config-level diagnostic (malformed rule options)                  |
| `Fix`                                         | `{ span, replacement }`                                           |
| `Severity`                                    | `'error' \| 'warn' \| 'info' \| 'off'`                            |
| `PresetName`                                  | `'recommended' \| 'strict' \| 'app' \| 'lib' \| 'best-practices'` |
| `RuleCategory`                                | The 18 category literals                                          |
| `Rule` / `RuleMeta` / `RuleContext`           | Rule-authoring surface                                            |
| `RuleEntry` / `RuleOptions` / `RuleOptionsSchema` / `OptionType` | Config rule-entry + option shapes              |
| `LintConfig` / `LintConfigFile`               | Resolved config / on-disk config-file shape                       |
| `SourceLocation` / `Span`                     | Position primitives                                               |
| `ImportInfo` / `VisitorCallbacks`             | Import metadata / AST visitor map                                 |

### `RuleMeta` shape

```ts
interface RuleMeta {
  id: string                  // e.g. 'pyreon/no-bare-signal-in-jsx'
  category: RuleCategory
  description: string
  severity: Severity          // default severity
  fixable: boolean
  schema?: RuleOptionsSchema  // declared option shape, validated against user config
  optIn?: boolean             // opt-in best-practice rule (off in standard presets)
}
```

### `Diagnostic` shape

```ts
interface Diagnostic {
  ruleId: string
  severity: Severity
  message: string
  span: { start: number; end: number }
  loc: { line: number; column: number }
  fix?: { span: Span; replacement: string }
}
```
