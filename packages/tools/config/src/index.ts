/**
 * `pyreon.config.ts` — ONE config file for the whole ecosystem.
 *
 * ── The problem ───────────────────────────────────────────────────────────
 *
 * Every tool grew its own file: `atlas.config.ts`, `.pyreonlintrc.json`, a
 * `zero()` call in `vite.config.ts`, options passed to `loom`. Each is small
 * and defensible on its own; together they are four places to look, four
 * formats to remember, and four things to keep in sync when a project moves a
 * directory. A single config with a key per package is one place to look and
 * one thing to type — and the tool that reads a key is the tool that owns its
 * meaning, so nothing becomes a god object.
 *
 * ```ts
 * import { defineConfig } from '@pyreon/config'
 *
 * export default defineConfig({
 *   atlas: {
 *     title: 'Acme Design System',
 *     projects: [{ name: 'Core', dir: 'packages/core/src' }],
 *   },
 * })
 * ```
 *
 * ── Why the type has few keys ─────────────────────────────────────────────
 *
 * A key appears here ONLY when a package actually reads it. A config surface
 * that advertises options nothing consumes is the typed-but-unimplemented
 * class this repo runs a CI gate against (`audit-types`): it typechecks, it
 * autocompletes, and it silently does nothing — which is worse than not
 * offering it, because the user has no way to tell.
 *
 * So this grows as packages are wired, one at a time, each in the change that
 * makes it real. `unknownKeys` below is how a project can still carry config
 * for a tool that has not landed yet without losing type safety on the rest.
 */

/**
 * Loom's configuration — see `@pyreon/loom`'s README for the field docs.
 *
 * Every key here has a reader in `@pyreon/loom`; the root `package.json`'s
 * `loom` key remains supported and WINS per-key, matching how atlas lets
 * `atlas.config.*` beat this file. A project that has both has almost
 * certainly just started migrating, and having the general file silently
 * override the specific one mid-migration is the worst possible ordering.
 */
export interface LoomSection {
  /**
   * Package-relative globs that are NOT shipping source — build-time codegen,
   * manifest files, generators. Segment-wise: `*` within one segment, `**` any
   * depth. A declared path still counts as USED; it stops counting as SHIPPED.
   */
  devPaths?: string[];
  /**
   * Suppressions. `reason` is mandatory — an unexplained suppression is a lie
   * waiting to age — and a match is downgraded to `info` with the reason
   * attached rather than dropped, so the report still shows what was waved
   * through.
   */
  ignore?: { pkg?: string; dep?: string; code?: string; reason: string }[];
  /** Exit non-zero on warnings too, without passing `--strict` at every call site. */
  strict?: boolean;
  /**
   * Per-code severity overrides, keyed by issue code (`unused-dep`,
   * `version-drift`, …). The escape hatch for adopting loom on an existing
   * repo: raise a code to `error` once it is clean, or lower one to `info`
   * while it is being burned down — the ratchet this repo already runs its
   * lint backlogs on. An unknown code is a loud error, not a silent no-op.
   */
  severity?: Record<string, "error" | "warning" | "info">;
}

/**
 * What the `wrapper` of Atlas and the `wrap` of an extension get. All optional:
 * `atlas scan` passes `children` only. See `@pyreon/atlas`'s `AtlasWrapperProps`.
 */
export interface AtlasSectionWrapperProps {
  children?: unknown;
  mode?: () => "light" | "dark";
  dark?: () => boolean;
  brand?: () => { id: string; name: string; accent: string };
}

/** A scenario that is written by hand — see `@pyreon/atlas`'s `AuthoredScenario`. */
export interface AtlasSectionScenario {
  name: string;
  args?: Record<string, unknown>;
  play?: (ctx: {
    root: Element;
    step(name: string, run: () => void | Promise<void>): Promise<void>;
  }) => void | Promise<void>;
}

/**
 * Atlas's configuration — see `@pyreon/atlas`'s `atlas.config.*` for the field docs.
 *
 * A copy, because this package has no dependencies. `config-section-parity.test.ts`
 * in `@pyreon/atlas` fails the typecheck when the two have different fields.
 */
