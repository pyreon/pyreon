/**
 * The Lathe IR — a spec-agnostic model of an API.
 *
 * Everything downstream (every emitter, the lowerability verifier, the CLI
 * report) reads THIS and never the OpenAPI document. That boundary is the
 * reason a second input — a GraphQL SDL, a `@pyreon/zero` route table read
 * directly, a hand-written manifest — is a new `input/` module and nothing
 * else, rather than a rewrite of the generators.
 *
 * The types are deliberately smaller than OpenAPI. A spec can express a great
 * deal that no target here can represent, and the honest place to lose that is
 * at the boundary, ONCE, with a recorded reason — not silently in six
 * different emitters that each discover the gap on their own.
 */

/** A resolved type in the IR. Recursive; `ref` closes cycles. */
export type IrType =
  | IrStringType
  | IrNumberType
  /**
   * A `format: int64` integer, generated as a `bigint` -- only under
   * `int64: 'bigint'`. The default mode reads int64 as {@link IrNumberType},
   * so a document without the option contains no `bigint` at all and every
   * emitter's output for it is unchanged.
   */
  | IrBigIntType
  | { kind: "boolean" }
  | { kind: "null" }
  /**
   * A closed set of JSON values: an `enum`, or a `const` (one value). Its own
   * kind rather than a flag on `string`, for two reasons found on real specs:
   * string constraints attached to an enum emitted `s.enum([…]).min(3)` -- a
   * TypeError at import that killed DigitalOcean's whole schema module -- and
   * a NON-string enum (`[1, 2]`, `['a', 1, null]`) had nowhere to go.
   */
  | { kind: "enum"; values: readonly IrLiteral[] }
  /** Anything the input could not narrow. Emitters render `unknown`. */
  | { kind: "unknown"; reason: string }
  | IrArrayType
  | {
      kind: "object";
      fields: readonly IrField[];
      additional?: IrType | undefined;
    }
  /** A named model defined elsewhere in {@link IrDocument.models}. */
  | { kind: "ref"; name: string }
  | {
      kind: "union";
      options: readonly IrType[];
      /**
       * The discriminating property's WIRE name (`pet_type`, not `petType`) --
       * it is a key in the payload, not an identifier in the output.
       */
      discriminator?: string | undefined;
      /**
       * The spec's DECLARED discriminator, kept even when `discriminator` is
       * demoted (an implicit one -- the member's tag property is a plain
       * `string` -- cannot drive `s.discriminatedUnion`). `tags[i]` are the
       * values that select `options[i]`: the `mapping` keys naming that
       * member, else the member's component name (OpenAPI's implicit
       * mapping). Absent unless every member is a `$ref`. Read by the native
       * model emitters, which dispatch on it rather than guess by shape.
       */
      declared?: { property: string; tags: readonly (readonly string[])[] } | undefined;
    }
  /**
   * `inner`, or `null`.
   *
   * A wrapper rather than a field flag so nullability applies wherever a type
   * can appear -- a model root, an array item, a response root, a parameter.
   * As a field-only flag, `nullable: true` on a COMPONENT model (the way
   * GitHub spells every nullable relation) was dropped, and the generated
   * client rejected valid `200` responses with `Expected object, received null`.
   */
  | { kind: "nullable"; inner: IrType };

/** A JSON scalar an `enum` / `const` can hold. */
export type IrLiteral = string | number | boolean | null;

export interface IrStringType {
  kind: "string";
  format?: StringFormat | undefined;
  minLength?: number | undefined;
  maxLength?: number | undefined;
  pattern?: string | undefined;
}

