/**
 * Client emission: the HTTP client, the endpoint declarations, and the
 * per-operation query bindings.
 *
 * The two targets differ in FILE LAYOUT, not just in constructs, and that is
 * the whole trick. PMTC has no module graph — `transform()` takes one file's
 * source and returns one file's output, and its recognizers only ever see the
 * top level of the file in front of them. So a `createHttp` client in
 * `client.ts` and an `api.endpoint(...)` in `endpoints/users.ts` are, to the
 * native compiler, two unrelated files: the endpoint resolves against nothing
 * and the call stays web.
 *
 * A human would never accept one giant file per feature. Generated code has no
 * such objection — nobody reads it, and the compiler that does read it wants
 * exactly that shape. So `web` gets the idiomatic split and `multiplatform`
 * gets one self-contained module per tag, with the client, the schemas, the
 * endpoints and the calls all in a single top level.
 */

import {
  deferredTargets,
  reachableModels,
  topoSortModels,
} from "../core/graph";
import { bigintAsNumber, collectRefNames, mapOperationTypes, renameRefs, usesBigInt } from "../core/walk";
import type { IrDocument, IrOperation, IrType } from "../core/ir";
import {
  assignNames,
  hookOf,
  ident,
  propKey,
  tagFile,
  typeIdent,
} from "../core/naming";
import type { ResolvedNativeAuth } from "../core/config";
import { byCodeUnit } from "../core/order";
import { responseKindOf } from "../core/media";
import {
  CLIENT_PACKAGE,
  runtimeEndpoint,
  runtimeError,
  runtimeJsonCodec,
  runtimePreamble,
  runtimeTransport,
  runtimeValidate,
  type ClientName,
  type ResponseValidation,
} from "./client-runtime";
import {
  bodyRefType,
  errorTypeOf,
  hasInput,
  inputType,
  type ModelTypes,
  HELD_KEY,
  QUERY_HOOK_KEY_OPTION,
  resolve as resolveType,
  responseTypeOf,
} from "./operation-types";
import { modelDoc, operationDoc } from "./jsdoc";
import { emitInfinite } from "./pagination";
import {
  PURE,
  schemaExpr,
  schemaRefs,
  schemaSpecifierFor,
  tsType,
} from "./schema";
import {
  emitStreamFunctions,
  emitStreamHook,
  hasStreams,
  isStreamOnly,
  streamEventHelper,
  streamName,
} from "./stream";
import {
  capNativeTypeName,
  claim as claimNativeName,
  isNullableStruct,
  isStructType,
  nativeGaps,
  nativeModelType,
  nativeView,
  type NativeGap,
  type NativeHoist,
} from "./native-types";
import { dialectOf, type ValidatorName } from "./validator";
import { q, relativeSpecifier, SourceFile } from "./writer";

export interface ClientOptions {
  native: boolean;
  /** Overrides the spec's `servers[0].url`. */
  baseUrl?: string | undefined;
  /** Which HTTP runtime the client is built on. Defaults to `pyreon`. */
  client?: ClientName | undefined;
  /** Which library the schemas are written in. Defaults to `pyreon`. */
  validator?: ValidatorName | undefined;
  /**
   * Namespace for every endpoint's cache key (audit E1). Two generated clients
   * sharing one `QueryClient` otherwise share `GET /users`.
   */
  keyScope?: string | undefined;
  /** The client's DEFAULT response validation. Defaults to `strict`. */
  responseValidation?: ResponseValidation | undefined;
  /** Native modules only: the store whose token every native request sends (`nativeAuth`). */
  nativeAuth?: ResolvedNativeAuth | undefined;
  /**
   * Native modules only: called with a module's path and a warning for each
   * position it declares that has no native type (`nativeGaps`).
   */
  onGap?: ((path: string, warning: string) => void) | undefined;
}

export const CLIENT_FILE = "client.ts";

/**
 * Is response validation OFF for this operation at generate time — its own
 * `operations.<id>.responseValidation`, else the project's `responseValidation`?
 *
 * Such an operation is declared TYPES ONLY: its response, error and event
 * bodies are typed from the model interfaces, and no schema is referenced, so
 * neither the schema modules nor the validator library are reachable from it
 * (#4815). `off` skipped the check at runtime already; it used to still ship
 * everything the check would have needed.
 */
export function isUnchecked(
  op: IrOperation,
  responseValidation: ResponseValidation | undefined,
): boolean {
  return (op.validate ?? responseValidation ?? "strict") === "off";
}

/** Does any unchecked operation declare typed error bodies — the one use of `unchecked`? */
function needsUnchecked(
  doc: IrDocument,
  responseValidation: ResponseValidation | undefined,
): boolean {
  return doc.operations.some(
    (o) => isUnchecked(o, responseValidation) && (o.errors?.length ?? 0) > 0,
  );
}

/**
 * `unchecked`, appended to `client.ts` when an unchecked operation declares
 * error bodies. An error body is matched to its declared status key at
 * runtime (`err.matched`), which needs an entry per key; this identity stands
 * in for the schema there, so `matched` keeps working with no schema shipped.
 */
function uncheckedHelper(): string[] {
  return [
    "/**",
    " * The stand-in for an error schema on an endpoint generated with",
    " * `responseValidation: 'off'`: the body is passed through as declared, never",
    " * checked, and `err.matched` still names the status key it came in under.",
    " */",
    "export function unchecked<T>(raw: unknown): T {",
    "  return raw as T",
    "}",
  ];
}

/**
 * `client.ts` — the shared client instance. Web layout only.
 *
 * Dispatches on the configured runtime. Every branch produces the SAME
 * `api.endpoint(spec, config)` seam, which is why no other emitter in this
 * package knows the setting exists.
 */
export function emitClient(doc: IrDocument, opts: ClientOptions): SourceFile {
  const client = opts.client ?? "pyreon";
  if (client !== "pyreon") return emitAdapterClient(doc, opts, client);
  const f = new SourceFile(CLIENT_FILE);
  f.import("@pyreon/http", "compose", "createHttp");
  f.importType(
    "@pyreon/http",
    "HttpMiddleware",
    "ValidateMode",
    ...(hasStreams(doc) ? ["ResponseOf"] : []),
  );
  f.import("@pyreon/http/schema", "standardSchema");
  // `int64: 'bigint'`: JSON is decoded from its SOURCE TEXT, so an int64 past
  // 2^53 - 1 is a bigint rather than a silently rounded number.
  const lossless = usesBigInt(doc);
  if (lossless) f.import("@pyreon/http/json", "losslessJson");
  f.line();
  f.doc(
    "Runtime settings for the client — see {@link configureApi}.",
    "",
    "Each key is independent: setting one never resets another, and",
    "`installMocks()` keeps whatever middleware `use` holds.",
  );
  f.line("export interface ApiConfig {");
  f.line(
    "  /** Replaces the spec's server URL for every request (an environment switch). */",
  );
  f.line("  baseUrl?: string | undefined");
  f.line(
    "  /** Headers for every request. An accessor is re-read per request — use one for a token. */",
  );
  f.line("  headers?: HeadersInit | (() => HeadersInit) | undefined");
  f.line(
    "  /** Middleware around every request, outermost first — auth, logging, retry. */",
  );
  f.line("  use?: readonly HttpMiddleware[] | undefined");
  f.line(
    "  /** Response validation: `'strict'` throws, `'warn'` logs and passes the body through, `'off'` skips it. */",
  );
  f.line("  validate?: ValidateMode | undefined");
  f.line("}");
  f.line();
  f.line(`const DEFAULT_BASE_URL = ${q(baseUrlOf(doc, opts))}`);
  f.line(
    `const DEFAULT_VALIDATE: ValidateMode = ${q(opts.responseValidation ?? "strict")}`,
  );
  f.line();
  f.line("const settings: {");
  f.line("  baseUrl: string");
  f.line("  headers: ApiConfig['headers']");
  f.line("  use: readonly HttpMiddleware[]");
  f.line("  validate: ValidateMode");
  f.line(
    "} = { baseUrl: DEFAULT_BASE_URL, headers: undefined, use: [], validate: DEFAULT_VALIDATE }",
  );
  f.line();
  f.line("let devTransport: HttpMiddleware | null = null");
  f.line();
  f.doc(
    "Configure the client at runtime — base URL, headers, middleware, validation.",
    "",
    "Every setting is read per request, so it can change at any time — after a",
    "login, on an environment switch. A key set to `undefined` goes back to its",
    "generated default; a key left out is unchanged.",
    "",
    "@example",
    "```ts",
    "configureApi({",
    "  baseUrl: import.meta.env.VITE_API_URL,",
    "  headers: () => ({ 'x-request-id': crypto.randomUUID() }),",
    "  use: [logger],",
    "  validate: import.meta.env.PROD ? 'warn' : 'strict',",
    "})",
    "```",
  );
  f.line("export function configureApi(config: ApiConfig): void {");
  f.line(
    "  if ('baseUrl' in config) settings.baseUrl = config.baseUrl ?? DEFAULT_BASE_URL",
  );
  f.line("  if ('headers' in config) settings.headers = config.headers");
  f.line("  if ('use' in config) settings.use = config.use ?? []");
  f.line(
    "  if ('validate' in config) settings.validate = config.validate ?? DEFAULT_VALIDATE",
  );
  f.line("}");
  f.line();
  f.doc(
    "Answer every request with `middleware` instead of the network — what the",
    "generated `installMocks()` does. Independent of `configureApi({ use })`, so",
    "mocks and auth middleware work together. Pass `null` to use the network again.",
  );
  f.line(
    "export function setDevTransport(middleware: HttpMiddleware | null): void {",
  );
  f.line("  devTransport = middleware");
  f.line("}");
  f.line();
  f.doc(
    "The base URL requests currently go to — the generated default, or what `configureApi` set.",
  );
  f.line("export function apiBaseUrl(): string {");
  f.line("  return settings.baseUrl");
  f.line("}");
  emitAuthHelpers(f, doc, "pyreon");
  f.line();
  f.doc(
    `The HTTP client for ${doc.title} ${doc.version} that every endpoint is declared on.`,
    "",
    "Its base URL, headers, middleware and validation mode come from",
    "{@link configureApi}; responses are checked against the generated schemas.",
  );
  f.line("export const api = createHttp({");
  f.line("  baseUrl: () => settings.baseUrl,");
  if (opts.keyScope) f.line(`  keyScope: ${q(opts.keyScope)},`);
  f.line("  schema: standardSchema,");
  if (lossless) f.line("  json: losslessJson,");
  f.line("  validate: () => settings.validate,");
  f.line("  headers: () => {");
  f.line("    const h = settings.headers");
  f.line("    return typeof h === 'function' ? h() : (h ?? {})");
  f.line("  },");
  f.line("  use: [");
  f.line(
    "    (req, next) => (settings.use.length === 0 ? next(req) : compose(settings.use, next)(req)),",
  );
  f.line(
    "    (req, next) => (devTransport ? devTransport(req, next) : next(req)),",
  );
  f.line("  ],");
  f.line("})");
  if (hasStreams(doc)) {
    f.line();
    f.lines(...streamEventHelper("pyreon"));
  }
  if (needsUnchecked(doc, opts.responseValidation)) {
    f.line();
    f.lines(...uncheckedHelper());
  }
  // Re-exported only when an operation declares typed error bodies: the
  // hooks import `EndpointError` from here, whichever client was generated.
  if (doc.operations.some((o) => (o.errors?.length ?? 0) > 0)) {
    f.line();
    f.doc(
      'What a generated call rejects with, typed by the status codes the spec',
      "declares: `err.matched === '404'` narrows `err.body` to that schema.",
    );
    f.line("export type { EndpointError, HttpErrorOf, RequestFailure } from '@pyreon/http'");
  }
  return f;
}

