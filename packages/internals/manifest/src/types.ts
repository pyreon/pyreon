/**
 * SemVer string literal — `MAJOR.MINOR.PATCH`. Template-literal type that
 * catches common typos like `'1'`, `'0..1.0'`, or `'v1.0.0'` at compile
 * time. Does not validate ranges (any number is accepted) or the full
 * semver spec (prerelease / build metadata). For manifest usage that's
 * acceptable — the generator only needs a parseable version string.
 */
export type SemVer = `${number}.${number}.${number}`

/**
 * A `since` value: a released `MAJOR.MINOR.PATCH`, or `'next'` for an API
 * that has not shipped yet.
 *
 * Write `'next'` when you add or deprecate an API. The release you are
 * working towards is not known until the changesets Version PR computes it
 * (other open changes may carry a `minor`), so a hand-written number is a
 * guess. The generated docs render `'next'` as "the next release", and
 * `version-packages` (`scripts/manifest-since.ts --rewrite`) replaces it in
 * the manifests with the version being cut, so the Version PR and the
 * published docs carry the real number. `scripts/check-manifest-since.ts`
 * rejects any other value that is not a release of the package.
 */
export type SinceVersion = SemVer | 'next'

/**
 * Classification of an exported symbol. Controls formatting in
 * generated surfaces (e.g. hooks group into a "Hooks" section in
 * llms-full; types list separately; components get JSX-call examples).
 *
 * - `function` — named or arrow function. `signature` is a TS call
 *   signature: `(x: T) => U`.
 * - `hook` — function whose name begins with `use`. Same `signature`
 *   form as function; groups separately in docs.
 * - `component` — JSX-callable function returning `VNodeChild`.
 *   `signature` is typically `ComponentFn<Props>`.
 * - `type` — interface / type alias / class type export. `signature`
 *   is the type's canonical form (first-line representation for long
 *   types).
 * - `class` — exported class. `signature` is the constructor signature.
 * - `constant` — named value export (e.g. a `Symbol`, a readonly
 *   tuple). `signature` gives the TYPE of the constant, not a value
 *   literal: `readonly [1, 2, 3]` or `unique symbol`.
 */
export type ApiKind = 'function' | 'hook' | 'component' | 'type' | 'class' | 'constant'

/**
 * Shape of a single public API entry (function, hook, component, type,
 * class, or constant). One entry per exported symbol. Drives generated
 * signatures in `llms-full.txt`, the MCP `api-reference.generated.ts`,
 * and per-package docs pages (`docs/src/content/docs/<pkg>.md`).
 *
 * ## Overload handling
 * A TypeScript function with multiple overload signatures gets ONE
 * `ApiEntry`. Its `signature` shows the user-facing primary form
 * (usually the most permissive). Document the alternative overloads in
 * the `summary` or, if they're footgun-prone, in `mistakes`. Rationale:
 * tools like MCP and docs want one entry per named symbol; separating
 * overloads fragments search and confuses consumers.
 */
/**
 * A single parameter of a `function` / `hook` / `component` / `class`
 * API entry. Feeds the "Parameters" table on the generated reference page.
 */
export interface ApiParam {
  /** Parameter name as it appears in the signature (`initialValue`, `options`). */
  name: string
  /** TypeScript type — MUST match the corresponding type in `signature`. */
  type: string
  /** What the parameter is for + any default. One sentence. */
  description: string
  /** Optional parameter (has `?` or a default in the signature). */
  optional?: boolean
}