export interface IrNumberType {
  kind: "number";
  integer: boolean;
  minimum?: number | undefined;
  maximum?: number | undefined;
  /** Strict bounds. 3.0's boolean form is normalized to these numbers. */
  exclusiveMinimum?: number | undefined;
  exclusiveMaximum?: number | undefined;
  multipleOf?: number | undefined;
  /**
   * The value may arrive as a `bigint`, and must be accepted as the number it
   * denotes. Set on every non-int64 number under `int64: 'bigint'`: the
   * lossless JSON decoder turns ANY integer past 2^53 - 1 into a `bigint`, and
   * a plain `number` field (a `double` a Go server wrote as
   * `100000000000000000000`) has to read it back as the double `JSON.parse`
   * would have produced -- not reject it.
   */
  acceptsBigInt?: true | undefined;
}

/**
 * A 64-bit integer carried as a `bigint`. Bounds are the spec's own numbers;
 * one past 2^53 - 1 was already rounded when the SPEC was parsed, so the input
 * layer drops it rather than enforce a bound off by one.
 */
export interface IrBigIntType {
  kind: "bigint";
  minimum?: number | undefined;
  maximum?: number | undefined;
  exclusiveMinimum?: number | undefined;
  exclusiveMaximum?: number | undefined;
  multipleOf?: number | undefined;
}

export interface IrArrayType {
  kind: "array";
  items: IrType;
  minItems?: number | undefined;
  maxItems?: number | undefined;
  uniqueItems?: boolean | undefined;
}

/** Formats Lathe understands. Anything else degrades to a plain string. */
export type StringFormat =
  "email" | "uri" | "uuid" | "date" | "date-time" | "binary";

export interface IrField {
  name: string;
  /** Nullability lives on the type (`kind: 'nullable'`), like everywhere else. */
  type: IrType;
  required: boolean;
  /** From the spec's `description`/`title` — becomes `withField` metadata. */
  doc?: string | undefined;
  /** Spec `example`, used by the mock emitter and rendered into JSDoc. */
  example?: unknown;
  /**
   * Server-assigned (`readOnly`) / client-only (`writeOnly`). The input layer
   * uses these to derive the REQUEST and RESPONSE shapes of a model; by the
   * time emitters see the document, a request type carries no readOnly field
   * and a response type no writeOnly one.
   */
  readOnly?: boolean | undefined;
  writeOnly?: boolean | undefined;
  /** `deprecated: true` in the spec — rendered as a `@deprecated` JSDoc tag. */
  deprecated?: boolean | undefined;
}

/** A named top-level model — one generated schema + one generated type. */
export interface IrModel {
  name: string;
  type: IrType;
  doc?: string | undefined;
  /** `deprecated: true` on the component schema. */
  deprecated?: boolean | undefined;
  /**
   * Where the model came from in the input document. Present for a model the
   * spec DECLARED (`components.schemas.<name>`); absent for one Lathe
   * synthesized (a hoisted recursive schema, a request/response split).
   */
  source?: IrModelSource | undefined;
  /**
   * The name before the TypeScript identifier rules made `name` of it
   * (`typeStem`): the spec's name in PascalCase, without TypeScript's `_` for a
   * global or keyword, its `Model` for a name the emitted TypeScript binds, or
   * the number that tells two TypeScript names apart (`Error`, never `Error_` /
   * `Error_2`). An emitter for ANOTHER language names the model from this by its
   * own rules. `naming.model` sets it to the chosen name. Absent on a document a
   * plugin built: `name` is used then.
   */
  stem?: string | undefined;
}

/** A declared model's identity in the input document. */
export interface IrModelSource {
  /** The spec's own key, verbatim (`pet-owner`, not `PetOwner`). */
  name: string;
  /** RFC 6901 pointer to the schema (`#/components/schemas/pet-owner`). */
  at: string;
}

/** An operation's identity in the input document. */
export interface IrOperationSource {
  /** The spec's `operationId`, verbatim; absent when Lathe derived one. */
  operationId?: string | undefined;
  /** The spec's path, verbatim — OpenAPI form, `/pets/{petId}`. */
  path: string;
  /** Every tag the spec gives the operation, in order (the IR `tag` is the first). */
  tags: readonly string[];
  /** RFC 6901 pointer to the operation (`#/paths/~1pets/get`). */
  at: string;
}