/**
 * `auth` — one helper per `components.securitySchemes` entry (dx D8), for
 * EVERY client.
 *
 * Each scheme reduces to a DECORATION — a header, a cookie or a query
 * parameter — computed per request from a credential that may be an accessor.
 * How a decoration is applied is the only per-client part, and it is written
 * in that library's own idiom: `@pyreon/http` middleware, a fetch middleware,
 * an axios request interceptor, a ky `beforeRequest` hook. So
 * `configureApi({ use: [auth.token(() => t())] })` reads the same and sends
 * the same request whichever client was generated.
 */
function emitAuthHelpers(
  f: SourceFile,
  doc: IrDocument,
  client: ClientName,
): void {
  const schemes = doc.securitySchemes ?? [];
  if (schemes.length === 0) return;
  f.line();
  f.doc(
    "A credential, or an accessor re-read on every request. Nullish sends nothing.",
  );
  f.line(
    "export type Credential = string | null | undefined | (() => string | null | undefined)",
  );
  f.line();
  f.line(
    "const read = (c: Credential): string | null | undefined => (typeof c === 'function' ? c() : c)",
  );
  f.line();
  f.doc("What one scheme adds to a request. `null` adds nothing.");
  f.line(
    "type Decoration = { header: [string, string] } | { cookie: [string, string] } | { query: [string, string] } | null",
  );
  f.line();
  f.line("function withQuery(url: string, [k, v]: [string, string]): string {");
  f.line(
    "  return `${url}${url.includes('?') ? '&' : '?'}${encodeURIComponent(k)}=${encodeURIComponent(v)}`",
  );
  f.line("}");
  f.line();
  f.line(
    "function withCookie(prev: string | null | undefined, [k, v]: [string, string]): string {",
  );
  f.line("  const pair = `${encodeURIComponent(k)}=${encodeURIComponent(v)}`");
  f.line("  return prev ? `${prev}; ${pair}` : pair");
  f.line("}");
  f.line();
  for (const l of decoratingFn(client)) f.line(l);
  const keys = assignNames(
    schemes.map((sc) => sc.name),
    ident,
  );
  f.line();
  f.doc(
    "Auth for each security scheme the spec declares — pass to `configureApi({ use })`.",
    "",
    "```ts",
    `configureApi({ use: [auth.${keys[0] ?? "x"}(${schemes[0]?.kind === "basic" ? "'user', () => password()" : "() => session.token()"})] })`,
    "```",
  );
  f.line("export const auth = {");
  for (const [i, sc] of schemes.entries()) {
    const key = propKey(keys[i] as string);
    if (sc.kind === "bearer") {
      f.doc(
        sc.doc,
        `\`${sc.name}\` — sends \`Authorization: Bearer <token>\`.`,
      );
      f.line(`  ${key}: (token: Credential) =>`);
      f.line("    decorating(() => {");
      f.line("      const t = read(token)");
      f.line(
        "      return t ? { header: ['authorization', `Bearer ${t}`] } : null",
      );
      f.line("    }),");
    } else if (sc.kind === "basic") {
      f.doc(
        sc.doc,
        `\`${sc.name}\` — sends \`Authorization: Basic <base64(username:password)>\`.`,
      );
      f.line(`  ${key}: (username: Credential, password: Credential) =>`);
      f.line("    decorating(() => {");
      f.line("      const u = read(username)");
      f.line("      if (u === null || u === undefined) return null");
      f.line(
        "      // UTF-8 first: `btoa` alone throws on any non-Latin-1 character.",
      );
      f.line(
        "      const bytes = new TextEncoder().encode(`${u}:${read(password) ?? ''}`)",
      );
      f.line(
        "      return { header: ['authorization', `Basic ${btoa(String.fromCharCode(...bytes))}`] }",
      );
      f.line("    }),");
    } else {
      const where =
        sc.in === "header"
          ? `in the \`${sc.param}\` header`
          : sc.in === "query"
            ? `as the \`${sc.param}\` query parameter`
            : `as the \`${sc.param}\` cookie (server-side — browsers forbid setting Cookie from script)`;
      f.doc(sc.doc, `\`${sc.name}\` — sends the key ${where}.`);
      f.line(`  ${key}: (apiKey: Credential) =>`);
      f.line("    decorating(() => {");
      f.line("      const k = read(apiKey)");
      f.line(`      return k ? { ${sc.in}: [${q(sc.param)}, k] } : null`);
      f.line("    }),");
    }
  }
  f.line("}");
}

/** The per-client half: apply a decoration in the library's own idiom. */
function decoratingFn(client: ClientName): string[] {
  const head =
    "/** Apply a decoration the way this client extends a request. */";
  if (client === "pyreon") {
    return [
      head,
      "function decorating(decorate: () => Decoration): HttpMiddleware {",
      "  return (req, next) => {",
      "    const d = decorate()",
      "    if (d === null) return next(req)",
      "    if ('header' in d) req.headers.set(...d.header)",
      "    else if ('cookie' in d) req.headers.set('cookie', withCookie(req.headers.get('cookie'), d.cookie))",
      "    else return next({ ...req, url: withQuery(req.url, d.query) })",
      "    return next(req)",
      "  }",
      "}",
    ];
  }
  if (client === "fetch") {
    return [
      head,
      "function decorating(decorate: () => Decoration): Interceptor {",
      "  return (request, next) => {",
      "    const d = decorate()",
      "    if (d === null) return next(request)",
      "    const out = 'query' in d ? new Request(withQuery(request.url, d.query), request) : request",
      "    if ('header' in d) out.headers.set(...d.header)",
      "    else if ('cookie' in d) out.headers.set('cookie', withCookie(out.headers.get('cookie'), d.cookie))",
      "    return next(out)",
      "  }",
      "}",
    ];
  }
  if (client === "axios") {
    return [
      head,
      "function decorating(decorate: () => Decoration): Interceptor {",
      "  return (config) => {",
      "    const d = decorate()",
      "    if (d === null) return config",
      "    if ('header' in d) config.headers.set(...d.header)",
      "    else if ('cookie' in d) config.headers.set('cookie', withCookie(config.headers.get('cookie') as string | null, d.cookie))",
      "    else config.url = withQuery(config.url ?? '', d.query)",
      "    return config",
      "  }",
      "}",
    ];
  }
  return [
    head,
    "function decorating(decorate: () => Decoration): Interceptor {",
    "  return ({ request }) => {",
    "    const d = decorate()",
    "    if (d === null) return",
    "    const out = 'query' in d ? new Request(withQuery(request.url, d.query), request) : request",
    "    if ('header' in d) out.headers.set(...d.header)",
    "    else if ('cookie' in d) out.headers.set('cookie', withCookie(out.headers.get('cookie'), d.cookie))",
    "    return out",
    "  }",
    "}",
  ];
}

function baseUrlOf(doc: IrDocument, opts: ClientOptions): string {
  return opts.baseUrl ?? doc.baseUrl;
}

/**
 * `client.ts` for a non-`@pyreon/http` runtime.
 *
 * The generated file is self-contained apart from the transport library
 * itself: a project that chose axios did so to not depend on `@pyreon/http`,
 * and importing its URL builder would put the dependency straight back.
 *
 * What keeps that duplication honest is `adapter-url-parity.test.ts`, which
 * runs this emitted `buildUrl` against `@pyreon/http`'s own as the oracle.
 */
function emitAdapterClient(
  doc: IrDocument,
  opts: ClientOptions,
  client: ClientName,
): SourceFile {
  const f = new SourceFile(CLIENT_FILE);
  const pkg = CLIENT_PACKAGE[client];
  // `int64: 'bigint'`: the client decodes and encodes JSON losslessly.
  const lossless = usesBigInt(doc);
  if (client === "axios") {
    f.importDefault("axios", "axios");
    f.import("axios", "AxiosError");
    f.importType(
      "axios",
      "AxiosInstance",
      "AxiosResponse",
      "InternalAxiosRequestConfig",
    );
  } else if (client === "ky") {
    f.importDefault("ky", "ky");
    f.importType("ky", "BeforeRequestHook", "BeforeRequestState", "KyInstance");
  }
  f.line();
  f.doc(
    `HTTP client for ${doc.title} ${doc.version}, built on ${pkg ?? "the platform fetch"}.`,
    "",
    "The request URL is built from {@link configureApi}'s base URL, so do not",
    "set a base URL on the instance itself. The instance is exported for",
    "everything else — interceptors, hooks, auth headers, retries — added the",
    "way that library documents.",
  );
  if (client === "axios") {
    f.line(
      "export const instance: AxiosInstance = axios.create({ adapter: axiosTransport })",
    );
  } else if (client === "ky") {
    // One permanent hook that runs the `configureApi({ use })` slot, so the
    // slot can change at runtime without re-creating the instance.
    // `parseJson` is what ky decodes an ERROR body with (`error.data`).
    f.line(
      lossless
        ? "export const instance: KyInstance = ky.create({ fetch: kyTransport, hooks: { beforeRequest: [runInterceptors] }, parseJson: parseJsonLossless })"
        : "export const instance: KyInstance = ky.create({ fetch: kyTransport, hooks: { beforeRequest: [runInterceptors] } })",
    );
  }
  if (client !== "fetch") f.line();
  f.lines(...runtimeError());
  f.line();
  f.lines(...runtimePreamble(lossless));
  f.line();
  f.lines(...runtimeValidate());
  f.line();
  if (lossless) {
    f.lines(...runtimeJsonCodec());
    f.line();
  }
  f.lines(...runtimeTransport(client, lossless));
  f.line();
  f.lines(
    ...runtimeEndpoint(
      client,
      baseUrlOf(doc, opts),
      opts.keyScope,
      opts.responseValidation,
      lossless,
    ),
  );
  emitAuthHelpers(f, doc, client);
  if (hasStreams(doc)) {
    f.line();
    f.lines(...streamEventHelper(client));
  }
  if (needsUnchecked(doc, opts.responseValidation)) {
    f.line();
    f.lines(...uncheckedHelper());
  }
  return f;
}

/**
 * The `'GET /users/:id'` literal an endpoint is declared with.
 *
 * An operation with its OWN server carries it in the literal
 * (`'POST https://upload.box.com/api/2.0/files'`): every client here treats an
 * absolute path as overriding the base URL, so that one call goes to its own
 * host while the rest keep the shared client.
 */
export function endpointSpec(op: IrOperation): string {
  return `${op.method} ${op.baseUrl ?? ""}${op.path}`;
}

/**
 * Group operations by tag, in a stable order.
 *
 * Sorted so regeneration is byte-identical; `default` (untagged) sorts with
 * everything else rather than being special-cased to the front.
 *
 * An UNTAGGED operation is grouped by its path instead (see
 * {@link pathGroup}). A spec with no tags at all -- Stripe's -- used to produce
 * one `endpoints/default.ts` of 612 endpoints, so importing one hook reached
 * an endpoint module of all of them. A path group whose file name matches a
 * real tag's joins that tag rather than colliding with it on disk.
 */