export interface ApiEntry {
  /** Exported symbol name — `createFlow`, `useFlow`, `FlowInstance`. */
  name: string
  /**
   * Classification. See `ApiKind` for the semantics of each value.
   * Controls formatting in generated surfaces.
   */
  kind: ApiKind
  /**
   * One-line TypeScript signature — no body, no multi-line. The
   * generator inlines this verbatim inside a code fence.
   *
   * For `function` / `hook` / `component` / `class`: a TS call or
   * constructor signature.
   * For `type`: the first-line canonical form (`interface X { ... }`
   * or `type X = ...`).
   * For `constant`: the TYPE of the value (`readonly number[]`,
   * `unique symbol`), not a value literal.
   *
   * This field is hand-maintained and can drift from the real TS type.
   * Convention for high-churn APIs: add `// @check <symbol>` as a
   * sibling comment in the source file pointing to the canonical
   * definition so reviewers can spot a stale signature in diff. A
   * future lint rule may extract the signature via ts-morph and assert
   * equivalence; out of scope today.
   *
   * INVARIANT (convention, not enforced): ≤200 chars, single line, no
   * trailing whitespace. Longer types should be split into a `type`
   * entry referenced by the main entry.
   */
  signature: string
  /**
   * 1-3 sentence description. Feeds the `notes` field in MCP
   * api-reference and the lede of each generated llms-full entry.
   *
   * INVARIANT (convention, not enforced): ≤400 chars.
   */
  summary: string
  /**
   * Compact code example. Must compile against the real package types.
   * T2.2 (code-example typecheck harness) enforces this on CI; until
   * that ships, authors verify by hand.
   *
   * INVARIANT (convention, not enforced): 5-15 lines. Longer examples
   * belong in the package's docs guide, not the manifest.
   */
  example: string
  /**
   * Common mistakes callers make with this API. Feeds the MCP
   * `validate` tool's Pyreon-specific rules (T2.5.2) and the
   * "Mistakes" section on the generated docs/ page.
   */
  mistakes?: string[]
  /**
   * Related symbols — may reference symbols from this package or
   * another (`createRouter`, `@pyreon/router`). The generator emits
   * cross-references and a future validator resolves them.
   */
  seeAlso?: string[]
  /**
   * Structured parameter list for `function` / `hook` / `component` /
   * `class` entries — rendered as a "Parameters" table on the generated
   * reference page (Next.js-style). OPTIONAL: entries without it render
   * the `signature` fence alone, exactly as before.
   *
   * INVARIANT (convention): each param's `name` + `type` MUST match the
   * corresponding parameter in `signature` — `signature` stays the single
   * canonical one-liner; `params` is its tabular, described form. The
   * `description` is the value-add a type alone can't convey.
   */
  params?: ApiParam[]
  /**
   * Structured return description — rendered as a "Returns" row beneath
   * the parameters table. `type` MUST match the `signature`'s return
   * type. OPTIONAL, like `params`.
   */
  returns?: { type: string; description: string }
  /**
   * API maturity. `'stable'` (default) is included everywhere.
   * `'experimental'` is included in llms-full with a badge, omitted
   * from llms.txt one-liners. `'deprecated'` is surfaced prominently —
   * see the `deprecated` field for metadata.
   */
  stability?: 'stable' | 'experimental' | 'deprecated'
  /**
   * Version the API first shipped in, rendered as "Added in vX.Y.Z" in
   * the generated docs. Omit for APIs that predate version tracking.
   * Write `'next'` for an API that has not shipped yet (see
   * {@link SinceVersion}); never guess the upcoming number.
   */
  since?: SinceVersion
  /**
   * Deprecation metadata — only meaningful when `stability` is
   * `'deprecated'`. Generator emits a deprecation banner in docs and a
   * `@deprecated` JSDoc hint in MCP output.
   */
  deprecated?: {
    /** Version the API was marked deprecated; `'next'` when that is not released yet. */
    since: SinceVersion
    /** Replacement symbol or pattern — string that goes into user-facing prose. */
    replacement?: string
    /** Planned removal version. Omit if not yet decided. */
    removeIn?: SemVer
  }
}

/**
 * A package-level gotcha. Accepts either a bare string (rendered as a
 * generic `> **Note**: <text>` blockquote) or an object with an
 * explicit `label` that becomes the blockquote heading (`> **<label>**:
 * <note>`). The labeled form preserves specificity for gotchas that
 * warrant their own heading — e.g. "Peer dep", "JSX generics",
 * "Migration v1→v2" — matching the hand-written `llms-full.txt` style.
 */