/** How strictly a generated client validates one response — see `LatheSection.responseValidation`. */
export type IrValidateMode = "strict" | "warn" | "off";

export type HttpMethod =
  "GET" | "POST" | "PUT" | "PATCH" | "DELETE" | "HEAD" | "OPTIONS";

export interface IrParam {
  name: string;
  type: IrType;
  required: boolean;
  doc?: string | undefined;
  /** `deprecated: true` on the parameter. */
  deprecated?: boolean | undefined;
  /**
   * The spec's example value — the parameter's own `example`, the first of its
   * `examples`, or its schema's `example`. Rendered into the generated
   * `@example` and used as a preview argument, so it is only kept when it is
   * a JSON value; whether it satisfies the type is the consumer's check.
   */
  example?: unknown;
  /**
   * OpenAPI serialization for a QUERY parameter, verbatim from the spec.
   * Absent means the spec's default (`form`, exploded). Emitters decide what
   * that means for the runtime they target.
   */
  style?:
    "form" | "spaceDelimited" | "pipeDelimited" | "tabDelimited" | "deepObject" | undefined;
  explode?: boolean | undefined;
}

/**
 * How a request body travels on the wire.
 *
 * The IR used to carry only a TYPE, so every body went out as `json:` -- and
 * Stripe (611 of 612 mutations) and Twilio accept only form encoding.
 */
export type BodyEncoding = "json" | "form" | "multipart" | "text" | "binary";

/** One property's serialization in a form body — OpenAPI's Encoding Object. */
export interface IrFieldEncoding {
  style?:
    "form" | "deepObject" | "spaceDelimited" | "pipeDelimited" | "tabDelimited" | undefined;
  explode?: boolean | undefined;
}

export interface IrBody {
  /** The chosen media type, verbatim (`application/x-www-form-urlencoded`). */
  mediaType: string;
  encoding: BodyEncoding;
  /**
   * The body's shape. For `text` a string; for `binary` a `binary`-format
   * string (the emitters render it as a Blob in request position).
   */
  type: IrType;
  /** `form` only: per-property serialization, when the spec declares any. */
  fieldEncoding?: Readonly<Record<string, IrFieldEncoding>> | undefined;
  /**
   * `requestBody.required` — OpenAPI defaults it to FALSE, so a body the spec
   * does not mark required is optional at the call site.
   */
  required: boolean;
  /** The media type's `example`, or the first of its `examples`. */
  example?: unknown;
}