export interface AtlasSection {
  /** The name of the site. */
  title?: string;
  /** Wraps every scenario: theme, router, i18n, a query client. */
  wrapper?: (props: AtlasSectionWrapperProps) => unknown;
  /** The theme that the dimensions of rocketstyle components are read with. */
  theme?: unknown;
  /** What the pickers of the workbench offer. */
  presets?: {
    viewports?: readonly { id: string; label: string; width: number | null }[];
    backgrounds?: readonly { id: string; label: string; color?: string }[];
    locales?: readonly { id: string; label: string; dir?: "ltr" | "rtl" }[];
    roles?: readonly {
      id: string;
      label: string;
      hint?: string;
      verbs?: readonly string[];
      grants?: readonly string[];
      defaultGrant?: boolean;
    }[];
  };
  /** Scenarios that are written by hand, by component name. */
  scenarios?: Record<string, readonly AtlasSectionScenario[]>;
  /** One scenario per value of a dimension (`axes`, the default), or every combination (`full`). */
  matrix?: "axes" | "full";
  /** Parts of paths to skip, added to the defaults. */
  ignore?: readonly string[];
  /** Components that render nothing outside a browser, by name. */
  browserOnly?: readonly string[];
  /** Components that are parts of another: `{ TabPanel: "Tabs" }`. */
  parts?: Record<string, string>;
  /** Title, group, order and summary of a component, by its name. */
  pages?: Record<
    string,
    { title?: string; group?: string; order?: number; summary?: string }
  >;
  /** Several packages in one site. */
  projects?: readonly { name: string; dir: string }[];
  /** Module aliases that the Vite config of the project does not have. */
  alias?:
    | Record<string, string>
    | readonly { find: string | RegExp; replacement: string }[];
  /** Layers around every scenario, and work to do once at the start. */
  extensions?: readonly {
    name: string;
    wrap?: (props: AtlasSectionWrapperProps) => unknown;
    setup?: () => void | (() => void);
  }[];
  /** Where components may send requests while they are verified: origins, `"self"`, or `true` for everywhere. */
  allowRequests?: boolean | readonly string[];
}

/**
 * Lathe's configuration — see `@pyreon/lathe`'s `LatheSection` for field docs.
 *
 * Kept structurally identical to the package's own type rather than imported:
 * `@pyreon/config` must stay dependency-free so every tool can read it without
 * pulling the others in. "Identical" is ENFORCED, not hoped for:
 * `@pyreon/lathe`'s `config-section-parity` test fails the typecheck when the
 * two diverge in either direction. It had drifted before that test existed --
 * `client` and `validator` were missing here, and `plugins` was `string[]`, so
 * a typo such as `'querys'` typechecked and failed only at run time.
 *
 * Relative paths (`input`, `output`) resolve against the directory of the
 * config FILE, not the shell's working directory, so `lathe` behaves the same
 * from any subdirectory of the project.
 */