export type Gotcha = string | { label: string; note: string }

/**
 * Shape of a single package's manifest. One manifest per package,
 * placed at `packages/<category>/<pkg>/src/manifest.ts` — inside the
 * package's `rootDir` so tsc type-checks it alongside the rest of
 * the source. Consumed by `scripts/gen-docs.ts` to produce `llms.txt`,
 * `llms-full.txt`, the MCP api-reference, and the docs-site reference
 * pages.
 *
 * **Source-of-truth boundary** (decided 9/10 pass):
 * - Structured fields (`signature`, `example`, `mistakes`) — the
 *   manifest is authoritative. Do NOT duplicate them in JSDoc on the
 *   source symbol.
 * - Free-form prose and TSDoc directives (`@deprecated`, `@internal`,
 *   `@see`) — JSDoc on the source symbol remains authoritative. These
 *   do not appear in generated docs and are not tracked by the manifest.
 * - When an entry is marked `deprecated` here, the source symbol
 *   should also carry a `@deprecated` JSDoc tag so IDE quick-info
 *   picks it up. The two are independent surfaces; reviewer checks
 *   they agree.
 *
 * **Ordering of `api[]`** is author-controlled. The generator preserves
 * insertion order across every surface. Convention: public entry points
 * first (typically `createX`/`useX`), then supporting types, then
 * advanced or rare APIs.
 */
/** The three multiplatform tiers a package can declare. */
export type MultiplatformTier = 'shared' | 'service-backend' | 'web-only'

/**
 * A package's declared multiplatform contract. See
 * `PackageManifest.multiplatform` for the tier definitions and the gate
 * that enforces presence. A DISCRIMINATED union so the type system itself
 * enforces the load-bearing rule: `'web-only'` REQUIRES a rationale —
 * "why can this never lower, and what is the native consumption story
 * (WebView bridge / `<Web>` branch / none)?" is the sentence that keeps
 * the tier honest. The other tiers take an optional rationale (naming
 * the native runtime port or the PMTC frontend is encouraged).
 *
 * `nativeFrontend` exists because the three-value tier vocabulary cannot
 * express PARTIAL crossing, and that gap shipped a real bug twice. A
 * package like `@pyreon/toast` is web-only in the large (the rich
 * `toast.promise` / options / animation surface never lowers) while its
 * CORE does lower to a native runtime. Declaring the tier alone forced a
 * choice between two wrong answers, and the compiler's blanket
 * "this package is WEB-ONLY" warning — derived from the tier — would then
 * tell users a working API is unusable.
 *
 * Set it to a short phrase naming WHAT crosses and to which runtime
 * (`'PyreonToast — the imperative toast(...) calls and <Toaster />'`).
 * Its PRESENCE is load-bearing, not just documentation: it removes the
 * package from the generated `WEB_ONLY_PACKAGES` set in the native
 * compiler. Leave it unset when nothing at all lowers.
 */
export type MultiplatformStory =
  | { tier: 'shared' | 'service-backend'; rationale?: string }
  | { tier: 'web-only'; rationale: string; nativeFrontend?: string }

