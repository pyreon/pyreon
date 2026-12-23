# @pyreon/lint

> **Status: Stable.** Covered by the [semver policy](https://pyreon.dev/docs/stability-and-direction).

Pyreon-specific linter — 145 rules across 26 categories, CLI + LSP + programmatic API.

`@pyreon/lint` is a custom linter focused on Pyreon-specific correctness (signals, JSX-as-reactivity, SSR safety, lifecycle, architecture) — complementary to oxlint, not a replacement. Powered by `oxc-parser` for fast AST traversal with an FNV-1a-hashed AST cache for repeat runs. Ships a `pyreon-lint` CLI, a `lint()` programmatic API, a `--lsp` LSP server for IDE inlay hints + diagnostics, and `.pyreonlintrc.json` config files with per-rule options. Opt-in best-practice rules (frontend a11y/CLS, library-scoped query/rx/i18n/storage/form/router) auto-gate on the project's `package.json` deps — a project that doesn't use `@pyreon/query` never sees query rules.

## Install

```bash
bun add -D @pyreon/lint
```

## CLI

```bash
pyreon-lint                              # lint current dir, recommended preset
pyreon-lint src/ components/             # specific paths
pyreon-lint --preset strict src/         # strict — warns promoted to errors
pyreon-lint --preset best-practices      # enable every opt-in best-practice rule
pyreon-lint --fix src/                   # auto-fix fixable issues
pyreon-lint --format json src/           # JSON output (text | json | compact | gha)
pyreon-lint --format gha src/            # GitHub Actions annotations, one per diagnostic
pyreon-lint --quiet src/                 # errors only
pyreon-lint --watch src/                 # watch + re-lint on change (100 ms debounce)
pyreon-lint --rule pyreon/no-map-in-jsx=off src/
pyreon-lint --rule-options pyreon/no-window-in-ssr='{"exemptPaths":["src/foundation/"]}'
pyreon-lint --config ./.pyreonlintrc.json
pyreon-lint --ignore ./.pyreonlintignore
pyreon-lint --list                       # list every rule with severity + category
pyreon-lint --lsp                        # start LSP server (stdin/stdout JSON-RPC)
```

Inline suppression — both prefixes are supported:

```ts
// pyreon-lint-ignore pyreon/no-window-in-ssr
window.location.href = '/login'

// pyreon-lint-disable-next-line pyreon/no-window-in-ssr
window.location.href = '/login'
```

Omitting the rule id suppresses every rule on the next line.

## Presets

| Preset           | What it does                                                                       |
| ---------------- | ---------------------------------------------------------------------------------- |
| `recommended`    | Default — every non-opt-in rule at its declared severity                           |
| `strict`         | `recommended` + warnings promoted to errors                                        |
| `app`            | `recommended` minus library-only rules (cross-layer / circular-import / …)         |
| `lib`            | `strict` + architecture rules + `require-browser-smoke-test` for browser packages  |
| `best-practices` | `recommended` + every opt-in best-practice rule enabled                            |

## Config file

`.pyreonlintrc.json` (or the `"pyreonlint"` field in `package.json`):

```json
{
  "$schema": "./node_modules/@pyreon/lint/schema/pyreonlintrc.schema.json",
  "preset": "recommended",
  "rules": {
    "pyreon/no-window-in-ssr": ["error", { "exemptPaths": ["src/foundation/"] }],
    "pyreon/require-img-alt": "warn",
    "pyreon/no-map-in-jsx": "off"
  }
}
```

ESLint-style tuple form: `[severity, options]`. Rules declare their option shape in `meta.schema`; invalid options disable the rule and emit a `LintResult.configDiagnostics` error.

## Skipped folders

The linter skips `node_modules`, folders that start with a dot, what `.gitignore` and `.pyreonlintignore` in the working directory name, and build output: a `lib` or `dist` folder beside a `src` folder or the `package.json` of a package. Any other `lib` or `dist` folder, like `src/lib/`, is linted. A `package.json` that only sets how Node loads a folder, like `{ "type": "module" }` in `src/`, is not one of a package. When a skipped `lib` or `dist` folder has code in it and git does not ignore it, the run names it: if it is your own code, pass the folder as a path, `pyreon-lint . lib`.

## Rule categories (19)

| Category        | Count | Notes                                                                      |
| --------------- | ----- | -------------------------------------------------------------------------- |
| `reactivity`    | 15    | Signal misuse, peek-in-tracked, guard-only-signal-reads-in-effect, …       |
| `jsx`           | 11    | `class` over `className`, `<For by>` keying, no-props-destructure, …       |
| `lifecycle`     | 6     | onMount cleanup, mount-in-effect, init-fn idempotency                      |
| `performance`   | 6     | Eager heavy imports, large `<For>` without `by`, heavy-import-in-handler   |
| `ssr`           | 5     | `no-window-in-ssr`, `no-private-env-in-client`, `prefer-request-context`   |
| `architecture`  | 11    | `no-process-dev-gate` (auto-fix), no-circular / no-cross-layer / …         |
| `store`         | 3     | Provider scope, mutation, duplicate ids                                    |
| `form`          | 5     | `no-unregistered-field`, `no-submit-without-validation`, …                 |
| `styling`       | 5     | `prefer-cx`, `no-signal-read-in-attrs-callback` (rocketstyle-gated), …     |
| `hooks`         | 3     | No raw `addEventListener` / `localStorage` / `setInterval` in hook bodies  |
| `accessibility` | 3     | Toast / Dialog / Overlay ARIA                                              |
| `router`        | 5     | Imperative navigate in render, href navigation, prefer `useIsActive`       |
| `ssg`           | 3     | Revalidate-not-pure-literal, missing-getStaticPaths, invalid-loader-export |
| `frontend`      | 12    | **opt-in** — a11y/CLS: img-alt, dimensions, no-positive-tabindex, …        |
| `query`         | 2     | **opt-in** — `query-options-as-function` (auto-fix), signal-forwarding     |
| `rx`            | 1     | **opt-in** — `rx-prefer-pipe`                                              |
| `i18n`          | 1     | **opt-in** — `i18n-prefer-trans-for-rich-jsx`                              |
| `storage`       | 1     | **opt-in** — `no-storage-write-as-call` (auto-fix)                         |
| `http`          | 2     | **opt-in** — unencoded path interpolation, untimed raw fetch               |

The five **opt-in** categories + the `form/no-signal-in-form-initial-values` + `router/prefer-typed-search-params` rules default `off` in `recommended` / `strict` / `app` / `lib`. The `best-practices` preset enables them wholesale; library-scoped ones (`query`, `rx`, `i18n`, `storage`, `frontend/prefer-zero-image`) auto-gate on `package.json` deps via `isProjectDependency` so a project never sees rules for libraries it doesn't use.

## Programmatic API

```ts
import {
  lint,
  lintFile,
  listRules,
  applyFixes,
  loadConfig,
  getPreset,
  AstCache,
  watchAndLint,
  startLspServer,
  allRules,
  type LintResult,
  type Diagnostic,
  type Rule,
} from '@pyreon/lint'

// Lint files
const result: LintResult = lint({
  paths: ['src/'],
  preset: 'recommended',
  fix: false,
  quiet: false,
})
console.log(`${result.totalErrors} errors, ${result.totalWarnings} warnings`)
for (const d of result.configDiagnostics) console.log(d.ruleId, d.message)

// Lint a single source string (no filesystem)
const fileResult = lintFile('app.tsx', source, allRules, getPreset('recommended'))

// Apply auto-fixes to a source string
const fixed = applyFixes(source, fileResult.diagnostics)

// List every rule (metadata, severity, category, fixable, opt-in)
for (const rule of listRules()) console.log(rule.id, rule.severity, rule.category)
```

Watch mode:

```ts
import { watchAndLint } from '@pyreon/lint'

// Prints the results and prints them again after each change, until the process ends.
watchAndLint({ paths: ['src/'], preset: 'recommended', format: 'text' })
```

LSP (also reachable via `pyreon-lint --lsp`):

```ts
import { startLspServer } from '@pyreon/lint'
startLspServer()   // stdin/stdout JSON-RPC; publishes diagnostics + inlay hints
```

Each document is linted with its nearest `.pyreonlintrc.json`. A document with no `.pyreonlintrc.json` above it is linted with the preset the client sends as `initializationOptions.preset` (a preset name or a list of them; an unknown name falls back to `recommended`). The VS Code extension sends its `pyreonLint.preset` setting (`recommended`, `strict`, `app`, `lib`, `best-practices`, `readable`, `readable-strict`) that way; a project's own config always wins.

## CLI subpath

`@pyreon/lint/cli` is the entry of the `pyreon-lint` command. It is internal and has no type declarations. In your own scripts, call `lint()` and one of the reporters: `formatText`, `formatJSON` or `formatCompact`.

## CLI colors

The text output (and `--list`, `--why-off`, `--init`) uses the shared Pyreon terminal theme, the same one as `pyreon doctor` and `zero build`: severity as a word in its colour (`error`, `warning`, `info`), the verdict last with counts, files and elapsed time. Colour is truecolor when the terminal says so (`COLORTERM=truecolor`), the nearest xterm-256 colours on a 256-colour terminal (`TERM=xterm-256color`, `FORCE_COLOR=2`), 16 colours otherwise, and plain under `NO_COLOR`, `TERM=dumb` or a pipe. `PYREON_CLI_THEME=light|dark` (or `COLORFGBG`) picks the light- or dark-background palette. Lines wrap at the window width, at most 100 columns, and a path is never cut. `--format json|compact|gha` are machine formats and never coloured.

## Gotchas

- **Opt-in rules are off by default.** Use `--preset best-practices` (or enable per-rule in config) to surface frontend a11y / library-usage rules.
- **Library-scoped rules auto-gate** on `package.json` deps — adding `@pyreon/query` to your deps will start surfacing `pyreon/query-options-as-function` if the rule is enabled.
- **The `pyreon-lint` binary is published**; the `lint()` programmatic API is the stable surface for CI integrations.
- **AST cache is in-process only** — `lint()` re-parses files on every call across processes. Use `--watch` to amortize.

## Documentation

Full docs: [pyreon.dev/docs/lint](https://pyreon.dev/docs/lint) (or `docs/src/content/docs/lint.md` in this repo).

## License

MIT