export interface LatheSection {
  /**
   * Several specs in one run, each with its own output and target.
   *
   * When present, the top-level `input`/`output` are ignored; fields a project
   * omits fall back to the top-level value, so shared settings are written once.
   */
  projects?: readonly LatheProjectSection[];
  /** Path to the OpenAPI 3.x document (`.json`, `.yaml`, `.yml`), relative to the config file. */
  input?: string;
  /** Output directory, relative to the config file. Default `./src/gen`. */
  output?: string;
  /** Where `lathe pull` fetches the spec from — an http(s) URL, written to `input`. */
  source?: string;
  /**
   * `web` emits the idiomatic multi-file layout; `multiplatform` ALSO emits
   * one self-contained module per tag, shaped for the native compiler, and
   * verifies that those modules actually lower.
   */
  target?: "web" | "multiplatform";
  /**
   * Emitters to run — built-in names and plugins made with `@pyreon/lathe`'s
   * `definePlugin`. Default `['schemas', 'client', 'queries']`.
   */
  plugins?: readonly (LathePluginName | LathePluginObject)[];
  /** The generated client's HTTP runtime. Only `pyreon` reaches native. Default `pyreon`. */
  client?: "pyreon" | "fetch" | "axios" | "ky";
  /** The generated schemas' library. Default `pyreon` (`@pyreon/validate`). */
  validator?: "pyreon" | "zod";
  /** Overrides the spec's `servers[0].url` — must be literal to reach native. */
  baseUrl?: string;
  /**
   * Declared pagination per generated operation name — emits `use<Op>Infinite`
   * hooks. See `@pyreon/lathe`'s `PaginationConfig`.
   */
  pagination?: Readonly<Record<string, LathePaginationConfig>>;
  /**
   * Streaming responses per generated operation name — emits `<op>Stream` and
   * `use<Op>Stream`. See `@pyreon/lathe`'s `StreamConfig`.
   */
  streams?: Readonly<
    Record<
      string,
      { format?: "sse" | "ndjson"; event?: string; data?: "json" | "text" }
    >
  >;
  /**
   * Per-operation settings keyed by endpoint name or `operationId`: `hook`
   * (a name, or `false` for none), `responseValidation`, `pagination`.
   */
  operations?: Readonly<Record<string, LatheOperationSettings>>;
  /** Generate a subset: `include` / `exclude` operation matchers; `models: 'all'` keeps unreached models. */
  filters?: LatheFilters;
  /** RFC 6902 `add` / `replace` / `remove` corrections applied to the spec before it is read. */
  patches?: readonly LatheSpecPatch[];
  /** Rename generated operations, models, files and hooks. */
  naming?: LatheNaming;
  /** Format each generated source file before it is written and before `check` compares. */
  format?: (code: string, path: string) => string | Promise<string>;
  /** Exit non-zero when a generated native module does not lower. */
  strictNative?: boolean;
  /**
   * What the generated web client does with a response that does not match
   * its schema: `strict` (default) rejects, `warn` logs and passes the raw
   * body through, `off` skips validation.
   */
  responseValidation?: 'strict' | 'warn' | 'off'
  /**
   * How `format: int64` is generated: `number` (default) — `JSON.parse` rounds
   * values past 2^53 - 1 — or `bigint`, where the client decodes JSON
   * losslessly and the field is a `bigint` (web only).
   */
  int64?: 'number' | 'bigint'
  /**
   * What `generate` does with a `$ref` into a REMOTE document: `off` (default)
   * reports it and stays offline; `fetch` downloads it with `lathe pull`'s
   * rules (ETag cache, credentials per origin, a failed fetch fails the run).
   */
  remoteRefs?: 'off' | 'fetch'
  /** Headers for `remoteRefs: 'fetch'`, keyed by origin — each set goes to that origin only. */
  remoteHeaders?: Readonly<Record<string, Readonly<Record<string, string>>>>
  /** The directory every local `$ref` target must lie in (default: the spec's own directory). */
  refRoot?: string
  /** Other origins a remote document's `$ref` may reach (default: its own origin only; `'*'` = any public origin). */
  refOrigins?: readonly string[]
  /**
   * Options for the `swift` / `kotlin` plugins (plain `Codable` structs and
   * `@Serializable` data classes): the Kotlin `package` (default `api`) and the
   * Swift access level (default `internal`).
   */
  nativeModels?: { kotlinPackage?: string; swiftAccess?: "internal" | "public" }
  /**
   * The credential the generated native modules send (`target: 'multiplatform'`):
   * `bearer: { from, store, token }` names a `@pyreon/store` store whose token
   * signal every native request sends as `Authorization: Bearer <token>`.
   */
  nativeAuth?: {
    bearer: {
      /**
       * The app module that exports the store, as a path relative to the project
       * root (`'./src/auth'`). A package or tsconfig-alias specifier is refused:
       * Lathe compiles that file with the native modules to verify them, and it
       * cannot locate the file from one.
       */
      from: string
      /** The hook `defineStore` returned (`useAuth`). */
      store: string
      /** The store's token signal (`token`). */
      token: string
    }
  }
}

/** One entry of {@link LatheSection.projects}. */
export interface LatheProjectSection extends Omit<LatheSection, "projects"> {
  /** Identifies the project in the report and in errors. */
  name: string;
  /** Required per project — there is no single top-level spec to fall back on. */
  input: string;
}

/** One operation's pagination declaration — see `@pyreon/lathe`'s `PaginationConfig`. */
export type LathePaginationConfig =
  | { kind: "cursor"; param: string; next: string; hasMore?: string }
  | {
      kind: "lastItem";
      param: string;
      items?: string;
      field: string;
      hasMore?: string;
    }
  | {
      kind: "offset" | "page";
      param: string;
      items?: string;
      hasMore?: string;
      initial?: number;
    };

/**
 * A third-party Lathe plugin, as the config holds it. Its hooks' parameters
 * are typed by `@pyreon/lathe` (`definePlugin`); this dependency-free copy
 * only needs to ACCEPT one, which `never` parameters do for any hook.
 */