export function byTag(doc: IrDocument): Map<string, IrOperation[]> {
  const cached = groupMemo.get(doc);
  if (
    cached &&
    cached.ops === doc.operations &&
    cached.count === doc.operations.length
  )
    return cached.groups;
  const untagged = doc.operations.filter((op) => op.tag === UNTAGGED);
  const common = commonStaticPrefix(untagged.map((op) => op.path));
  const byFile = new Map<string, string>();
  for (const op of doc.operations)
    if (op.tag !== UNTAGGED) byFile.set(tagFile(op.tag), op.tag);
  const keyOf = (op: IrOperation): string => {
    // An explicit output group (`naming.file`, a plugin) wins; it is already
    // a file stem, so `tagFile(group) === group`.
    if (op.group !== undefined) return op.group;
    if (op.tag !== UNTAGGED) return op.tag;
    const group = pathGroup(op.path, common);
    return byFile.get(tagFile(group)) ?? group;
  };
  const out = new Map<string, IrOperation[]>();
  for (const op of [...doc.operations].sort((a, b) => byCodeUnit(a.id, b.id))) {
    const key = keyOf(op);
    const list = out.get(key);
    if (list) list.push(op);
    else out.set(key, [op]);
  }
  const groups = new Map(
    [...out.entries()].sort(([a], [b]) => byCodeUnit(a, b)),
  );
  groupMemo.set(doc, {
    ops: doc.operations,
    count: doc.operations.length,
    groups,
  });
  return groups;
}

/** The IR's tag for an operation the spec did not tag. */
const UNTAGGED = "default";

const groupMemo = new WeakMap<
  IrDocument,
  {
    ops: IrDocument["operations"];
    count: number;
    groups: Map<string, IrOperation[]>;
  }
>();

/** Static path segments: no `{param}` / `:param`, nothing empty. */
function staticSegments(path: string): string[] {
  return path
    .split("/")
    .filter((s) => s.length > 0 && !s.startsWith("{") && !s.startsWith(":"));
}

/**
 * The leading static segments EVERY untagged path shares -- `/v1` on Stripe,
 * `/api/v2` elsewhere. Stripped before grouping, or every operation would land
 * in one `v1` group, which is the problem being solved.
 */
function commonStaticPrefix(paths: readonly string[]): string[] {
  if (paths.length === 0) return [];
  let prefix = staticSegments(paths[0] as string);
  for (const p of paths.slice(1)) {
    const segs = staticSegments(p);
    let i = 0;
    while (i < prefix.length && i < segs.length && prefix[i] === segs[i]) i++;
    prefix = prefix.slice(0, i);
  }
  return prefix;
}

/**
 * The group of an untagged operation: its first static path segment after the
 * shared prefix -- `/v1/customers/{id}/balance` -> `customers`. A path with no
 * static segment left (`/`, `/{id}`) stays `default`.
 *
 * The prefix is not stripped from a path that IS the prefix (a spec whose only
 * untagged path is `/v1/status`); that path is grouped by its own last segment
 * rather than falling back to `default` for no reason.
 */
export function pathGroup(path: string, common: readonly string[]): string {
  const segs = staticSegments(path);
  const rest = segs.slice(common.length);
  return rest[0] ?? segs[segs.length - 1] ?? UNTAGGED;
}

export { bodyArg } from "./operation-types";

/**
 * Does this operation get a native DATA COMPONENT?
 *
 * A read with a TYPED response only. PMTC decodes a native query into a
 * declared type, and there is no declared type to decode an untyped body into:
 * `useQuery<unknown>` lowers to a decode of `Any`, which does not compile on
 * Swift, so emitting the component anyway turned a content-less GET into a
 * BROKEN native module (Petstore 3's `user.native.tsx`). The endpoint is still
 * declared -- only the component that would render nothing is left out, and the
 * reach analysis in `core/generate.ts` reports the operation as web-only by
 * asking this same predicate.
 */
export function hasNativeDataComponent(op: IrOperation, models: ReadonlyMap<string, IrType>): boolean {
  return op.method === "GET" && nativeDataBlocker(op, models) === undefined;
}

/**
 * Why a read gets NO native data component — or `undefined` when it gets one.
 * The one place that decides it; the reach report quotes the string verbatim.
 *
 * A REQUIRED query parameter becomes a prop and travels as `query`, the way a
 * path parameter travels as `params`. It used to be left out, so the module
 * lowered cleanly and every native request was missing it (a 400 on any API
 * that enforces it) while the reach report said `web+native`.
 */
export function nativeDataBlocker(op: IrOperation, models: ReadonlyMap<string, IrType>): string | undefined {
  // `hook: false` turns off query generation for the operation on EVERY
  // target — the native data component is that target's query hook.
  if (op.hook === false) {
    return "its hook is turned off (`operations.<id>.hook: false`, `naming.hook` or a plugin), so no native data component is generated.";
  }
  const unsent = [
    ...op.headerParams.map((p) => ["header", p] as const),
    ...op.cookieParams.map((p) => ["cookie", p] as const),
  ].find(([, p]) => p.required);
  if (unsent !== undefined) {
    return `its required ${unsent[0]} parameter \`${unsent[1].name}\` is not sent by the native data component, which passes path and query parameters only.`;
  }
  const owned = new Set(["children", ...op.pathParams.map((p) => p.name)]);
  for (const p of requiredQuery(op)) {
    const t = resolveType(p.type, models);
    const scalar = t.kind === "string" || t.kind === "number" || t.kind === "boolean" || t.kind === "enum";
    if (!scalar) {
      return `its required query parameter \`${p.name}\` is ${t.kind === "array" ? "an array" : `a ${t.kind}`}, and the native data component sends scalar query values only.`;
    }
    if (ident(p.name) !== p.name || owned.has(p.name)) {
      return `its required query parameter \`${p.name}\` cannot be a prop of the native data component (${owned.has(p.name) ? "the name is taken" : "not a plain identifier"}).`;
    }
    owned.add(p.name);
  }
  if (typedResponse(op) === undefined) {
    return "no typed JSON response (no content, or a media type Lathe cannot type) -- a native query decodes into a declared type, so there is nothing to lower it to.";
  }

  return undefined;
}

/** The query parameters a native data component must send — the required ones. */
function requiredQuery(op: IrOperation): IrOperation["queryParams"] {
  return op.queryParams.filter((p) => p.required);
}

/**
 * Does this operation get a native STREAM COMPONENT?
 *
 * A stream-only operation whose events have a declared type — or an SSE
 * stream read as `data: 'text'`, whose payload is the raw string. PMTC lowers
 * `useStream` over `@pyreon/http/stream` to the native stream runtime and
 * decodes each event INTO a declared type, so an untyped event has nothing to
 * decode into.
 *
 * A non-GET stream is started by the USER, usually with a body, so its
 * component is TRIGGERED rather than opened on mount: it takes `enabled` (the
 * stream runs while it is true) and, when the operation has a JSON body, a
 * `json` prop sent as that body — the same `useStream(src, { enabled })` +
 * runtime `json` shape PMTC lowers when it is hand-written. A form, multipart,
 * text or binary body stays web: the native stream request carries a JSON
 * body only. The reach analysis in `core/generate.ts` asks this same predicate
 * (through `nativeStreamBlocker`), so the two cannot disagree.
 */
export function hasNativeStreamComponent(op: IrOperation, nativeAuth = false): boolean {
  return op.stream !== undefined && isStreamOnly(op) && nativeStreamBlocker(op, nativeAuth) === undefined;
}

/** Props a generated stream component owns, which a path param must not shadow. */
const STREAM_COMPONENT_PROPS = ["children", "enabled", "json"] as const;

/** Is this stream component TRIGGERED (`enabled` + optional `json`) rather than opened on mount? */
export function isTriggeredStream(op: IrOperation): boolean {
  return op.method !== "GET";
}

/**
 * Why a stream-only operation gets NO native stream component — or
 * `undefined` when it gets one. The one place that decides it; the reach
 * report quotes the string verbatim.
 */