/** One API operation — the unit every emitter iterates. */
export interface IrOperation {
  /** Stable, unique, already a valid identifier (`getUserById`). */
  id: string;
  method: HttpMethod;
  /** Pyreon-shaped path: `/users/:id`, NOT OpenAPI's `/users/{id}`. */
  path: string;
  /**
   * The operation's OWN server, when its operation- or path-level `servers`
   * differ from the document's. Absolute; a config `baseUrl` does not
   * override it.
   */
  baseUrl?: string | undefined;
  /** Grouping key from the spec's first tag; `default` when untagged. */
  tag: string;
  /**
   * One-line headline: the spec's `summary`, else its `description`.
   */
  summary?: string | undefined;
  /**
   * The spec's `description`, when it adds something to `summary` (present
   * and different). Rendered as the body of the generated JSDoc.
   */
  description?: string | undefined;
  /** `deprecated: true` on the operation. */
  deprecated?: boolean | undefined;
  /** The operation's `externalDocs`, when it has a URL. */
  externalDocs?: { url: string; description?: string | undefined } | undefined;
  pathParams: readonly IrParam[];
  queryParams: readonly IrParam[];
  /**
   * Header parameters, keyed by their wire name. `Accept`, `Content-Type` and
   * `Authorization` are never here: OpenAPI says a header parameter with one
   * of those names SHALL be ignored (the client and the security scheme own
   * them).
   */
  headerParams: readonly IrParam[];
  /** Cookie parameters, keyed by their wire name. */
  cookieParams: readonly IrParam[];
  /** Request body, when the operation takes one. */
  body?: IrBody | undefined;
  /** The 2xx response type. `undefined` means no content. */
  response?: IrType | undefined;
  /**
   * Typed ERROR responses: every `4xx` / `5xx` / `4XX` / `default` response
   * with a JSON body, in status-key order (exact codes, then ranges, then
   * `default`). Emitted as the endpoint's `errors` schemas, so a rejection's
   * `body` is validated and typed by status. A `default` chosen as the
   * SUCCESS response (no 2xx declared) is not repeated here.
   */
  errors?: readonly IrErrorResponse[] | undefined
  /**
   * The media type the response was read from, when it is NOT JSON
   * (`text/plain`, `image/png`, `text/event-stream`). Absent for JSON and for
   * no content. Decides how the client DECODES the body — see
   * `core/media.ts`.
   */
  responseMedia?: string | undefined;
  /**
   * The operation also (or only) answers as a STREAM of events — Server-Sent
   * Events or NDJSON. Read from a streaming media type in the 2xx response, or
   * declared with the `streams` config. Emitted as `<op>Stream` (an async
   * iterator of validated events) and `use<Op>Stream` (signals).
   */
  stream?: IrStream | undefined;
  /**
   * How to page through this operation — declared, never guessed. From the
   * `x-pyreon-pagination` spec extension or the `pagination` config entry.
   */
  pagination?: IrPagination | undefined;
  /** Where this operation came from in the input document. */
  source?: IrOperationSource | undefined;
  /*
   * OUTPUT DIRECTIVES. Not facts about the API but decisions about the code
   * generated for it, set by the config (`operations`, `naming`) or by a
   * plugin's `transformDocument`, and read by every emitter. Absent means the
   * default, so an IR built by hand or by an older plugin behaves as before.
   */
  /**
   * The name of this operation's query / mutation hook. `false` generates no
   * hook at all (nor a preview component, nor a native data component); the
   * endpoint is still emitted. Absent: `use<Id>`.
   */
  hook?: string | false | undefined;
  /** This operation's response validation, overriding the client-wide mode. */
  validate?: IrValidateMode | undefined;
  /**
   * The output GROUP — the file stem under `endpoints/` and `queries/`.
   * Absent: derived from the tag (or, untagged, from the path).
   */
  group?: string | undefined;
}

/**
 * A streaming response, described by what ONE event carries.
 *
 * `event` is the type of an SSE event's `data` (JSON-decoded unless `data` is
 * `text`) or of one NDJSON line. OpenAPI 3.2's `itemSchema` states it
 * directly; before 3.2 the media type's `schema` is read as the event type,
 * which is how streaming APIs have described themselves in practice.
 */
export interface IrStream {
  format: "sse" | "ndjson";
  /** The media type the stream is requested with (`Accept`). */
  media: string;
  event: IrType;
  /** SSE only: `text` passes each event's `data` through as a string. */
  data: "json" | "text";
}

/** One typed error response. */
export interface IrErrorResponse {
  /** The spec's response key, verbatim in meaning: `'404'`, `'4XX'` or `'default'`. */
  status: string
  type: IrType
}

/**
 * An EXPLICIT pagination declaration. Paths are dotted property paths into the
 * response (`meta.next_cursor`); an empty path means the response itself.
 *
 * - `cursor`   — the next value is read from `next`; nullish/empty ends it.
 * - `lastItem` — the next value is `items[last][field]` (Stripe's
 *                `starting_after`); an empty page ends it.
 * - `offset`   — the next value is the current one plus the page's length.
 * - `page`     — the next value is the current one plus one.
 *
 * `hasMore`, when given, is a boolean path that ends paging when `false`.
 */