export interface PackageManifest {
  /** Package name including scope — `@pyreon/flow`. */
  name: string
  /**
   * One-line tagline — ≤120 chars. Appears in `llms.txt`.
   */
  tagline: string
  /**
   * Longer paragraph — 2-5 sentences. Appears in the `llms-full.txt`
   * per-package section header and the docs page lede.
   */
  description: string
  /**
   * Runtime category. Drives whether browser smoke tests are required
   * by the `pyreon/require-browser-smoke-test` lint rule and whether
   * `typeof process` is an acceptable dev-gate pattern.
   *
   * **Source of truth**: `.agents/rules/test-environment-parity.md`
   * owns the category definitions and the canonical per-package
   * assignments; the rule file's machine-readable list is at
   * `.agents/rules/browser-packages.json`. This literal union must
   * stay aligned with those. If a new category is added to the rule
   * file (e.g. `'worker'`), widen this union in the same PR.
   */
  category: 'browser' | 'server' | 'universal'
  /**
   * The package's MULTIPLATFORM story — does one shared `.tsx` source
   * using this package build for web AND iOS/Android through PMTC?
   *
   * This is a declared CONTRACT, not documentation: the
   * `check-multiplatform-tier` gate (validate-fast family) fails any
   * manifest without it, so a new package cannot silently default to
   * web-only while the ecosystem advertises "one code, three targets".
   * The per-package assignments transcribe the classification
   * `docs/multiplatform.md` + `multiplatform-libraries.md` maintain in
   * prose; those docs stay the narrative source, this field is the
   * machine-readable half the gate and generators read.
   *
   * - `'shared'` — the authoring surface compiles/lowers as-is on every
   *   target (PMTC recognises it, or it is pure logic with no platform
   *   edge). Examples: `@pyreon/reactivity`, `@pyreon/primitives`.
   * - `'service-backend'` — one API, per-target runtime backends
   *   (web impl + a Swift/Kotlin port PMTC binds to). Examples:
   *   `@pyreon/router`, `@pyreon/storage`, `@pyreon/form`.
   * - `'web-only'` — architecturally coupled to the web platform
   *   (DOM/canvas/vendor engine/CSS-in-JS). `rationale` is REQUIRED for
   *   this tier — "why can this never lower?" is the load-bearing
   *   sentence, and the WebView bridge / `<Web>` escape hatches are the
   *   consumption story on native.
   */
  multiplatform: MultiplatformStory
  /**
   * Peer dependencies the package quietly requires but doesn't list
   * in its own `package.json` — typically `@pyreon/runtime-dom` for
   * packages whose JSX emits `_tpl()` / `_bind()` calls.
   */
  peerDeps?: string[]
  /**
   * 3-8 high-level feature bullets. One line each, no trailing
   * punctuation. Drives the `llms-full.txt` per-package section.
   */
  features: string[]
  /**
   * Exhaustive public API surface. Authors include every symbol
   * exported from `src/index.ts` that third-party code may legitimately
   * reference — functions, hooks, components, types, classes, and
   * semantic constants. Symbols prefixed with `_` are treated as
   * internal and MAY be omitted.
   */
  api: ApiEntry[]
  /**
   * Package-level gotchas not tied to a single API — migration notes,
   * runtime surprises, cross-package interactions. Feeds the MCP
   * `diagnose` tool (T2.5.5).
   *
   * Entries accept two forms (see `Gotcha` type):
   *
   *   - bare `string` — rendered as `> **Note**: <text>`
   *   - `{ label, note }` — rendered as `> **<label>**: <note>`
   *
   * Per-API mistakes go on the `mistakes` field of the individual
   * `ApiEntry` instead.
   */
  gotchas?: Gotcha[]
  /**
   * Optional narrative code block for the `llms-full.txt` per-package
   * section. When set, the generator emits this verbatim inside a
   * TypeScript code fence instead of composing individual `api[]`
   * examples. Use for packages whose idiomatic usage is best shown
   * as one end-to-end example rather than disjoint API snippets
   * (e.g. `@pyreon/flow` — create flow + add node + layout + render).
   *
   * Omit for packages whose API entries' individual `example` fields
   * compose into a natural whole; the generator will concatenate
   * them with headers.
   */
  longExample?: string
  /**
   * Optional short title for the `llms-full.txt` section header
   * (`## @pyreon/<name> — <title>`). Defaults to the `tagline` when
   * omitted, but existing sections use short, punchy titles
   * ("Flow Diagrams", "State Management") that the long tagline
   * wouldn't match. Keep ≤40 chars to match existing convention.
   */
  title?: string
  /**
   * Package version the manifest was last audited against: a release
   * of this package (`scripts/check-manifest-since.ts`), or `'next'`.
   */
  since?: SinceVersion
}