export interface LathePluginObject {
  readonly name: string;
  readonly requires?: readonly LathePluginName[] | undefined;
  setup?(ctx: never): void;
  transformDocument?(doc: never, ctx: never): unknown;
  emit?(ctx: never): unknown;
}

/** One operation's settings — see `@pyreon/lathe`'s `LatheSection.operations`. */
export interface LatheOperationSettings {
  hook?: string | false | undefined;
  responseValidation?: "strict" | "warn" | "off" | undefined;
  pagination?: LathePaginationConfig | undefined;
}

/** An HTTP method, either case. */
export type LatheHttpMethod =
  | "GET"
  | "POST"
  | "PUT"
  | "PATCH"
  | "DELETE"
  | "HEAD"
  | "OPTIONS"
  | "get"
  | "post"
  | "put"
  | "patch"
  | "delete"
  | "head"
  | "options";

/** Which operations a filter selects — every field given must match. */
export interface LatheOperationMatcher {
  tag?: string | readonly string[] | undefined;
  path?: string | readonly string[] | undefined;
  operationId?: string | readonly string[] | undefined;
  method?: LatheHttpMethod | readonly LatheHttpMethod[] | undefined;
}

/** See `@pyreon/lathe`'s `LatheSection.filters`. */
export interface LatheFilters {
  include?:
    LatheOperationMatcher | readonly LatheOperationMatcher[] | undefined;
  exclude?:
    LatheOperationMatcher | readonly LatheOperationMatcher[] | undefined;
  models?: "reachable" | "all" | undefined;
}

/** One spec correction — see `@pyreon/lathe`'s `LatheSection.patches`. */
export type LatheSpecPatch =
  | { op: "add"; path: string; value: unknown }
  | { op: "replace"; path: string; value: unknown }
  | { op: "remove"; path: string };

/** See `@pyreon/lathe`'s `LatheSection.naming`. */
export interface LatheNaming {
  operation?:
    | ((ctx: {
        default: string;
        operationId: string | undefined;
        method:
          "GET" | "POST" | "PUT" | "PATCH" | "DELETE" | "HEAD" | "OPTIONS";
        path: string;
        tags: readonly string[];
      }) => string)
    | undefined;
  model?:
    | ((ctx: { default: string; name: string | undefined }) => string)
    | undefined;
  file?: ((ctx: { default: string; group: string }) => string) | undefined;
  hook?:
    | ((ctx: {
        default: string;
        operation: string;
        kind: "query" | "mutation";
      }) => string | false)
    | undefined;
}

/** A Lathe emitter. */
export type LathePluginName =
  | "types"
  | "schemas"
  | "client"
  | "queries"
  | "mocks"
  | "faker"
  | "components"
  | "atlas"
  | "docs"
  | "mcp"
  | "swift"
  | "kotlin";

/**
 * The whole-ecosystem config.
 *
 * Indexed as well as keyed: a project may configure a tool this version does
 * not know about (a newer package, a plugin), and rejecting that at the type
 * level would force everyone to upgrade in lockstep. Unknown keys are carried
 * through untouched and are simply not read.
 */
export interface PyreonConfig {
  /** `@pyreon/atlas` — the component workbench. */
  atlas?: AtlasSection;
  /** `@pyreon/loom` — the dependency observatory. */
  loom?: LoomSection;
  /** `@pyreon/lathe` — the spec-to-client generator. */
  lathe?: LatheSection;
  /** Config for a tool this version does not know about. Carried, never read. */
  [tool: string]: unknown;
}

/**
 * Identity, for the types and the editor.
 *
 * Exists so a config file gets completion and checking without the author
 * writing `satisfies PyreonConfig` by hand — the same reason every config-
 * driven tool ships one.
 */
export function defineConfig(config: PyreonConfig): PyreonConfig {
  return config;
}

/** Filenames tried, in order. */
export const CONFIG_FILENAMES = [
  "pyreon.config.ts",
  "pyreon.config.tsx",
  "pyreon.config.mjs",
  "pyreon.config.js",
] as const;

/**
 * Read one tool's section out of a loaded config module.
 *
 * Accepts the default export or a named one, matching how every Pyreon config
 * loader already behaves — guessing wrong between them is a config that is
 * silently ignored, which is the failure this whole file exists to reduce.
 */
export function sectionFrom(
  module: Record<string, unknown>,
  tool: string,
): unknown {
  const fromDefault = (module.default ?? {}) as Record<string, unknown>;
  return module[tool] ?? fromDefault[tool];
}