export type IrPagination =
  | {
      kind: "cursor";
      param: string;
      next: string;
      hasMore?: string | undefined;
    }
  | {
      kind: "lastItem";
      param: string;
      items: string;
      field: string;
      hasMore?: string | undefined;
    }
  | {
      kind: "offset";
      param: string;
      items: string;
      hasMore?: string | undefined;
      initial?: number | undefined;
    }
  | {
      kind: "page";
      param: string;
      items: string;
      hasMore?: string | undefined;
      initial?: number | undefined;
    };

/**
 * One `components.securitySchemes` entry, reduced to how a CLIENT applies it.
 *
 * `oauth2` and `openIdConnect` reduce to `bearer`: whatever flow obtained the
 * token, a request carries it as `Authorization: Bearer …`, which is the only
 * part a generated client participates in.
 */
export type IrSecurityScheme =
  | { name: string; kind: "bearer"; doc?: string | undefined }
  | { name: string; kind: "basic"; doc?: string | undefined }
  | {
      name: string;
      kind: "apiKey";
      in: "header" | "query" | "cookie";
      /** The header / query parameter / cookie NAME the key travels in. */
      param: string;
      doc?: string | undefined;
    };

/**
 * A request the API SENDS rather than receives: a 3.1 `webhooks` entry, or an
 * operation's `callbacks` entry. A client never makes these calls -- a server
 * the user runs receives them -- so they are not operations; what a
 * generator can usefully give is the PAYLOAD's type and schema.
 */
export interface IrWebhook {
  kind: 'webhook' | 'callback'
  /**
   * Unique key: the webhook's name, or `<operationId>.<callbackName>`; a
   * method is appended (`.post`) only when one entry declares several.
   */
  name: string
  method: HttpMethod
  /** A callback's URL expression, verbatim (`{$request.body#/callbackUrl}`). */
  expression?: string | undefined
  summary?: string | undefined
  /** The body the API sends. Absent when the request carries none. */
  payload?: IrType | undefined
  /** The payload's media type, when there is one. */
  mediaType?: string | undefined
}

export interface IrDocument {
  title: string;
  version: string;
  /** From `servers[0].url`; `''` when the spec declares none. */
  baseUrl: string;
  /** `components.securitySchemes`, in spec-key order. Absent when there are none. */
  securitySchemes?: readonly IrSecurityScheme[] | undefined
  models: readonly IrModel[]
  operations: readonly IrOperation[]
  /** Webhooks and callbacks, in document order. Absent when there are none. */
  webhooks?: readonly IrWebhook[] | undefined
  /**
   * Everything the input layer dropped, with a reason. Surfaced by the CLI and
   * counted by the gate — a spec feature Lathe cannot represent is a REPORTED
   * loss, never a silent one.
   */
  notes: readonly IrNote[];
}

/** Stable, greppable class of a {@link IrNote}. */
export type IrNoteCode =
  | 'unsupported-schema'
  | 'unsupported-ref'
  | 'duplicate-key'
  | 'unsupported-method'
  | 'cyclic-ref'
  | 'no-finite-value'
  | 'unsupported-const'
  | 'int64-precision'
  | 'int64-native'
  | 'native-free-form-json'
  | 'native-large-schema'
  | 'missing-operation-id'
  | 'multiple-content-types'
  | 'no-servers'
  | 'unsupported-parameter'
  | 'parameter-serialization'
  | 'unsupported-security'
  | 'response-headers'
  | 'error-responses'
  | 'other-success-responses'
  | 'body-on-get'
  | 'invalid-pagination'
  | 'extra-tags'
  | 'numeric-version'
  | 'stream-event'
  | 'invalid-stream'
  /** Added by a third-party plugin's `transformDocument`. */
  | 'plugin'
  | 'swagger2-converted'
  | 'swagger2-lossy'
  | 'webhooks'