export function nativeStreamBlocker(op: IrOperation, nativeAuth = false): string | undefined {
  const s = op.stream;
  if (!s) return "not a streaming operation.";
  if (op.hook === false) {
    return "its hook is turned off (`operations.<id>.hook: false`, `naming.hook` or a plugin), so no native stream component is generated.";
  }
  // The native stream runtime does not apply client middleware, so `useStream` over a client with `use: [bearer(…)]`
  // stays web by name. Generating it would emit a module that does not lower.
  if (nativeAuth) {
    return "the native modules send a bearer token (`nativeAuth`), and the native stream runtime does not apply client middleware, so a native stream would open without it.";
  }
  if (!(s.format === "sse" && s.data === "text") && s.event.kind === "unknown") {
    return "a streaming response (SSE / NDJSON) with no declared event type -- a native stream decodes each event into a declared type, so there is nothing to lower it to. Declare one with `lathe: { streams: { <op>: { event: 'Model' } } }` (or `data: 'text'` for raw SSE).";
  }
  if (isTriggeredStream(op) && op.body !== undefined && op.body.encoding !== "json") {
    return `its request body is \`${op.body.mediaType}\` (${op.body.encoding}), and a native stream request carries a JSON body only -- the triggered component sends its \`json\` prop.`;
  }
  const clash = op.pathParams.find((p) => (STREAM_COMPONENT_PROPS as readonly string[]).includes(p.name));
  if (clash !== undefined) {
    return `its path parameter \`${clash.name}\` has the name of a prop the generated stream component owns (${STREAM_COMPONENT_PROPS.map((n) => `\`${n}\``).join(", ")}).`;
  }
  return undefined;
}

/** Props a generated mutation component owns, which a path param must not shadow. */
const MUTATION_COMPONENT_PROPS = ["children", "json"] as const;

/**
 * Does this operation get a native MUTATION COMPONENT?
 *
 * A write (`POST` / `PUT` / `PATCH` / `DELETE`) that is not a stream, with a
 * JSON body or none, and a typed JSON response or no content. `@pyreon/query`'s
 * native plugin lowers `useMutation<T, E, Vars>(ep.mutation())` to the native
 * `PyreonMutation` runtime, building the request at the `mutate(…)` call site,
 * so the component calls `mutate` itself and hands the trigger to `children`
 * (#4835). The reach analysis in `core/generate.ts` asks this same predicate
 * (through `nativeMutationBlocker`), so the two cannot disagree.
 */
export function hasNativeMutationComponent(op: IrOperation): boolean {
  return isMutation(op) && !isStreamOnly(op) && nativeMutationBlocker(op) === undefined;
}

/**
 * Why a write gets NO native mutation component — or `undefined` when it gets
 * one. The one place that decides it; the reach report quotes the string verbatim.
 */
export function nativeMutationBlocker(op: IrOperation): string | undefined {
  if (!isMutation(op)) return "not a write operation.";
  if (op.hook === false) {
    return "its hook is turned off (`operations.<id>.hook: false`, `naming.hook` or a plugin), so no native mutation component is generated.";
  }
  if (op.body !== undefined && op.body.encoding !== "json") {
    return `its request body is \`${op.body.mediaType}\` (${op.body.encoding}), and a native mutation sends a JSON body only.`;
  }
  const kind = responseKindOf(op);
  if (kind !== "json") {
    return `its response is \`${op.responseMedia ?? kind}\` (${kind}) -- a native mutation decodes a JSON body into a declared type, or reads nothing.`;
  }
  const required = [
    ...op.queryParams.map((p) => ["query", p] as const),
    ...op.headerParams.map((p) => ["header", p] as const),
    ...op.cookieParams.map((p) => ["cookie", p] as const),
  ].find(([, p]) => p.required);
  if (required !== undefined) {
    return `its required ${required[0]} parameter \`${required[1].name}\` is not sent by the native mutation component, which passes path parameters and a JSON body only.`;
  }
  const clash = op.pathParams.find((p) => (MUTATION_COMPONENT_PROPS as readonly string[]).includes(p.name));
  if (clash !== undefined) {
    return `its path parameter \`${clash.name}\` has the name of a prop the generated mutation component owns (${MUTATION_COMPONENT_PROPS.map((n) => `\`${n}\``).join(", ")}).`;
  }

  return undefined;
}

/** Does this operation mutate? Decides query vs mutation binding. */
export function isMutation(op: IrOperation): boolean {
  return op.method !== "GET" && op.method !== "HEAD" && op.method !== "OPTIONS";
}

/**
 * WEB layout: `endpoints.ts` + `queries.ts`, importing the shared client.
 *
 * Idiomatic and tree-shakeable. Deliberately NOT what the native layout does.
 */
export function emitWebEndpoints(
  doc: IrDocument,
  validator: ValidatorName = "pyreon",
  client: ClientName = "pyreon",
  responseValidation: ResponseValidation = "strict",
): SourceFile[] {
  const dialect = dialectOf(validator);
  const models: ModelTypes = new Map(doc.models.map((m) => [m.name, m.type]));
  const files: SourceFile[] = [];
  const unchecked = (op: IrOperation): boolean => isUnchecked(op, responseValidation);
  for (const [tag, ops] of byTag(doc)) {
    const path = `endpoints/${tagFile(tag)}.ts`;
    const f = new SourceFile(path);
    f.import(relativeSpecifier(path, CLIENT_FILE), "api");
    if (ops.some((op) => unchecked(op) && (op.errors?.length ?? 0) > 0)) {
      f.import(relativeSpecifier(path, CLIENT_FILE), "unchecked");
    }
    // VALUES for response schemas (a composite clause names several models);
    // TYPES for everything an input names — a parameter or a body can be a
    // `$ref` too (GitHub's spec does this heavily). An operation whose
    // validation is off names its response and error models as TYPES only.
    const schemaImports = new Set<string>();
    const typeImports = new Set<string>();
    for (const op of ops) {
      const bodies = unchecked(op) ? typeImports : schemaImports;
      if (op.response && op.response.kind !== "unknown")
        schemaRefs(op.response, bodies);
      for (const e of op.errors ?? []) schemaRefs(e.type, bodies);
      // A PARAMETER's schema can be a `$ref` too - GitHub's spec does this
      // heavily (`AlertNumber`, `CodeScanningRef`) - and so can a body.
      for (const p of [
        ...op.pathParams,
        ...op.queryParams,
        ...op.headerParams,
        ...op.cookieParams,
      ]) {
        collectRefNames(p.type, typeImports);
      }
      if (op.body) collectRefNames(bodyRefType(op.body, models), typeImports);
    }
    // Each from its OWN module, not the barrel: the barrel re-exports every
    // model, and an edge to it is an edge to all of them for any bundler that
    // does not honour the `sideEffects` marker.
    for (const name of [...schemaImports].sort(byCodeUnit))
      f.import(schemaSpecifierFor(path, name, doc), name);
    for (const name of [...typeImports].sort(byCodeUnit)) {
      if (!schemaImports.has(name))
        f.importType(schemaSpecifierFor(path, name, doc), name);
    }

    const lossless = usesBigInt(doc);
    const decls = ops.map((op) => endpointDecl(op, validator, models, { lossless, unchecked: unchecked(op) }));
    // An encoded body is typed through the encoder's own value type.
    if (decls.some((d) => d.generics.includes("FormValue"))) {
      f.importType(
        client === "pyreon"
          ? "@pyreon/http"
          : relativeSpecifier(path, CLIENT_FILE),
        "FormValue",
      );
    }
    // A composite clause (`array(Book)`, a union) needs the binding itself.
    if (decls.some((d) => d.usesBinding(dialect.binding)))
      f.import(dialect.module, dialect.binding);
    // A discriminated union over named models casts through the schema types.
    if (decls.some((d) => d.text.includes(" as unknown as "))) {
      if (dialect.schemaTypeImport)
        f.importType(
          dialect.schemaTypeImport.module,
          dialect.schemaTypeImport.name,
        );
      if (dialect.objectSchemaImport)
        f.importType(
          dialect.objectSchemaImport.module,
          dialect.objectSchemaImport.name,
        );
    }

    for (const [i, op] of ops.entries()) {
      const d = decls[i] as EndpointDecl;
      f.line();
      if (d.responseConst) f.line(d.responseConst);
      f.doc(...operationDoc(op, doc, "endpoint"));
      // Pure, so an endpoint nothing imports is dropped from the bundle even
      // though its tag module is reached (see `PURE`).
      f.line(
        `export const ${op.id} = ${PURE}api.endpoint${d.generics}(${q(endpointSpec(op))}${d.config})`,
      );
    }
    emitStreamFunctions(f, ops, {
      path,
      doc,
      validator,
      unchecked,
      streamDecl: (op) => ({
        spec: endpointSpec(op),
        ...endpointDecl(op, validator, models, { asStream: true, lossless, unchecked: unchecked(op) }),
      }),
    });
    files.push(f);
  }
  return files;
}

/** How one endpoint declaration is emitted — see {@link endpointDecl}. */
interface EndpointDeclFlags {
  /** The raw-body twin of a JSON endpoint, which `<op>Stream` parses. */
  asStream?: boolean;
  /** `int64: 'bigint'`: schemas decode losslessly. */
  lossless?: boolean;
  /** Response validation is off: declared types only (#4815). */
  unchecked?: boolean;
}

interface EndpointDecl {
  /** `<Spec, V, Input[, Kind]>`. */
  generics: string;
  /** `, { … }`, or `''`. */
  config: string;
  /** A named response schema, when the generics must name its type. */
  responseConst: string | undefined;
  /** Everything emitted, for import detection. */
  text: string;
  usesBinding(binding: string): boolean;
}

/**
 * One endpoint declaration.
 *
 * The declaration is where every call-site type is DECIDED (dx D6): its
 * generics carry the input type (`params`, `query`, `json`, each required
 * exactly where the spec says) and the response kind, so a direct call —
 * a loader, a server route, a script — is as strictly typed as a hook, and
 * the hooks derive theirs from it instead of re-rendering the spec (A8).
 *
 * TypeScript has no partial inference, so naming the input means naming the
 * response schema's TYPE too, which is why a composite response gets a named
 * `const` here.
 */
function endpointDecl(
  op: IrOperation,
  validator: ValidatorName,
  models: ModelTypes,
  { asStream = false, lossless = false, unchecked = false }: EndpointDeclFlags = {},
): EndpointDecl {
  const entries: string[] = [];
  // `asStream`: the raw-body twin of a JSON endpoint, which `<op>Stream`
  // parses as SSE / NDJSON. It validates per EVENT, so it has no `response`.
  const kind = asStream ? "stream" : responseTypeOf(op);
  // Validation off at generate time: every body is typed through a parse
  // function TYPE over its interface (`(raw: unknown) => Items`), which both
  // `@pyreon/http` and the generated adapters infer a response type from.
  // No `response` entry and no schema: nothing would ever check it (#4815).
  const consts: string[] = [];
  const bodyType = (type: IrType, binding: string): string => {
    if (type.kind === "ref") return type.name;
    consts.push(`type ${binding} = ${tsType(type)}`);

    return binding;
  };
  let responseConst: string | undefined;
  let v = "undefined";
  if (unchecked) {
    if (!asStream && op.response && op.response.kind !== "unknown") {
      v = `(raw: unknown) => ${bodyType(op.response, `${op.id}$response`)}`;
    }
  } else if (!asStream && op.response && op.response.kind !== "unknown") {
    const expr = schemaExpr(op.response, { native: false, validator, lossless });
    if (op.response.kind === "ref") {
      entries.push(`response: ${op.response.name}`);
      v = `typeof ${op.response.name}`;
    } else {
      // `$` cannot come out of `ident()` or `modelIdent()`, so this name can
      // never collide with an operation, a model or an emitter binding.
      const name = `${op.id}$response`;
      responseConst = `const ${name} = ${expr}`;
      entries.push(`response: ${name}`);
      v = `typeof ${name}`;
    }
  }
  if (kind !== undefined) entries.push(`responseType: ${q(kind)}`);
  // Per-operation validation (`operations.<id>.responseValidation`). Only
  // meaningful where there is a schema to validate against.
  if (
    op.validate !== undefined &&
    entries.some((e) => e.startsWith("response:"))
  ) {
    entries.push(`validate: ${q(op.validate)}`);
  }
  // Typed error bodies: one schema per declared status key, validated by the
  // client when a call rejects (`HttpError.body` / `matched`). A composite
  // body gets a named const for the same reason a composite response does.
  const errorConsts: string[] = []
  const errorTypes: string[] = []
  const errorEntries: string[] = []
  for (const e of op.errors ?? []) {
    const key = /^\d+$/.test(e.status) ? e.status : e.status === 'default' ? 'default' : q(e.status)
    if (unchecked) {
      // The key stays a runtime entry — it is what `err.matched` is decided
      // from — with the identity `unchecked` standing in for the schema.
      const type = bodyType(e.type, `${op.id}$error${e.status === 'default' ? 'Default' : e.status}`)
      errorEntries.push(`${key}: unchecked`)
      errorTypes.push(`${key}: (raw: unknown) => ${type}`)
      continue
    }
    let binding: string
    if (e.type.kind === 'ref') {
      binding = e.type.name
    } else {
      binding = `${op.id}$error${e.status === 'default' ? 'Default' : e.status}`
      errorConsts.push(`const ${binding} = ${schemaExpr(e.type, { native: false, validator, lossless })}`)
    }
    errorEntries.push(`${key}: ${binding}`)
    errorTypes.push(`${key}: typeof ${binding}`)
  }
  if (errorEntries.length > 0) entries.push(`errors: { ${errorEntries.join(', ')} }`)
  const styles = op.queryParams.flatMap((p) => {
    const style = runtimeQueryStyle(p, models);
    return style ? [`${propKey(p.name)}: ${style}`] : [];
  });
  if (styles.length > 0) entries.push(`queryStyle: { ${styles.join(", ")} }`);
  // Declared ON the endpoint because they are properties of the API, not of a
  // call: a raw body's media type, and how each form field serializes.
  if (op.body) {
    if (op.body.encoding === "text" || op.body.encoding === "binary") {
      entries.push(`headers: { 'content-type': ${q(op.body.mediaType)} }`);
    }
    if (op.body.encoding === "form" && op.body.fieldEncoding) {
      const fields = Object.entries(op.body.fieldEncoding).map(([k, e]) => {
        const parts: string[] = [];
        if (e.style !== undefined) parts.push(`style: ${q(e.style)}`);
        if (e.explode !== undefined)
          parts.push(`explode: ${String(e.explode)}`);
        return `${propKey(k)}: { ${parts.join(", ")} }`;
      });
      entries.push(`formEncoding: { ${fields.join(", ")} }`);
    }
  }
  // ALWAYS explicit, even for an operation that sends nothing: its input is
  // then `{}`, so a direct call cannot pass a query or a body the spec never
  // declared — the loose default would accept both.
  // `E` (the error schemas' types) is the fifth type parameter, so a typed
  // error needs the kind spelled out even when it is the default `json`.
  const errorsGeneric = errorTypes.length > 0 ? [q(kind ?? 'json'), `{ ${errorTypes.join('; ')} }`] : kind ? [q(kind)] : []
  const generics = `<${[q(endpointSpec(op)), v, inputType(op, models, lossless), ...errorsGeneric].join(', ')}>`
  const config = entries.length > 0 ? `, { ${entries.join(', ')} }` : ''
  consts.push(...(responseConst ? [responseConst] : []), ...errorConsts)
  const constText = consts.join('\n')
  return {
    generics,
    config,
    responseConst: consts.length > 0 ? constText : undefined,
    text: `${config} ${constText}`,
    usesBinding: (binding) => new RegExp(`\\b${binding}\\.`).test(`${config} ${constText}`),
  }
}

/**
 * The `{ response: … }` clause for an endpoint declaration.
 *
 * Emitted for EVERY response Lathe can describe, not only a bare `$ref`.
 * `Endpoint<S, TResponse>` takes its response type from this schema — omit it
 * and `TResponse` is `unknown`, so `endpoint.query()` yields
 * `QueryOptionsLike<unknown>` and every generated hook fails to typecheck in
 * the consumer's repo. It also buys real runtime validation for free.
 */
function responseCfg(
  op: IrOperation,
  native: boolean,
  validator: ValidatorName = "pyreon",
  models?: ReadonlyMap<string, IrType>,
): string {
  const response = typedResponse(op);
  if (!response) return "";
  return `, { response: ${schemaExpr(response, { native, validator, models })} }`;
}

/**
 * The response type an endpoint is DECLARED with, or `undefined` when it has
 * none -- no content at all (a 204, a `200` with only a description), or a
 * body Lathe could not type (`text/csv`, an SSE stream).
 *
 * This is the one place that decision is made. The hook's type argument and
 * the endpoint's `{ response }` clause used to decide it separately, and they
 * disagreed exactly here: a content-less GET emitted `useQuery<void>` over an
 * endpoint whose `.query()` yields `QueryOptionsLike<unknown>`.
 */
export function typedResponse(op: IrOperation): IrType | undefined {
  if (!op.response || op.response.kind === "unknown") return undefined;
  return op.response;
}

/**
 * A TypeScript type for the native layout: the native view of `type` (see
 * `native-types.ts`), so every model that is not a struct is expanded in place
 * (audit G5, #4923) -- PMTC turns an object alias into a struct and every other
 * alias into nothing, so `PyreonQuery<Pets>` named a type that did not exist on
 * either target.
 */
function nativeTs(type: IrType, models: ReadonlyMap<string, IrType>): string {
  // PMTC has no bigint: an int64 is the platform integer on native. `native` spells a number `Int` / `Double`.
  return tsType(bigintAsNumber(nativeView(type, models)), 0, true, true);
}

/**
 * The `queryStyle` entry a query parameter needs, or `undefined` when the
 * runtime's default already serializes it the way the spec says (audit B2).
 *
 * The two defaults differ, which is the whole reason this is not a straight
 * copy: OpenAPI's default for a query OBJECT is `form` + exploded (each
 * property its own parameter), while `@pyreon/http` defaults an object to
 * bracket keys. For an ARRAY they agree (repeat the key). A scalar has no
 * style to speak of.
 */
function runtimeQueryStyle(
  p: IrOperation["queryParams"][number],
  models: ReadonlyMap<string, IrType>,
): string | undefined {
  const kind = resolvedKind(p.type, models);
  const style = p.style ?? "form";
  // OpenAPI: `explode` defaults to true for `form`, false for everything else.
  const explode = p.explode ?? style === "form";
  if (kind === "array") {
    // `deepObject` is undefined for arrays in OpenAPI; the default is the
    // only sensible reading.
    if (style === "deepObject" || explode) return undefined;
    return `{ style: ${q(style)}, explode: false }`;
  }
  if (kind === "object") {
    if (style === "deepObject") return undefined;
    return `{ style: ${q(style)}, explode: ${explode} }`;
  }
  return undefined;
}

function resolvedKind(
  type: IrType,
  models: ReadonlyMap<string, IrType>,
  depth = 0,
): IrType["kind"] {
  if (type.kind === "nullable")
    return resolvedKind(type.inner, models, depth + 1);
  if (type.kind === "ref" && depth < 16) {
    const target = models.get(type.name);
    return target ? resolvedKind(target, models, depth + 1) : "unknown";
  }
  return type.kind;
}

/** WEB layout: `queries.ts` — reactive hooks, one per operation. */
export function emitWebQueries(doc: IrDocument): SourceFile[] {
  const files: SourceFile[] = [];
  const warned = new Set<SourceFile>();
  // A stream is never cached, so it is never an invalidation target.
  const queryOps = doc.operations.filter(
    (o) => !isMutation(o) && !isStreamOnly(o),
  );
  // The FILE group each operation lives in — an untagged operation is grouped
  // by its path, so `op.tag` is not the file.
  const groupOf = new Map<string, string>();
  for (const [group, list] of byTag(doc))
    for (const o of list) groupOf.set(o.id, group);
  for (const [tag, all] of byTag(doc)) {
    // `hook: false` keeps the endpoint but drops every reactive hook, including
    // the stream hook.
    const ops = all.filter((o) => hookOf(o) !== undefined);
    if (ops.length === 0) continue;
    const path = `queries/${tagFile(tag)}.ts`;
    const f = new SourceFile(path);
    const epPath = `endpoints/${tagFile(tag)}.ts`;
    const local = new Set(ops.filter((o) => !isStreamOnly(o)).map((o) => o.id));
    for (const op of ops.filter((o) => isMutation(o) && !isStreamOnly(o))) {
      for (const target of invalidationTargets(op, queryOps)) {
        if (groupOf.get(target.id) === tag) local.add(target.id);
      }
    }
    // The query-options hint gates on the bare global `process` (see
    // QUERY_OPTIONS_IN_ARGS), so in a module that emits it an operation named
    // `process` is imported under an alias. Only here: its public names (the
    // endpoint, `useProcess`, the MCP tool, the mock key) stay as they are.
    const gated = ops.some((o) => !isMutation(o) && !isStreamOnly(o) && !hasInput(o));
    const ref = (id: string): string => (gated && id === DEV_GATE_GLOBAL ? `${id}$ep` : id);
    const importName = (id: string): string => (ref(id) === id ? id : `${id} as ${ref(id)}`);
    f.import(relativeSpecifier(path, epPath), ...[...local].map(importName));
    // A stream-only operation gets `use<Op>Stream` INSTEAD of a query or a
    // mutation: a raw body in a query cache is a one-shot stream re-read on
    // every refetch.
    const usesQuery = ops.some((o) => !isMutation(o) && !isStreamOnly(o));
    const usesMutation = ops.some((o) => isMutation(o) && !isStreamOnly(o));
    const streaming = ops.filter((o) => o.stream !== undefined);
    if (streaming.length > 0) {
      f.import(relativeSpecifier(path, epPath), ...streaming.map(streamName));
      f.import("@pyreon/query", "useStream");
      f.importType("@pyreon/query", "UseStreamOptions");
      f.importType("@pyreon/http/stream", "StreamItem");
    }
    if (usesQuery) {
      f.import("@pyreon/query", "useQuery");
      f.importType("@pyreon/query", "UseQueryOptions");
    }
    if (usesMutation) {
      f.import("@pyreon/query", "useMutation");
      f.importType("@pyreon/query", "MutationOptions");
    }
    if (ops.some((o) => (o.errors?.length ?? 0) > 0)) f.importType(relativeSpecifier(path, CLIENT_FILE), 'EndpointError');
    if (ops.some((o) => o.pagination && !isMutation(o))) {
      f.import("@pyreon/query", "useInfiniteQuery");
      f.importType("@pyreon/query", "UseInfiniteQueryOptions");
    }
    // Invalidation targets can live in another tag's endpoint module.
    for (const op of ops.filter((o) => isMutation(o) && !isStreamOnly(o))) {
      for (const target of invalidationTargets(op, queryOps)) {
        const group = groupOf.get(target.id) as string;
        if (group !== tag)
          f.import(
            relativeSpecifier(path, `endpoints/${tagFile(group)}.ts`),
            importName(target.id),
          );
      }
    }

    for (const op of ops) {
      if (op.stream) emitStreamHook(f, op);
      if (isStreamOnly(op)) continue;
      const hook = hookOf(op) as string;
      // Every type below is DERIVED from the endpoint declaration, never
      // re-rendered from the spec — the declaration is the one source.
      const id = ref(op.id);
      const data = `Awaited<ReturnType<typeof ${id}>>`;
      const input = `Parameters<typeof ${id}>[0]`;
      // What `error()` holds: the endpoint's typed rejection when the spec
      // declares error bodies, `Error` otherwise.
      const err = errorTypeOf(op, id);
      f.line();
      if (isMutation(op)) {
        const targets = invalidationTargets(op, queryOps);
        const vars = hasInput(op) ? input : "void";
        f.doc(
          ...operationDoc(
            op,
            doc,
            "mutation",
            [
              targets.length > 0
                ? `On success it refetches ${targets.map((t) => `\`${t.id}\``).join(", ")}. Pass \`invalidates\` to change that list, or \`[]\` to turn it off.`
                : undefined,
              "For an optimistic update, see `optimisticUpdate` in `./keys`.",
            ],
            hook,
          ),
        );
        f.line(`export function ${hook}(`);
        f.line(
          `  options?: Omit<MutationOptions<${data}, ${err}, ${vars}>, 'mutationFn'>,`,
        );
        f.line(") {");
        f.line("  return useMutation({");
        f.line(
          hasInput(op)
            ? `    mutationFn: (vars: ${input}) => ${id}(vars),`
            : `    mutationFn: () => ${id}(),`,
        );
        if (targets.length > 0) {
          f.line(
            `    invalidates: [${targets.map((t) => `${ref(t.id)}.key.prefix`).join(", ")}],`,
          );
        }
        f.line("    ...options,");
        f.line("  })");
        f.line("}");
        continue;
      }
      const args = hasInput(op);
      f.doc(
        ...operationDoc(
          op,
          doc,
          "query",
          [
            // The accessor argument is the whole reason this is a function and
            // not an object: `@pyreon/query` re-reads it, so a signal in `args`
            // makes the query key move and the request refetch. Returning
            // `undefined` is how a caller says "not yet" for a detail query.
            // Every read hook takes the SAME accessor (#4841), including one
            // for an operation with no parameters: it is how per-call request
            // options (`meta` for a middleware, `headers`, `timeout`) reach the
            // request. It used to take the query options first instead, so
            // `useListThings(() => ({ meta }))` compiled and `meta` became
            // TanStack's query meta.
            args
              ? "`args` is an accessor: signals read in it refetch when they change. Return `undefined` to hold the request until the arguments are ready."
              : "`args` is an optional accessor for the request options (`meta`, `headers`, `timeout`): signals read in it refetch when they change. Return `undefined` to hold the request.",
            "`options` takes `enabled`, `staleTime`, `select` (which changes the result type) and the rest of the query options, plus `key`: `(base) => [...base, discriminator]` extends the cache key when headers or the caller change the result (a tenant, a locale). Start from `base`, so invalidating the endpoint still matches.",
          ],
          hook,
        ),
      );
      if (!args && !warned.has(f)) {
        warned.add(f);
        f.line();
        f.lines(...QUERY_OPTIONS_IN_ARGS);
        f.line();
      }
      const extra = `options?: () => ${QUERY_HOOK_OPTIONS(data, err)}`;
      f.line(`export function ${hook}<TData = ${data}>(`);
      f.line(`  args${args ? "" : "?"}: () => ${input} | undefined,`);
      f.line(`  ${extra},`);
      f.line(") {");
      f.line(`  return useQuery<${data}, ${err}, TData>(() => {`);
      f.line(args ? "    const a = args()" : "    const a = args ? args() : {}");
      // A parameterless hook used to take its QUERY options first (#4841), so
      // `useListThings(() => ({ staleTime }))` from before still compiles when
      // the object is not a literal — and the option silently does nothing.
      if (!args) {
        f.line(
          `    if (process.env.NODE_ENV !== 'production' && a !== undefined) lathe$queryOptionsInArgs(${q(hook)}, a)`,
        );
      }
      f.line("    const { key, ...extra } = options?.() ?? {}");
      // The disabled branch keys on the endpoint's own PREFIX — the same key
      // `keys` exposes — so an invalidation of the endpoint still matches it.
      // `enabled` sits AFTER the spread: a caller's `enabled: true` must not
      // fire a request whose path parameter is missing.
      f.line("    if (a === undefined) {");
      f.line(
        `      return { queryKey: [...${id}.key.prefix, ${HELD_KEY}], queryFn: ${DISABLED_FN}, ...extra, enabled: false }`,
      );
      f.line("    }");
      f.line(`    return { ...${id}.query(a, { key }), ...extra, enabled: extra.enabled !== false }`);
      f.line("  })");
      f.line("}");
      emitInfinite(f, op, DISABLED_FN, id);
    }
    files.push(f);
  }
  return files;
}

/**
 * The queries a mutation can change, derived from paths (audit E2).
 *
 * A mutation on `/pets/:id` changes that pet AND the `/pets` collection it
 * lives in, so the scope is the path with one trailing parameter segment
 * removed: every GET at or below it is invalidated. `POST /pets` scopes to
 * `/pets` itself. Conservative in the direction that matters — an extra
 * refetch is cheap, a stale list after a create is a bug report.
 */
export function invalidationTargets(
  op: IrOperation,
  queryOps: readonly IrOperation[],
): IrOperation[] {
  const segs = op.path.split("/");
  const last = segs[segs.length - 1] ?? "";
  const scope = last.startsWith(":") ? segs.slice(0, -1).join("/") : op.path;
  const within = (p: string): boolean =>
    scope === "" || p === scope || p.startsWith(`${scope}/`);
  return queryOps
    .filter((candidate) => within(candidate.path))
    .sort((a, b) => byCodeUnit(a.id, b.id));
}

/**
 * NATIVE layout: one self-contained module per tag.
 *
 * Client, schemas, endpoints and calls share a top level, because PMTC's
 * recognizers cannot see across files. The schemas are duplicated into each
 * tag module rather than imported for the same reason — an imported `const
 * User = s.object(...)` is invisible to the native compiler, so a shared
 * `schemas.ts` would silently un-lower every response type.
 */