/**
 * What a note means for the generated client.
 *
 * - `loss` — the spec says something the generated code does NOT honour: a
 *   parameter it cannot send, a header it cannot read, a constraint it does not
 *   enforce. These are the notes to read.
 * - `choice` — Lathe picked among equivalent readings (JSON over XML, the first
 *   tag). Nothing the spec requires is lost;
 *   the note records WHICH reading, for the reader who wonders.
 *
 * Keeping them under separate severities is what lets the report lead with the
 * losses: Petstore 3 produced 17 notes and 16 were "picked JSON over XML",
 * which buried the one real loss under a wall of benign ones.
 */
export type IrNoteSeverity = "loss" | "choice";

/**
 * Severity per code. A `Record` over the code union, so a new code cannot be
 * added without deciding which kind it is -- the compiler refuses the map.
 */
export const NOTE_SEVERITY: Readonly<Record<IrNoteCode, IrNoteSeverity>> = {
  'unsupported-schema': 'loss',
  'unsupported-ref': 'loss',
  // A JSON object with a key written twice: `JSON.parse` keeps the LAST, so
  // whatever the first said (a whole schema, a response) is gone.
  'duplicate-key': 'loss',
  // An operation on a method `fetch` refuses to send (`trace`).
  'unsupported-method': 'loss',
  'cyclic-ref': 'loss',
  // A model no JSON satisfies (it requires itself), or none small enough to
  // write down: it has no fixture, and usually the spec forgot an optional.
  'no-finite-value': 'loss',
  'unsupported-const': 'loss',
  'int64-precision': 'loss',
  // `int64: 'bigint'` is web-only: PMTC has no bigint, so the native modules
  // keep decoding int64 as the platform integer (see the note's text).
  'int64-native': 'loss',
  // A free-form JSON value (`{}`, `type: object`, `additionalProperties: true`)
  // in a model a native module declares: PMTC has no type that decodes
  // arbitrary JSON, so that model does not build for iOS / Android.
  'native-free-form-json': 'loss',
  // zod on native: a schema too large to nest the models it refers to names them, and PMTC does not check those fields.
  'native-large-schema': 'loss',
  'missing-operation-id': 'choice',
  'multiple-content-types': 'choice',
  'no-servers': 'loss',
  'unsupported-parameter': 'loss',
  'parameter-serialization': 'loss',
  'unsupported-security': 'loss',
  'response-headers': 'loss',
  'error-responses': 'loss',
  'other-success-responses': 'loss',
  'body-on-get': 'loss',
  'invalid-pagination': 'loss',
  'extra-tags': 'choice',
  'numeric-version': 'choice',
  // How a streaming response's event type was read — which schema, or that
  // none was declared (events then arrive as `unknown`).
  'stream-event': 'choice',
  'invalid-stream': 'loss',
  // A plugin reports what IT could not honour; that is a loss by default.
  plugin: 'loss',
  // The conversion itself loses nothing; `swagger2-lossy` names what it did.
  'swagger2-converted': 'choice',
  'swagger2-lossy': 'loss',
  // Typed (payload schemas + handler types); not a call the CLIENT makes.
  webhooks: 'choice',
}

/** The severity of a note, from its code. */
export function noteSeverity(note: Pick<IrNote, "code">): IrNoteSeverity {
  return NOTE_SEVERITY[note.code];
}

export interface IrNote {
  /** Stable, greppable class an agent or a gate can branch on. */
  code: IrNoteCode;
  message: string;
  /**
   * RFC 6901 JSON pointer into the source document (`#/paths/~1pets/get`).
   * `/` and `~` inside a segment are escaped, so the pointer resolves -- a raw
   * path key used to produce `#/paths//pets/get`, which points nowhere.
   */
  at: string;
}

/** Where an operation can run once generated. Decided by {@link verify}. */
export type Reach = "web+native" | "web-only";

/** What the generated code of one operation reaches. */
export interface OperationReach {
  reach: Reach;
  /** Why it is `web-only`. */
  reason?: string;
  /** The optional parameters its native component does not send, by name. */
  leftOut?: readonly string[];
}