/**
 * The document with every model name too long for a native type shortened (`capNativeTypeName`).
 *
 * PMTC declares each struct model as a Swift struct and a Kotlin class, and Kotlin writes `<Name>.class`: a component
 * named with 260 characters made `kotlinc` fail writing it, with no warning from Lathe (#4974). Only the native
 * modules use the shortened name; the web modules keep the spec's.
 */
function capNativeModelNames(doc: IrDocument): IrDocument {
  const renames = new Map<string, string>();
  const taken = new Set(doc.models.map((m) => m.name));
  for (const m of doc.models) {
    const base = capNativeTypeName(m.name);
    if (base === m.name) continue;
    let name = base;
    for (let i = 2; taken.has(name); i++) name = `${base}${i}`;
    taken.add(name);
    renames.set(m.name, name);
  }
  if (renames.size === 0) return doc;
  const rename = (n: string): string => renames.get(n) ?? n;

  return {
    ...doc,
    models: doc.models.map((m) => ({ ...m, name: rename(m.name), type: renameRefs(m.type, rename) })),
    operations: doc.operations.map((op) => mapOperationTypes(op, (t) => renameRefs(t, rename))),
  };
}

/** The gaps (`nativeGaps`) in what an operation's native component decodes and sends. */
export function operationGaps(op: IrOperation, where: string, models: ReadonlyMap<string, IrType>): NativeGap[] {
  const gaps: NativeGap[] = [];
  // A stream-only operation's native component decodes the EVENT; its `response` is the raw stream.
  if (op.response && !isStreamOnly(op)) nativeGaps(nativeView(op.response, models), `${where} response`, gaps);
  if (op.body?.type) nativeGaps(nativeView(op.body.type, models), `${where} body`, gaps);
  if (op.stream?.event) nativeGaps(nativeView(op.stream.event, models), `${where} event`, gaps);

  return gaps;
}

/**
 * A gap as the verifier reads it: a "does NOT compile" warning naming the
 * declaration, so the module's verdict is `broken` and `--strict-native` fails,
 * whether or not `swiftc` / `kotlinc` are on the machine (#4974).
 */
function gapWarning(gap: NativeGap, declaration: string): string {
  const what =
    gap.kind === "union"
      ? "a `oneOf` / `anyOf` of different shapes, which PMTC lowers to `Any`"
      : "free-form JSON, which PMTC lowers to `Any`";
  return `lathe: declaration \`${declaration}\`: \`${gap.path}\` is ${what} (not \`Codable\` in Swift, no serializer in Kotlin), so this module does NOT compile (note \`native-${gap.kind === "union" ? "union" : "free-form-json"}\`).`;
}

/** Module-scope names a native module binds itself (imports, clients), which `nativeAuth.bearer.store` must not take. */
const NATIVE_MODULE_BINDINGS = new Set([
  "api", "bearer", "createHttp", "standardSchema", "useQuery", "useMutation", "useStream", "zodSchema", "z", "s",
  "openEventStream", "openNdjsonStream", "SseEvent", "VNodeChild", "Int", "Double",
]);

/**
 * `nativeAuth` adds two imports to every native module: `bearer` and the store hook. Either one shadowing a binding
 * the module declares (an operation called `bearer` or `useAuth`) is a duplicate declaration, so it is refused here
 * by name rather than emitted.
 */
function assertNativeAuthNames(doc: IrDocument, auth: ResolvedNativeAuth): void {
  const store = auth.store;
  if (NATIVE_MODULE_BINDINGS.has(store) || /^api\d+$/.test(store)) {
    throw new Error(
      `[Pyreon] lathe: \`nativeAuth.bearer.store\` \`${store}\` is a name the native modules bind themselves. Export the store under another name (\`useAuth\`).`,
    );
  }
  for (const op of doc.operations) {
    if (op.id === "bearer" || op.id === store) {
      throw new Error(
        `[Pyreon] lathe: \`nativeAuth\` imports \`${op.id}\` into the native modules, and the operation \`${op.id}\` is declared there under the same name. ` +
          `Rename the operation with \`naming.operation\`${op.id === store ? ", or export the store under another name" : ""}.`,
      );
    }
  }
}

/**
 * What a generated render-prop component returns: an ACCESSOR over `call`, so
 * the body (which runs once) re-reads the query, stream or mutation state.
 *
 * Typed `VNodeChild`, the return type `@pyreon/core`'s JSX requires of a
 * component. Bare, the accessor was `() => unknown` and `<ListItemsData>` was
 * not a valid JSX element type (#4952). The accessor arm of `VNodeChild`
 * returns a non-accessor child, so the function is asserted to it; PMTC lowers
 * the asserted accessor exactly as the bare one.
 */
function renderAccessor(call: string): string {
  return `(() => ${call}) as VNodeChild`;
}

export function emitNativeModules(
  doc: IrDocument,
  opts: ClientOptions,
): SourceFile[] {
  const files: SourceFile[] = [];
  // One expression per model, computed once. This used to render the WHOLE
  // schema file and string-search it for each model in each tag — quadratic in
  // (tags x models), and brittle besides: an emit-format change would have
  // silently broken the extraction. `schemaExpr` is the same single
  // implementation `emitSchemas` walks, so nothing is duplicated by calling it.
  const dialect = dialectOf(opts.validator ?? "pyreon");
  const auth = opts.nativeAuth;
  const streams = (op: IrOperation): boolean => hasNativeStreamComponent(op, auth !== undefined);
  if (auth) assertNativeAuthNames(doc, auth);
  doc = capNativeModelNames(doc);
  // Model types by name, so a `$ref` FIELD can be inlined on the native path.
  // PMTC drops a field that NAMES another schema; an inlined ref is a nested
  // object, which its zod recogniser lowers. The `s.*` recogniser drops nested
  // objects too, so the dialect says whether inlining is worth anything and
  // `schemaExpr` only consults this map when it is.
  const modelTypes = new Map(doc.models.map((m) => [m.name, m.type]));
  const { order: modelOrder, backEdges } = topoSortModels(doc);
  const nativeSchema = new Map<string, string>();
  for (const model of doc.models) {
    // The SAME deferral the web schemas get. A native module is ordinary app
    // source too, so a cyclic `$ref` emitted as a direct forward reference is a
    // TDZ ReferenceError there exactly as it is on the web. `s.lazy` does not
    // lower, so this costs the model its native path -- which the verifier
    // reports. Correct-and-web-only beats lowering-and-broken.
    const defer = deferredTargets(backEdges, model.name);
    const expr = schemaExpr(model.type, {
      native: true,
      defer,
      validator: dialect.name,
      models: modelTypes,
    });
    // zod is recognised ONLY inside `@pyreon/validation`'s `zodSchema(...)` —
    // the recognizer keys on that distinctive wrapper call rather than on the
    // bare `z` name, so an unwrapped `z.object({ … })` lowers to nothing.
    nativeSchema.set(
      model.name,
      dialect.nativeWrap ? `${dialect.nativeWrap.fn}(${expr})` : expr,
    );
  }

  for (const [tag, ops] of byTag(doc)) {
    const path = `${tagFile(tag)}.native.tsx`;
    const f = new SourceFile(path);
    f.import("@pyreon/http", "createHttp");
    f.import("@pyreon/http/schema", "standardSchema");
    // The cross-target number aliases the native types are written in (see `tsType`), declared when used.
    f.aliasIfUsed("Int", "number").aliasIfUsed("Double", "number");
    // The validator binding only when something in this module names it. A
    // tag whose operations are all streams declares no schema, and an unused
    // `s` import is not harmless here: PMTC warns on it by name ("has NO
    // native lowering"), which the verifier reads as the module failing.
    const directRefs = new Set<string>();
    for (const op of ops) {
      collectRefs(op.response, directRefs);
      collectRefs(op.body?.type, directRefs);
      if (streams(op)) collectRefs(op.stream?.event, directRefs);
    }
    // The `zodSchema(...)` wrapper is used ONLY by a named object-model binding
    // (`export const Pet = zodSchema(z.object({ … }))`). An operation that
    // inlines its response as `z.object(…)` and names no model never calls it,
    // and an unused import is not harmless: PMTC warns on the unlowered
    // `@pyreon/validation` import by name, which read as this module failing
    // for a reason that had nothing to do with it.
    const emitsModelBinding = [...reachableModels(doc, directRefs)].some(
      (m) => isStructType(doc.models.find((x) => x.name === m)?.type),
    );
    const namesSchema =
      ops.some((op) => !streams(op) && typedResponse(op) !== undefined) ||
      emitsModelBinding;
    if (namesSchema) {
      f.import(dialect.module, dialect.binding);
      if (dialect.nativeWrap && emitsModelBinding)
        f.import(dialect.nativeWrap.module, dialect.nativeWrap.fn);
    }
    const dataOps = ops.filter((op) => hasNativeDataComponent(op, modelTypes));
    // Each component returns a `VNodeChild`, so `<ListItemsData>` is a valid JSX element (#4952). A type-only import:
    // TypeScript erases it, and PMTC reads `@pyreon/core` types without a warning.
    if (dataOps.length > 0) f.import("@pyreon/query", "useQuery");
    const mutationOps = ops.filter(hasNativeMutationComponent);
    if (mutationOps.length > 0) f.import("@pyreon/query", "useMutation");
    const streamOps = ops.filter(streams);
    if (streamOps.length > 0) {
      f.import("@pyreon/query", "useStream");
      const openers = new Set(
        streamOps.map((o) => (o.stream?.format === "ndjson" ? "openNdjsonStream" : "openEventStream")),
      );
      f.import("@pyreon/http/stream", ...[...openers].sort());
      if (streamOps.some((o) => o.stream?.format === "sse")) f.importType("@pyreon/http/stream", "SseEvent");
    }
    if (dataOps.length + mutationOps.length + streamOps.length > 0) f.importType("@pyreon/core", "VNodeChild");

    f.line();
    f.doc(
      `${doc.title} — \`${tag}\`, for iOS and Android.`,
      "",
      "Self-contained on purpose: the native compiler reads one file at a time,",
      "so the client, schemas and endpoints it lowers all live here.",
    );
    // `nativeAuth`: the literal `use: [bearer(() => …)]` `@pyreon/http`'s native plugin lowers, reading the token from
    // the app's store on each request. Every client of the module gets it; `bearer` keeps a token to its own origin.
    const use = auth ? `, use: [bearer(() => ${auth.store}().store.${auth.token}())]` : "";
    if (auth) {
      f.import("@pyreon/http/middleware", "bearer");
      f.import(auth.specifier, auth.store);
    }
    f.line(
      `const api = createHttp({ baseUrl: ${q(baseUrlOf(doc, opts))}, schema: standardSchema${use} })`,
    );
    // PMTC bakes `baseUrl + path` at compile time, so an operation with its
    // own server cannot carry the host in the path the way the web layout
    // does -- it gets its own literal-base client instead, which lowers.
    const hosts = [
      ...new Set(
        ops.map((o) => o.baseUrl).filter((b): b is string => b !== undefined),
      ),
    ].sort();
    const clientOf = new Map<string, string>();
    hosts.forEach((h, i) => {
      const name = `api${i + 2}`;
      clientOf.set(h, name);
      f.line(
        `const ${name} = createHttp({ baseUrl: ${q(h)}, schema: standardSchema${use} })`,
      );
    });

    // Schemas, inlined. The TRANSITIVE closure, not just the models an
    // operation names: a native module imports nothing, so inlining `Order`
    // while leaving out the `Customer` it references emits a module that does
    // not even typecheck. In DEPENDENCY ORDER for the same reason the web
    // schemas are — `const` is not hoisted.
    const direct = new Set<string>();
    for (const op of ops) {
      collectRefs(op.response, direct);
      collectRefs(op.body?.type, direct);
      if (streams(op)) collectRefs(op.stream?.event, direct);
    }
    const needed = reachableModels(doc, direct);
    const byName = new Map(doc.models.map((m) => [m.name, m]));
    // Inline objects PMTC cannot name (an array item, a map value) become
    // declarations of their own, once per module (see `native-types.ts`).
    const hoist: NativeHoist = { taken: new Set(doc.models.map((m) => m.name)), decls: [] };
    for (const name of modelOrder) {
      const model = byName.get(name);
      if (!model || !needed.has(name)) continue;
      f.line();
      f.doc(...modelDoc(model));
      // Only OBJECT models get a schema binding; every other kind is inlined
      // where it is used (audit G5 — see `schemaExpr`). The TYPE is declared
      // for every model: the data components name it.
      //
      // The binding shares the model's NAME, exactly as on the web. TypeScript
      // keeps `const Pet` and `type Pet` in separate namespaces; Swift and
      // Kotlin do not, and PMTC resolves the pair itself — the TYPE keeps the
      // name (it is what a fetch decodes into), the value becomes `PetValue`
      // in the emitted file. (Before PMTC did that, this was `pet_schema`.)
      //
      // A STRUCT model only (an object with fields): a map's `record(…)` or an
      // empty `object({})` at the top of `zodSchema(…)` synthesizes no struct,
      // and the call was reproduced verbatim into Swift and Kotlin (#4924).
      // Every reference to such a model inlines its schema instead.
      if (isStructType(model.type)) {
        f.line(
          `export const ${model.name} = ${nativeSchema.get(model.name) ?? `${dialect.binding}.object({})`}`,
        );
      }
      // A STRUCTURAL type, not `Infer<typeof X>`. `Infer` would be an
      // `import type` — erased by TypeScript, but PMTC's warn pass reads the
      // import statement itself and reports the module as un-lowerable. The
      // rendered type is identical; only the derivation differs.
      //
      // The NATIVE view of it: a nullable struct model is declared as its
      // object (every reference says `| null`), and every non-struct model a
      // field names is expanded in place, because PMTC lowers only object
      // aliases and drops the rest without a word (#4923). Such an alias is
      // still declared (nothing native names it any more), unhoisted.
      const structural = isStructType(model.type) || isNullableStruct(model.type);
      const before = hoist.decls.length;
      const declared = structural
        ? nativeModelType(model.name, model.type, modelTypes, hoist)
        : nativeView(model.type, modelTypes, model.name);
      for (const h of hoist.decls.slice(before)) {
        f.line(`export type ${h.name} = ${tsType(h.type, 0, true, true)}`);
      }
      f.line(`export type ${model.name} = ${tsType(declared, 0, true, true)}`);
      if (structural) {
        for (const gap of nativeGaps(nativeModelType(model.name, model.type, modelTypes), model.name)) {
          opts.onGap?.(path, gapWarning(gap, model.name));
        }
      }
    }

    for (const op of ops) {
      f.line();
      f.doc(...operationDoc(op, doc, "native"));
      const client = op.baseUrl ? (clientOf.get(op.baseUrl) as string) : "api";
      // A streamed endpoint hands back the raw body on the web — the same
      // declaration the web layout's `<op>Stream` builds on.
      const cfg = streams(op)
        ? ", { responseType: 'stream' }"
        : responseCfg(op, true, dialect.name, modelTypes);
      f.line(
        `export const ${op.id} = ${client}.endpoint(${q(`${op.method} ${op.path}`)}${cfg})`,
      );
    }

    // What a component decodes or sends INLINE (a `$ref` to a struct model is reported at the model, above).
    for (const op of [...dataOps, ...mutationOps, ...streamOps]) {
      for (const gap of operationGaps(op, `${op.method} ${op.path}`, modelTypes)) {
        opts.onGap?.(path, gapWarning(gap, capNativeTypeName(`${typeIdent(op.id)}${dataOps.includes(op) ? "Data" : mutationOps.includes(op) ? "Mutation" : "Stream"}`)));
      }
    }

    // Data components. A component body is the ONLY place `useQuery` lowers —
    // a standalone hook function is read as a View and emitted verbatim, which
    // produces Swift that does not compile, with no warning at all.
    for (const op of ops) {
      if (!dataOps.includes(op)) continue;
      const response = typedResponse(op);
      let ret = response ? nativeTs(response, modelTypes) : "unknown";
      // An INLINE object response is named once, as a stream event and a mutation's result are. Written twice (the
      // hook's type argument and the render prop's parameter), PMTC matched each occurrence to a struct of the same
      // shape on its own, and with two such structs in the module (a mutation's `Body` and `Result`) the two picked
      // different ones: the module did not compile on either target, with no warning.
      if (response?.kind === "object" && response.fields.length > 0) {
        const alias = claimNativeName(`${typeIdent(op.id)}Response`, hoist);
        f.line();
        f.line(`export type ${alias} = ${ret}`);
        ret = alias;
      }
      // Shortened like every native type name: Kotlin compiles the component's lambdas to
      // `<File>Kt$<Name>$1.class`, which a long operation id made too long to write (#4974).
      const name = capNativeTypeName(`${typeIdent(op.id)}Data`);
      // A path param becomes a PROP, and the `params` object is built from
      // those props. PMTC lowers this to native string interpolation and keys
      // the query harness on the resulting URL, so passing a different id
      // re-fetches — the same thing the web does.
      //
      // Every path param is REQUIRED by construction (a URL cannot omit a
      // segment), so they are non-optional props regardless of what the spec
      // marked them.
      const params = op.pathParams;
      // A path param's name is `ident()`-normalized at CONVERSION (see
      // `input/openapi.ts`), so it is a valid identifier here by construction
      // — which is what lets it be a bare `props.x` member access rather than
      // the quoted-key form the other emitters need. If that normalization
      // ever moves, this breaks loudly at typecheck rather than silently.
      // A REQUIRED query parameter is a prop too, sent as `query`; an
      // optional one is left to the web hook.
      const query = requiredQuery(op);
      const propsType = [
        ...params.map((p) => `${p.name}: ${tsType(bigintAsNumber(p.type))}`),
        ...query.map((p) => `${p.name}: ${tsType(bigintAsNumber(p.type))}`),
        `children: (data: ${ret} | undefined) => VNodeChild`,
      ].join("; ");
      // `props.x`, never a destructure: destructuring reads the getter once
      // and freezes the value, which is the single most common way to lose
      // reactivity in Pyreon — and here it would also stop the query
      // re-fetching when the parent passes a new id.
      const parts = [
        ...(params.length ? [`params: { ${params.map((p) => `${p.name}: props.${p.name}`).join(", ")} }`] : []),
        ...(query.length ? [`query: { ${query.map((p) => `${p.name}: props.${p.name}`).join(", ")} }`] : []),
      ];
      const args = parts.length ? `({ ${parts.join(", ")} })` : "()";
      const propNames = [...params, ...query].map((p) => `\`${p.name}\``);
      f.line();
      f.doc(
        `Fetches \`${endpointSpec(op)}\` and renders it through \`children\`.`,
        ...(propNames.length
          ? [
              "",
              `Takes ${propNames.join(", ")} as ${propNames.length === 1 ? "a prop" : "props"} and re-fetches when ${propNames.length === 1 ? "it changes" : "they change"}.`,
            ]
          : []),
      );
      f.line(`export function ${name}(props: { ${propsType} }): VNodeChild {`);
      // `__q`, not `q`: a component's locals and its props share one scope
      // on Swift (stored properties), and `q` is a common parameter name.
      // Lathe's identifiers never start with `_`.
      f.line(`  const __q = useQuery<${ret}>(() => ${op.id}.query${args})`);
      // Returned as an ACCESSOR. A Pyreon component body runs ONCE, so
      // `return props.children(q.data())` read the data at mount — `undefined`
      // — and the rendered output never moved again: on the web the component
      // stayed at its loading state forever. The accessor re-reads `q.data()`
      // in a tracked scope, and PMTC lowers it to the same render-prop view.
      // (`q.data` is a SIGNAL; it is still CALLED inside the accessor.)
      f.line(`  return ${renderAccessor("props.children(__q.data())")}`);
      f.line("}");
    }

    // Stream components — the `useStream` shape PMTC lowers to the native
    // stream runtime: SSE or NDJSON with the web's reconnect + Last-Event-ID
    // semantics, keyed on the URL so a new path param reopens the stream.
    for (const op of streamOps) {
      const s = op.stream as NonNullable<IrOperation["stream"]>;
      let data =
        s.format === "sse" && s.data === "text" ? "string" : nativeTs(s.event, modelTypes);
      // An INLINE object event is named once. Written twice (the hook's type
      // argument and the render prop's parameter), PMTC synthesizes a struct
      // per occurrence on Kotlin and the two do not unify — measured:
      // `List<…Data>` passed where `List<…ChildrenEventsItem>` was expected.
      if (s.event.kind === "object" && data !== "string") {
        const alias = claimNativeName(`${typeIdent(op.id)}Event`, hoist);
        f.line();
        f.line(`export type ${alias} = ${data}`);
        data = alias;
      }
      const item = s.format === "sse" ? `SseEvent<${data}>` : data;
      const name = capNativeTypeName(`${typeIdent(op.id)}Stream`);
      const params = op.pathParams;
      // A TRIGGERED (non-GET) stream: `enabled` starts it, and a JSON body
      // travels as the `json` prop. An inline object body is named once, for
      // the same reason the event is (one struct per occurrence on Kotlin).
      // The prop is `json`, never `body`: a SwiftUI view's `body` is its
      // content, and a stored `body` property redeclares it.
      const triggered = isTriggeredStream(op);
      let bodyType: string | undefined;
      if (triggered && op.body !== undefined) {
        bodyType = nativeTs(op.body.type, modelTypes);
        if (op.body.type.kind === "object") {
          const alias = claimNativeName(`${typeIdent(op.id)}Body`, hoist);
          f.line();
          f.line(`export type ${alias} = ${bodyType}`);
          bodyType = alias;
        }
      }
      const propsType = [
        ...params.map((p) => `${p.name}: ${tsType(p.type)}`),
        ...(triggered ? ["enabled: boolean"] : []),
        ...(bodyType !== undefined ? [`json: ${bodyType}`] : []),
        // `readonly`: the web hook's `events()` is a readonly array. PMTC
        // lowers `readonly T[]` exactly like `T[]`.
        `children: (events: readonly ${/[|&]/.test(item) ? `(${item})` : item}[]) => VNodeChild`,
      ].join("; ");
      const epArgs = [
        ...(params.length
          ? [`params: { ${params.map((p) => `${p.name}: props.${p.name}`).join(", ")} }`]
          : []),
        ...(bodyType !== undefined ? ["json: props.json"] : []),
        "signal: c.signal",
        // The spec's own media type when it is not the format's default, so
        // a server negotiating on `Accept` sees its own (the web does this too).
        (s.format === "sse" ? "text/event-stream" : "application/x-ndjson") === s.media
          ? "headers: c.headers"
          : `headers: { ...c.headers, accept: ${q(s.media)} }`,
      ].join(", ");
      const streamOpts = [
        ...(s.format === "sse" && s.data === "text" ? ["data: 'text'"] : []),
        "signal: ctx.signal",
        "onStatus: ctx.onStatus",
      ].join(", ");
      const open = s.format === "sse" ? "openEventStream" : "openNdjsonStream";
      f.line();
      f.doc(
        `Streams \`${endpointSpec(op)}\` (${s.format === "sse" ? "Server-Sent Events" : "NDJSON"}) and renders every event received so far through \`children\`.`,
        "",
        s.format === "sse"
          ? "A dropped connection is retried with backoff, resuming with `Last-Event-ID`."
          : "NDJSON has no resume id, so a failure ends the stream.",
        ...(triggered
          ? [
              "",
              `Opens while \`enabled\` is true${bodyType !== undefined ? ", sending `json` as the request body" : ""}. Turning it`,
              "false stops the stream and keeps the events received so far.",
            ]
          : []),
        ...(params.length
          ? [`Reopens the stream when ${params.map((p) => `\`${p.name}\``).join(", ")} ${params.length === 1 ? "changes" : "change"}.`]
          : []),
      );
      f.line(`export function ${name}(props: { ${propsType} }): VNodeChild {`);
      f.line(`  const __s = useStream<${item}>(`);
      f.line(`    (ctx) => ${open}((c) => ${op.id}({ ${epArgs} }), { ${streamOpts} }),`);
      // An ACCESSOR, so `enabled` is read in the hook's tracked scope and a
      // flip starts or stops the stream (PMTC joins it to the harness key).
      if (triggered) f.line("    { enabled: () => props.enabled },");
      f.line("  )");
      // An ACCESSOR, for the same reason the data component returns one: the
      // body runs once, and `events()` must be re-read as events arrive.
      f.line(`  return ${renderAccessor("props.children(__s.events())")}`);
      f.line("}");
    }

    // Mutation components — `useMutation<T, E, Vars>(ep.mutation())`, the
    // shape PMTC lowers to the native `PyreonMutation` runtime. The request is
    // built where `mutate(…)` is CALLED, so the component calls it and hands
    // the trigger to `children`; path params and the JSON body are props, read
    // when the trigger fires (the same props a triggered stream takes).
    // The queries a write refreshes: the web hook's set (`invalidationTargets`),
    // limited to this module's endpoints — PMTC reads one file, so the
    // component can name only its own tag's. Natively each target becomes a
    // URL root (`GET:<url up to its first path param>`), which also covers the
    // paths below it.
    const queryOps = doc.operations.filter((o) => !isMutation(o) && !isStreamOnly(o));
    for (const op of mutationOps) {
      const targets = invalidationTargets(op, queryOps).filter((t) => ops.includes(t));
      const response = typedResponse(op);
      let data: string | undefined;
      if (response !== undefined) {
        data = nativeTs(response, modelTypes);
        // An inline object is named ONCE (the hook's type argument and the
        // render prop's parameter), for the reason a stream event is.
        if (response.kind === "object") {
          const alias = claimNativeName(`${typeIdent(op.id)}Result`, hoist);
          f.line();
          f.line(`export type ${alias} = ${data}`);
          data = alias;
        }
      }
      let bodyType: string | undefined;
      if (op.body !== undefined) {
        bodyType = nativeTs(op.body.type, modelTypes);
        if (op.body.type.kind === "object") {
          const alias = claimNativeName(`${typeIdent(op.id)}Body`, hoist);
          f.line();
          f.line(`export type ${alias} = ${bodyType}`);
          bodyType = alias;
        }
      }
      const params = op.pathParams;
      const vars = [
        ...(params.length
          ? [`params: { ${params.map((p) => `${p.name}: ${tsType(bigintAsNumber(p.type))}`).join("; ")} }`]
          : []),
        ...(bodyType !== undefined ? [`json: ${bodyType}`] : []),
      ];
      const args = [
        ...(params.length
          ? [`params: { ${params.map((p) => `${p.name}: props.${p.name}`).join(", ")} }`]
          : []),
        ...(bodyType !== undefined ? ["json: props.json"] : []),
      ];
      const slots = [
        "mutate: () => void",
        ...(data !== undefined ? [`data: ${data} | undefined`] : []),
        "isPending: boolean",
        "error: Error | null",
      ];
      const propsType = [
        ...params.map((p) => `${p.name}: ${tsType(bigintAsNumber(p.type))}`),
        // Required even where the spec marks the body optional: a native
        // request carries the value it is given, and `undefined` would be sent
        // as `null` there while the web sends no body at all.
        ...(bodyType !== undefined ? [`json: ${bodyType}`] : []),
        `children: (${slots.join(", ")}) => VNodeChild`,
      ].join("; ");
      const name = capNativeTypeName(`${typeIdent(op.id)}Mutation`);
      f.line();
      f.doc(
        `Sends \`${endpointSpec(op)}\` when \`children\` calls \`mutate\`${bodyType !== undefined ? ", with `json` as the body" : ""}.`,
        "",
        `\`children\` receives the trigger${data !== undefined ? ", the latest response (`undefined` until one arrives)" : ""}, whether a request is in flight, and the latest error.`,
        ...(params.length || bodyType !== undefined
          ? [
              `${[...params.map((p) => `\`${p.name}\``), ...(bodyType !== undefined ? ["`json`"] : [])].join(", ")} ${params.length + (bodyType !== undefined ? 1 : 0) === 1 ? "is" : "are"} read when \`mutate\` is called.`,
            ]
          : []),
      );
      f.line(`export function ${name}(props: { ${propsType} }): VNodeChild {`);
      // `unknown` for a write with no typed response: PMTC reads it as "decode
      // nothing", and it is what the endpoint resolves to.
      f.line(
        `  const __m = useMutation<${data ?? "unknown"}, Error, ${vars.length > 0 ? `{ ${vars.join("; ")} }` : "{}"}>(${op.id}.mutation(${targets.length > 0 ? `{ invalidates: [${targets.map((t) => t.id).join(", ")}] }` : ""}))`,
      );
      // An ACCESSOR, for the reason the data component returns one.
      f.line(
        `  return ${renderAccessor(`props.children(() => __m.mutate(${args.length > 0 ? `{ ${args.join(", ")} }` : "{}"}), ${data !== undefined ? "__m.data(), " : ""}__m.isPending(), __m.error())`)}`,
      );
      f.line("}");
    }
    files.push(f);
  }
  return files;
}

/**
 * The `queryFn` of a DISABLED query.
 *
 * Never invoked — `enabled: false` is set after the caller's options precisely
 * so it cannot be overridden — but the option type requires one, and a thunk
 * that rejects with a real sentence beats `undefined!` if some future code
 * path ever reaches it.
 */
/**
 * Name a QUERY option passed where the request options go, once per hook.
 *
 * A developer-misuse hint, so it is dev-only (#4925): gated on the bare
 * `process.env.NODE_ENV` check every bundler replaces (the shape
 * `pyreon/dev-guard-warnings` accepts), at the call site too, so a production
 * build drops the helper entirely. The consumer may not have Node's types, so
 * the module declares the one field it reads; the declaration is erased and
 * shadows a global `process` without conflicting with `@types/node`. A module
 * that emits it imports an operation named `process` as `process$ep`
 * (`emitWebQueries`), so the operation keeps its public names everywhere.
 * `$` in the helper names, so no operation or model can collide with them.
 */
const DEV_GATE_GLOBAL = "process";

const QUERY_OPTIONS_IN_ARGS = [
  "declare const process: { env: { NODE_ENV?: string } }",
  "const lathe$QUERY_ONLY = ['enabled', 'staleTime', 'gcTime', 'select', 'refetchInterval', 'refetchOnWindowFocus', 'refetchOnMount', 'refetchOnReconnect', 'retry', 'retryDelay', 'placeholderData', 'initialData', 'queryKey', 'queryFn', 'key']",
  "const lathe$warned = new Set<string>()",
  "function lathe$queryOptionsInArgs(hook: string, args: object): void {",
  "  if (process.env.NODE_ENV === 'production') return",
  "  if (lathe$warned.has(hook)) return",
  "  const misplaced = lathe$QUERY_ONLY.filter((k) => k in args)",
  "  if (misplaced.length === 0) return",
  "  lathe$warned.add(hook)",
  "  console.warn(",
  "    `[Pyreon] lathe: ${hook}(args) got ${misplaced.map((k) => `\\`${k}\\``).join(', ')}, which ${misplaced.length === 1 ? 'is a query option' : 'are query options'} and ${misplaced.length === 1 ? 'is' : 'are'} ignored there. ` +",
  "      `The first argument is the request options (meta, headers, timeout); pass query options second: ${hook}(undefined, () => ({ ${misplaced[0]}: … })).`,",
  "  )",
  "}",
];

/**
 * The options a generated query hook takes: TanStack's, minus what the
 * endpoint owns (`queryKey`, `queryFn`), plus `key` (#4841).
 */
const QUERY_HOOK_OPTIONS = (data: string, err: string): string =>
  `Omit<UseQueryOptions<${data}, ${err}, TData>, 'queryKey' | 'queryFn'> & ${QUERY_HOOK_KEY_OPTION}`;


const DISABLED_FN =
  "() => Promise.reject(new Error('[Pyreon] lathe: query is disabled — its arguments are not ready'))";

function collectRefs(type: IrType | undefined, into: Set<string>): void {
  collectRefNames(type, into);
}

export { tagFile };
