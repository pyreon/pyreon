/**
 * `StringSchema` — chainable string validator.
 *
 * Built-in checks: `min`, `max`, `length`, `regex`, `email`, `url`,
 * `uuid`, `iso.date`, `iso.dateTime`, `iso.time`, `startsWith`,
 * `endsWith`, `includes`, `toLowerCase`, `toUpperCase`, `trim`,
 * `nonEmpty`.
 *
 * Each method appends an Op to `_ops` and returns `this` for chaining.
 * The compiler in `core/schema.ts` runs every check in order.
 */

import { typeIssue } from '../core/issue'
import type { CheckOpts, Op, ParseCtx } from '../core/ops'
import { makeFormatResolver, type FormatValidator } from '../core/registry'
import { Schema as SchemaBase, attachCheck, makeCheckIssue, type Schema } from '../core/schema'

// ─── Email precision tiers (server/client split) ──────────────────────
// `.email()` defaults to the 'standard' tier — the modern consensus regex
// (matches Zod 4 / Valibot): requires a 2+ char TLD, rejects leading and
// consecutive dots. Three tiers trade permissiveness for strictness so a
// server can validate more strictly than the client. The heavier tier is
// still just a regex + a length check (a few hundred bytes), so it never
// bloats a client bundle the way a DNS-MX / disposable-domain check would;
// for *those* heavier server-only checks, compose `.refine()` server-side
// (a `@pyreon/validate/server` async validator is the documented next step).
//   - 'html5'    — exactly what the browser's <input type=email> accepts
//                  (lenient: allows a single-char TLD like a@b.c).
//   - 'standard' — DEFAULT. Zod-4-grade: 2+ char alpha TLD, no leading /
//                  consecutive dots.
//   - 'rfc5322'  — 'standard' + RFC 5321 length limits (local <=64,
//                  domain <=255, total <=254). For server-authoritative checks.
//
// INTERNATIONALISED DOMAINS (IDN) pass at every tier, in BOTH forms:
//   - Unicode (`jan@müller.de`, `a@пример.рф`): wherever a tier's ASCII grammar
//     admits a letter or digit, a domain label also admits any Unicode letter
//     (`\p{L}`) or decimal digit (`\p{Nd}`); a combining mark (`\p{M}`) and the
//     joiners ZWNJ / ZWJ (U+200C / U+200D) are admitted anywhere except the
//     start of a label. The IDNA label separators U+3002 `。`, U+FF0E `．` and
//     U+FF61 `｡` separate labels like `.` (UTS 46 maps them to `.`).
//   - punycode / A-label (`jan@xn--mller-kva.de`, `a@xn--e1afmkfd.xn--p1ai`) —
//     what Chromium's `<input type=email>.value` returns for an IDN. A label
//     already admitted `xn--…`; the TLD now admits an A-label too
//     (`xn--` + alnum, `-` inside, not trailing), beside the 2+ letter TLD.
// Approximations, documented rather than hidden: the CONTEXTJ rule (a joiner
// only after a virama) and the bidi rules of IDNA 2008 are not checked — the
// grammar is a SUPERSET of valid IDNs, never stricter. DNS length limits are
// checked on the label as WRITTEN (`rfc5322`: every label ≤ 63 code points,
// exact for an ASCII / punycode label; a Unicode label's punycode form can be
// longer than its code-point count, so an overlong IDN label may pass).
// The LOCAL part stays ASCII (an SMTPUTF8 mailbox name is out of scope).
//
// On all-ASCII input the only verdict changes against the pre-IDN grammar are
// listed and locked in `email-scan-equivalence.test.ts`: a punycode TLD now
// passes (`standard` / `rfc5322`), and `rfc5322` refuses a label over 63
// characters. The same grammar is lowered verbatim to Swift and Kotlin
// (`@pyreon/validation`'s native plugin, `email-rule.ts`) and to the compiled
// validator emit (`@pyreon/compiler`'s `validate-emit.ts`, locked equal by
// `email-precision.test.ts`).
export type EmailPrecision = 'html5' | 'standard' | 'rfc5322'

/**
 * HTML5 `<input type=email>` WHATWG pattern — lenient (allows 1-char TLD) —
 * with Unicode domain labels and IDNA separators (see the IDN note above).
 */
export const EMAIL_HTML5_RE =
  /^[a-zA-Z0-9.!#$%&'*+/=?^_`{|}~-]+@[\p{L}\p{Nd}](?:[\p{L}\p{M}\p{Nd}\u200C-\u200D-]{0,61}[\p{L}\p{M}\p{Nd}])?(?:[.\u3002\uFF0E\uFF61][\p{L}\p{Nd}](?:[\p{L}\p{M}\p{Nd}\u200C-\u200D-]{0,61}[\p{L}\p{M}\p{Nd}])?)*$/u

// Email RFC 5322 isn't fully parseable by regex; the 'standard' default
// below is the modern consensus (Zod 4 / Valibot) — requires a 2+ char
// alpha TLD, forbids leading / consecutive dots. Replaces the pre-2026-06
// loose `^[^\s@]+@[^\s@]+\.[^\s@]+$`, which wrongly accepted `a@b.c` (and
// most garbage) — looser than every other major validator. Domain labels,
// separators and the TLD admit both IDN forms (see the IDN note above).
export const EMAIL_RE =
  /^(?!\.)(?!.*\.\.)([A-Za-z0-9_'+\-.]*)[A-Za-z0-9_+-]@([\p{L}\p{Nd}][\p{L}\p{M}\p{Nd}\u200C-\u200D-]*[.\u3002\uFF0E\uFF61])+(?:\p{L}[\p{L}\p{M}]+|[Xx][Nn]--[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?)$/u

/** The IDNA label separators (`.` and the three full stops UTS 46 maps to it). */
const EMAIL_LABEL_SEP_RE = /[.\u3002\uFF0E\uFF61]/

/**
 * A punycode (A-label) TLD at `v[start..]`: `xn--` (any case), then an alnum,
 * then alnum / `-`, not ending in `-`. The caller has already checked every
 * char is alnum or `-`.
 */
function isPunycodeTld(v: string, start: number): boolean {
  const len = v.length
  if (len - start < 5) return false
  const x = v.charCodeAt(start) | 32
  const n = v.charCodeAt(start + 1) | 32
  if (x !== 120 /* x */ || n !== 110 /* n */) return false
  if (v.charCodeAt(start + 2) !== 45 || v.charCodeAt(start + 3) !== 45) return false
  return v.charCodeAt(start + 4) !== 45 && v.charCodeAt(len - 1) !== 45
}

// ─── Table-driven email scanner (the hot 'standard' path) ─────────────────
// Byte-identical verdict to EMAIL_RE (locked by the exhaustive + fuzz
// differential in `email-scan-equivalence.test.ts`), ~1.6× faster: the regex
// pays the `(?!.*\.\.)` whole-string lookahead + a capturing-group pass; the
// scanner is one linear charcode walk over a 128-slot bitflag table. The
// email check is THE hot format in real payloads (it sits inside the bench's
// object rows too), so it gets the hand-tuned path; every other format stays
// a regex. Bitflags: 1 = local char `[A-Za-z0-9_'+-]`, 2 = local END char
// (local minus `'`), 4 = alpha (TLD), 8 = alnum (label start), 16 = label
// char (alnum + `-`).
const EMAIL_CT = new Uint8Array(128)
for (let c = 48; c <= 57; c++) EMAIL_CT[c] = 1 | 2 | 8 | 16 // 0-9
for (let c = 65; c <= 90; c++) EMAIL_CT[c] = 1 | 2 | 4 | 8 | 16 // A-Z
for (let c = 97; c <= 122; c++) EMAIL_CT[c] = 1 | 2 | 4 | 8 | 16 // a-z
EMAIL_CT[95] = 1 | 2 // _
EMAIL_CT[43] = 1 | 2 // +
EMAIL_CT[45] = 1 | 2 | 16 // -
EMAIL_CT[39] = 1 // '

/**
 * Linear-scan equivalent of `EMAIL_RE.test(value)` — same grammar:
 * local part = `[A-Za-z0-9_'+-.]` runs with no leading/consecutive dots,
 * last char before `@` in `[A-Za-z0-9_+-]`; domain = 1+ labels
 * (`[A-Za-z0-9][A-Za-z0-9-]*` + `.`) then an alpha TLD of 2+ chars or a
 * punycode `xn--` TLD.
 * A charcode > 127 indexes past the table -> `undefined & flag` is falsy: in
 * the LOCAL part that rejects (the local part is ASCII-only, as in the regex);
 * in the DOMAIN it hands the whole verdict to EMAIL_RE, whose Unicode label
 * classes decide an internationalised domain.
 */
function isEmailStandard(v: string): boolean {
  const len = v.length
  let i = 0
  let prev = 0 // previous local charcode; 0 = at start (leading dot illegal)
  let c = 0
  for (; i < len; i++) {
    c = v.charCodeAt(i)
    if (c === 64 /* @ */) break
    // One table load decides every ordinary local char; only a char outside
    // the local set (the dot, or a reject) takes the second branch.
    if (!((EMAIL_CT[c]! & 1) as number)) {
      if (c !== 46 /* . */ || prev === 0 || prev === 46) return false // bad char, leading or consecutive dot
    }
    prev = c
  }
  // Non-empty local, an `@` present, last local char in the END set.
  if (i === 0 || i >= len || !((EMAIL_CT[prev]! & 2) as number)) return false
  i++ // skip @
  let segStart = i
  let lastDot = -1
  // AND of the current label's char flags: bit 4 survives iff every char of
  // the label is alpha, so the TLD verdict needs no second pass.
  let seg = 4
  for (; i < len; i++) {
    c = v.charCodeAt(i)
    if (c === 46 /* . */) {
      if (i === segStart) return false // empty label
      lastDot = i
      segStart = i + 1
      seg = 4
    } else {
      const f = EMAIL_CT[c]! as number
      if (!(f & 16)) {
        // A non-ASCII domain char: an internationalised label (`müller.de`).
        // The Unicode grammar lives in EMAIL_RE; the ASCII hot path above
        // never reaches this branch, so it pays nothing for IDN support.
        if (c > 127) return EMAIL_RE.test(v)
        return false // label char: alnum | -
      }
      if (i === segStart && !(f & 8)) return false // label starts alnum
      seg &= f
    }
  }
  if (lastDot === -1) return false // at least one dot in the domain
  if (len - segStart < 2) return false // TLD >= 2 chars
  // TLD alpha-only, or a punycode A-label (`xn--p1ai`).
  return (seg & 4) !== 0 || isPunycodeTld(v, segStart)
}

/**
 * Validate an email string at the given precision. Pure + allocation-free
 * on the hot path. Exported so the server tier / custom checks can reuse it.
 */
export function validateEmail(value: string, precision: EmailPrecision = 'standard'): boolean {
  if (precision === 'html5') return EMAIL_HTML5_RE.test(value)
  if (!isEmailStandard(value)) return false
  if (precision === 'rfc5322') {
    if (value.length > 254) return false // RFC 5321 total length
    const at = value.lastIndexOf('@')
    if (at > 64) return false // local part > 64 chars
    if (value.length - at - 1 > 255) return false // domain > 255 chars
    // DNS: every label ≤ 63 (code points of the label as written — exact for
    // an ASCII / punycode label, see the IDN note).
    for (const label of value.slice(at + 1).split(EMAIL_LABEL_SEP_RE)) {
      if (label.length > 63 && [...label].length > 63) return false
    }
  }
  return true
}

// http(s) only, by design: a `url()` field is almost always a link a UI will
// render, and admitting arbitrary schemes would let `javascript:` / `data:`
// through. The host needs at least ONE non-separator character (`https://a` is
// a valid URL — the previous `[^…].` form demanded two).
export const URL_RE = /^https?:\/\/[^\s/$.?#][^\s]*$/i
/**
 * An RFC 3986 ABSOLUTE URI: `scheme ":" rest`, the scheme a letter followed by
 * letters, digits, `+`, `-` or `.`, and no whitespace anywhere. Deliberately a
 * SHAPE check, like `URL_RE`: `mailto:a@b.co`, `urn:isbn:0451`,
 * `git:git.example.com/o/r.git` pass; `/relative`, `not a uri` and `` fail.
 * The scheme is captured so `.url({ protocol })` can test it.
 */
export const URI_RE = /^([A-Za-z][A-Za-z0-9+.-]*):\S*$/

/**
 * The `.url({ protocol })` predicate: an absolute URI whose scheme (without the
 * colon, as zod's `protocol` option reads it) matches `protocol`.
 */
export function uriWithProtocol(protocol: RegExp): (value: string) => boolean {
  return (value: string): boolean => {
    const m = URI_RE.exec(value)
    if (m === null) return false
    // A global/sticky regex carries `lastIndex` between calls; reset so the
    // verdict never depends on the previous value tested.
    protocol.lastIndex = 0
    return protocol.test(m[1] as string)
  }
}

/** Options for `.url()` — {@link CheckOpts} plus the scheme filter. */
export interface UrlOpts extends CheckOpts {
  /**
   * Accept any absolute URI whose SCHEME (no colon) matches this — the same
   * option, with the same meaning, as zod 4's `z.url({ protocol })`.
   *
   * Omitted, `.url()` accepts `http`/`https` only, as it always has: a URL
   * field is most often a link that gets rendered, and accepting every scheme
   * by default would admit `javascript:` and `data:` into code that relied on
   * this check to keep them out.
   *
   * @example
   * s.string().url({ protocol: /^https?$/ })          // today's default, spelled out
   * s.string().url({ protocol: /^[a-z][a-z0-9+.-]*$/i }) // any RFC 3986 scheme
   * s.string().url({ protocol: /^(https|mailto)$/ })  // links and mail
   */
  readonly protocol?: RegExp | undefined
}
// RFC 9562: versions 1–8 (v6/v7/v8 are current practice — v7 is the sortable
// database-key default) with the RFC variant, plus the special nil and max
// UUIDs. Mirrored verbatim in `@pyreon/compiler`'s `validate-emit.ts`.
export const UUID_RE =
  /^(?:[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}|00000000-0000-0000-0000-000000000000|ffffffff-ffff-ffff-ffff-ffffffffffff)$/i
// Modern ID / encoding formats (match Zod 4 / Valibot leniency).
// cuid2: lowercase alphanumeric, must start with a letter (the cuid2 spec).
export const CUID2_RE = /^[a-z][0-9a-z]+$/
// ulid: Crockford base32, exactly 26 chars (case-insensitive).
export const ULID_RE = /^[0-9A-HJKMNP-TV-Z]{26}$/i
// nanoid: URL-safe alphabet (A-Za-z0-9_-), any length (matches Zod 4).
export const NANOID_RE = /^[A-Za-z0-9_-]+$/
// emoji: one-or-more emoji code points (Unicode property escapes). One character class,
// so a code point matches in a single way and the check takes linear time.
export const EMOJI_RE = /^[\p{Extended_Pictographic}\p{Emoji_Component}]+$/u
// base64: standard alphabet with optional `=` padding, length a multiple of 4.
export const BASE64_RE = /^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/
// jwt: three base64url segments separated by dots (header.payload.signature).
export const JWT_RE = /^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/
// cuid (v1, distinct from cuid2): starts with `c`, then 8+ non-space/non-dash.
export const CUID_RE = /^c[^\s-]{8,}$/i
// base64url: URL-safe alphabet (`A-Za-z0-9_-`) with optional `=` padding.
export const BASE64URL_RE = /^[A-Za-z0-9_-]+={0,2}$/
// ISO 8601 duration (`P…`). Forbids bare `P` / trailing `T`; linear (no
// catastrophic backtracking — every group is `\d+` + a fixed unit letter).
export const DURATION_RE =
  /^P(?!$)(?:\d+Y)?(?:\d+M)?(?:\d+W)?(?:\d+D)?(?:T(?!$)(?:\d+H)?(?:\d+M)?(?:\d+(?:\.\d+)?S)?)?$/
// E.164 phone: `+` then 1–15 digits, first non-zero.
export const E164_RE = /^\+[1-9]\d{1,14}$/
export const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/
export const ISO_DATETIME_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})?$/
export const ISO_TIME_RE = /^\d{2}:\d{2}:\d{2}(?:\.\d+)?$/

// ─── Lightweight (client) format validators ────────────────────────────
// Small + fast + in-bundle. The server upgrades phone (and email) to
// superior validators via `@pyreon/validate/server` — these are the
// client defaults the registry falls back to.

const IPV4_RE = /^(?:(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)\.){3}(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)$/
const PHONE_SEP_RE = /[\s().-]/g
const PHONE_E164_RE = /^\+?[1-9]\d{6,14}$/

/** Lightweight phone check — normalize common separators, then E.164 shape. */
export function validatePhone(value: string): boolean {
  return PHONE_E164_RE.test(value.replace(PHONE_SEP_RE, ''))
}

const IPV6_GROUP_RE = /^[0-9a-fA-F]{1,4}$/

/**
 * IPv6 (RFC 4291 text form) — a split-based parser rather than a regex. The
 * previous alternation regex enumerated only four shapes and rejected ordinary
 * compressed addresses (`2001:db8::1:2`, `fe80::1:2:3`) and every embedded-IPv4
 * form (`::ffff:192.0.2.1`); a complete regex for the grammar is the
 * variable-quantifier shape ReDoS scanners flag. Linear, allocation-light.
 */
export function isIPv6(value: string): boolean {
  if (value.length < 2 || value.length > 45) return false
  const lastColon = value.lastIndexOf(':')
  if (lastColon === -1) return false
  let groups = 8
  let head = value
  // Embedded IPv4 in the last 32 bits (`::ffff:192.0.2.1`) — counts as 2 groups.
  if (value.indexOf('.', lastColon) !== -1) {
    if (!IPV4_RE.test(value.slice(lastColon + 1))) return false
    groups = 6
    head = value.slice(0, lastColon + 1)
    // Keep a trailing `::` (it IS the compression); drop a lone separator.
    if (!head.endsWith('::')) head = head.slice(0, -1)
  }
  const dbl = head.indexOf('::')
  if (dbl === -1) {
    const parts = head.split(':')
    if (parts.length !== groups) return false
    for (const p of parts) if (!IPV6_GROUP_RE.test(p)) return false
    return true
  }
  if (head.indexOf('::', dbl + 1) !== -1) return false // at most one `::`
  const left = dbl === 0 ? [] : head.slice(0, dbl).split(':')
  const right = dbl + 2 === head.length ? [] : head.slice(dbl + 2).split(':')
  // `::` stands for at least one zero group.
  if (left.length + right.length > groups - 1) return false
  for (const p of left) if (!IPV6_GROUP_RE.test(p)) return false
  for (const p of right) if (!IPV6_GROUP_RE.test(p)) return false
  return true
}

/** IPv4 or IPv6 (sufficient on both client and server). */
export function validateIp(value: string): boolean {
  return IPV4_RE.test(value) || isIPv6(value)
}

/**
 * CIDR — split on the LAST `/`, validate the address half against the vetted
 * `IPV4_RE` / {@link isIPv6} and the prefix half as an in-range integer (0–32 for v4,
 * 0–128 for v6). Split-and-reuse avoids a new variable-quantifier IPv6 regex
 * (the ReDoS-prone shape CodeQL flags).
 */
export function isCidr(value: string): boolean {
  const slash = value.lastIndexOf('/')
  if (slash < 0) return false
  const addr = value.slice(0, slash)
  const prefixStr = value.slice(slash + 1)
  if (!/^\d{1,3}$/.test(prefixStr)) return false
  const prefix = Number(prefixStr)
  if (IPV4_RE.test(addr)) return prefix <= 32
  if (isIPv6(addr)) return prefix <= 128
  return false
}

/** Credit-card: 12–19 digits (separators stripped) + Luhn checksum. */
export function validateCreditCard(value: string): boolean {
  const digits = value.replace(/[\s-]/g, '')
  if (!/^\d{12,19}$/.test(digits)) return false
  let sum = 0
  let dbl = false
  for (let i = digits.length - 1; i >= 0; i--) {
    let d = digits.charCodeAt(i) - 48
    if (dbl) {
      d *= 2
      if (d > 9) d -= 9
    }
    sum += d
    dbl = !dbl
  }
  return sum % 10 === 0
}

/** The `.iso` sub-namespace of a string schema — each check returns the schema. */
export interface IsoChecks<S> {
  /** ISO date, `YYYY-MM-DD`. */
  date(opts?: CheckOpts): S
  /** ISO 8601 date-time. */
  dateTime(opts?: CheckOpts): S
  /** ISO time, `HH:MM:SS`. */
  time(opts?: CheckOpts): S
}

export class StringSchema extends SchemaBase<string> {
  readonly _kind = 'string' as const

  override _compileType(input: unknown, ctx: ParseCtx): unknown {
    if (typeof input !== 'string') {
      ctx.issues.push(typeIssue('string', input, ctx.path))
      return input
    }
    return input
  }

  // ─── Length checks ─────────────────────────────────────────────────

  min(n: number, opts?: CheckOpts): this {
    return this._cloneWith(
      attachCheck({ kind: 'check:string:min', n, opts }, (value, ctx) => {
        if (typeof value !== 'string' || value.length >= n) return
        ctx.issues.push(
          makeCheckIssue(
            'too_small',
            `Must be at least ${n} characters`,
            'validate.string.too-short',
            { min: n, actual: value.length },
            `Must be at least ${n} characters`,
            ctx,
            opts,
          ),
        )
      }),
    )
  }

  max(n: number, opts?: CheckOpts): this {
    return this._cloneWith(
      attachCheck({ kind: 'check:string:max', n, opts }, (value, ctx) => {
        if (typeof value !== 'string' || value.length <= n) return
        ctx.issues.push(
          makeCheckIssue(
            'too_big',
            `Must be at most ${n} characters`,
            'validate.string.too-long',
            { max: n, actual: value.length },
            `Must be at most ${n} characters`,
            ctx,
            opts,
          ),
        )
      }),
    )
  }

  length(n: number, opts?: CheckOpts): this {
    return this._cloneWith(
      attachCheck({ kind: 'check:string:length', n, opts }, (value, ctx) => {
        if (typeof value !== 'string' || value.length === n) return
        ctx.issues.push(
          makeCheckIssue(
            'wrong_size',
            `Must be exactly ${n} characters`,
            'validate.string.wrong-length',
            { length: n, actual: value.length },
            `Must be exactly ${n} characters`,
            ctx,
            opts,
          ),
        )
      }),
    )
  }

  nonEmpty(opts?: CheckOpts): this {
    return this.min(1, opts)
  }

  // ─── Format checks ─────────────────────────────────────────────────

  /**
   * Attach a registry-routed format check (email/url/uuid/…). Builds ONE
   * memoized resolver ({@link makeFormatResolver}) shared by both paths:
   *   - `_checkFn` (interpreter) — pushes the issue with the live `ctx.path`.
   *   - `_pred` (JIT) — the pure `(value) => boolean` predicate the compiled
   *     validator calls on the VALID path (no `ctx`, no path push); the JIT
   *     invokes `_checkFn` only when `_pred` fails, so the valid path never
   *     touches the path array or the issue machinery. `_pred`'s verdict is
   *     the resolver applied to a value the JIT has already type-checked as a
   *     string — byte-identical to `_checkFn`'s "valid" condition.
   * Centralizes the identical `typeof + resolveFormat + makeCheckIssue`
   * shape every format check used to repeat inline.
   */
  private _format(
    kind: Extract<Op, { kind: `check:string:${string}`; opts?: CheckOpts | undefined }>['kind'],
    name: string,
    light: FormatValidator,
    code: string,
    message: string,
    key: string,
    fallback: string,
    opts?: CheckOpts,
    params: Readonly<Record<string, unknown>> = {},
  ): this {
    const resolve = makeFormatResolver(name, light)
    const op = attachCheck({ kind, opts } as Op, (value, ctx) => {
      if (typeof value !== 'string') return
      if (resolve(value)) return
      ctx.issues.push(makeCheckIssue(code, message, key, params, fallback, ctx, opts))
    })
    ;(op as { _pred?: FormatValidator })._pred = resolve
    return this._cloneWith(op)
  }

  /**
   * `.url({ protocol })`: the URI shape resolves through the `uri` registry
   * name (a server may install a stricter parser), and the scheme filter is
   * applied on top, so an installed validator can never widen the schemes the
   * schema author allowed.
   */
  private _formatWithProtocol(protocol: RegExp, opts: UrlOpts | undefined): this {
    const shape = makeFormatResolver('uri', (v: string): boolean => URI_RE.test(v))
    const scheme = uriWithProtocol(protocol)
    const light = (v: string): boolean => shape(v) && scheme(v)
    const op = attachCheck({ kind: 'check:string:url', protocol, opts } as Op, (value, ctx) => {
      if (typeof value !== 'string' || light(value)) return
      ctx.issues.push(
        makeCheckIssue(
          'invalid_format',
          'Invalid URL',
          'validate.string.url',
          { protocol: protocol.source },
          'Invalid URL',
          ctx,
          opts,
        ),
      )
    })
    ;(op as { _pred?: FormatValidator })._pred = light
    return this._cloneWith(op)
  }

  regex(re: RegExp, opts?: CheckOpts): this {
    const op = attachCheck({ kind: 'check:string:regex', re, opts }, (value, ctx) => {
      if (typeof value !== 'string' || re.test(value)) return
      ctx.issues.push(
        makeCheckIssue(
          'invalid_format',
          'Invalid format',
          'validate.string.regex-mismatch',
          { pattern: re.source },
          'Invalid format',
          ctx,
          opts,
        ),
      )
    })
    // JIT predicate: the value is already type-checked as a string at the
    // call site, so the pure `re.test` is the valid-condition (closure runs
    // only on failure → no valid-path issue machinery).
    ;(op as { _pred?: FormatValidator })._pred = (value: string): boolean => re.test(value)
    return this._cloneWith(op)
  }

  /**
   * Validate an email address. Defaults to the `'standard'` precision
   * (Zod-4-grade — 2+ char TLD, no leading/consecutive dots). Pass
   * `{ precision: 'html5' }` for browser-lenient matching, or
   * `{ precision: 'rfc5322' }` for server-authoritative strictness
   * (adds RFC 5321 length limits). The client typically uses the default
   * for fast UX; the server can opt into `'rfc5322'` (and add `.refine()`
   * for DNS / disposable-domain checks) since bundle size doesn't matter
   * server-side.
   */
  /**
   * Validate an email. Lightweight by default (the `precision` regex —
   * what ships to the client). If `@pyreon/validate/server` has been
   * imported, the SAME check automatically uses the superior server
   * validator (strict RFC + disposable-domain list) instead — the
   * client/server split, transparent to the schema. See `EmailPrecision`.
   */
  email(opts?: CheckOpts & { precision?: EmailPrecision }): this {
    const precision = opts?.precision ?? 'standard'
    return this._format(
      'check:string:email',
      'email',
      // 'standard' (the default) hands the scanner itself to the resolver —
      // one call level fewer on every valid parse than the precision switch.
      precision === 'standard' ? isEmailStandard : (v: string): boolean => validateEmail(v, precision),
      'invalid_format',
      'Invalid email',
      'validate.string.email',
      'Invalid email',
      opts,
    )
  }

  /**
   * Validate a phone number. Lightweight by default — a normalized E.164
   * shape check (`+?` then 7–15 digits; common separators stripped). This
   * is what ships to the client. The server (`@pyreon/validate/server`)
   * upgrades the SAME check to superior region-aware / `libphonenumber`-
   * grade validation, which never enters the client bundle. The textbook
   * client/server-split format: full phone validation is far too heavy to
   * ship to the browser.
   */
  phone(opts?: CheckOpts): this {
    return this._format(
      'check:string:phone',
      'phone',
      validatePhone,
      'invalid_format',
      'Invalid phone number',
      'validate.string.phone',
      'Invalid phone number',
      opts,
    )
  }

  /** Validate an IPv4 or IPv6 address. Regex-based (sufficient client + server). */
  ip(opts?: CheckOpts): this {
    return this._format(
      'check:string:ip',
      'ip',
      validateIp,
      'invalid_format',
      'Invalid IP address',
      'validate.string.ip',
      'Invalid IP address',
      opts,
    )
  }

  /** Validate a credit-card number (Luhn checksum + 12–19 digits, separators stripped). */
  creditCard(opts?: CheckOpts): this {
    return this._format(
      'check:string:creditcard',
      'creditcard',
      validateCreditCard,
      'invalid_format',
      'Invalid card number',
      'validate.string.creditcard',
      'Invalid card number',
      opts,
    )
  }

  /**
   * Validate a URL. By default an `http:` / `https:` URL with a host; pass
   * `protocol` to accept any RFC 3986 absolute URI whose scheme matches it
   * (see {@link UrlOpts}).
   *
   * The two forms route through different format-registry names (`url` and
   * `uri`), so a validator installed for one never silently changes the other.
   *
   * @example
   * s.string().url()                                   // 'https://x.io'
   * s.string().url({ protocol: /^[a-z][a-z0-9+.-]*$/i }) // 'mailto:a@b.co', 'urn:isbn:0451'
   */
  url(opts?: UrlOpts): this {
    const protocol = opts?.protocol
    if (protocol !== undefined) {
      return this._formatWithProtocol(protocol, opts)
    }
    return this._format(
      'check:string:url',
      'url',
      (v: string): boolean => URL_RE.test(v),
      'invalid_format',
      'Invalid URL',
      'validate.string.url',
      'Invalid URL',
      opts,
    )
  }

  uuid(opts?: CheckOpts): this {
    return this._format(
      'check:string:uuid',
      'uuid',
      (v: string): boolean => UUID_RE.test(v),
      'invalid_format',
      'Invalid UUID',
      'validate.string.uuid',
      'Invalid UUID',
      opts,
    )
  }

  /** Validate a CUID2 (lowercase alphanumeric, starts with a letter). */
  cuid2(opts?: CheckOpts): this {
    return this._format(
      'check:string:cuid2',
      'cuid2',
      (v: string): boolean => CUID2_RE.test(v),
      'invalid_format',
      'Invalid CUID2',
      'validate.string.cuid2',
      'Invalid CUID2',
      opts,
    )
  }

  /** Validate a ULID (Crockford base32, 26 chars). */
  ulid(opts?: CheckOpts): this {
    return this._format(
      'check:string:ulid',
      'ulid',
      (v: string): boolean => ULID_RE.test(v),
      'invalid_format',
      'Invalid ULID',
      'validate.string.ulid',
      'Invalid ULID',
      opts,
    )
  }

  /** Validate a Nano ID (URL-safe alphabet `A-Za-z0-9_-`). */
  nanoid(opts?: CheckOpts): this {
    return this._format(
      'check:string:nanoid',
      'nanoid',
      (v: string): boolean => NANOID_RE.test(v),
      'invalid_format',
      'Invalid Nano ID',
      'validate.string.nanoid',
      'Invalid Nano ID',
      opts,
    )
  }

  /** Validate an emoji string (one or more emoji code points). */
  emoji(opts?: CheckOpts): this {
    return this._format(
      'check:string:emoji',
      'emoji',
      (v: string): boolean => EMOJI_RE.test(v),
      'invalid_format',
      'Invalid emoji',
      'validate.string.emoji',
      'Invalid emoji',
      opts,
    )
  }

  /** Validate standard base64 (alphabet `A-Za-z0-9+/`, optional `=` padding). */
  base64(opts?: CheckOpts): this {
    return this._format(
      'check:string:base64',
      'base64',
      (v: string): boolean => BASE64_RE.test(v),
      'invalid_format',
      'Invalid base64',
      'validate.string.base64',
      'Invalid base64',
      opts,
    )
  }

  /** Validate a JWT shape (three base64url segments: header.payload.signature). */
  jwt(opts?: CheckOpts): this {
    return this._format(
      'check:string:jwt',
      'jwt',
      (v: string): boolean => JWT_RE.test(v),
      'invalid_format',
      'Invalid JWT',
      'validate.string.jwt',
      'Invalid JWT',
      opts,
    )
  }

  /** Validate a cuid (v1) — starts with `c`, then 8+ non-space/non-dash chars. */
  cuid(opts?: CheckOpts): this {
    return this._format(
      'check:string:cuid',
      'cuid',
      (v: string): boolean => CUID_RE.test(v),
      'invalid_format',
      'Invalid cuid',
      'validate.string.cuid',
      'Invalid cuid',
      opts,
    )
  }

  /** Validate URL-safe base64 (alphabet `A-Za-z0-9_-`, optional `=` padding). */
  base64url(opts?: CheckOpts): this {
    return this._format(
      'check:string:base64url',
      'base64url',
      (v: string): boolean => BASE64URL_RE.test(v),
      'invalid_format',
      'Invalid base64url',
      'validate.string.base64url',
      'Invalid base64url',
      opts,
    )
  }

  /** Validate CIDR notation — IPv4 (`x.x.x.x/0-32`) or IPv6 (`…/0-128`). */
  cidr(opts?: CheckOpts): this {
    return this._format(
      'check:string:cidr',
      'cidr',
      isCidr,
      'invalid_format',
      'Invalid CIDR',
      'validate.string.cidr',
      'Invalid CIDR',
      opts,
    )
  }

  /** Validate an ISO 8601 duration (`P3Y6M4DT12H30M5S`, `PT1H`, `P1W`, …). */
  duration(opts?: CheckOpts): this {
    return this._format(
      'check:string:duration',
      'duration',
      (v: string): boolean => DURATION_RE.test(v),
      'invalid_format',
      'Invalid ISO 8601 duration',
      'validate.string.duration',
      'Invalid ISO 8601 duration',
      opts,
    )
  }

  /** Validate an E.164 phone number (`+` then 1–15 digits, first non-zero). */
  e164(opts?: CheckOpts): this {
    return this._format(
      'check:string:e164',
      'e164',
      (v: string): boolean => E164_RE.test(v),
      'invalid_format',
      'Invalid E.164 phone number',
      'validate.string.e164',
      'Invalid E.164 phone number',
      opts,
    )
  }

  /**
   * ISO date helpers grouped under a sub-namespace for ergonomic API.
   * `s.string().iso.date()` reads naturally; ditto `.iso.dateTime()` /
   * `.iso.time()`.
   *
   * Typed through the named `IsoChecks<this>`, not inferred: an inferred type
   * is emitted as `{ date: (…) => this }`, and polymorphic `this` inside an
   * object type literal is invalid in a declaration file (TS2526), so under the
   * default `skipLibCheck` every consumer silently got `any` back from
   * `.iso.date()`, and the rest of the chain was untyped.
   */
  readonly iso: IsoChecks<this> = {
    date: (opts?: CheckOpts): this =>
      this._format(
        'check:string:iso:date',
        'iso-date',
        (v: string): boolean => ISO_DATE_RE.test(v),
        'invalid_format',
        'Invalid ISO date (YYYY-MM-DD)',
        'validate.string.iso-date',
        'Invalid ISO date (YYYY-MM-DD)',
        opts,
      ),
    dateTime: (opts?: CheckOpts): this =>
      this._format(
        'check:string:iso:datetime',
        'iso-datetime',
        (v: string): boolean => ISO_DATETIME_RE.test(v),
        'invalid_format',
        'Invalid ISO datetime',
        'validate.string.iso-datetime',
        'Invalid ISO datetime',
        opts,
      ),
    time: (opts?: CheckOpts): this =>
      this._format(
        'check:string:iso:time',
        'iso-time',
        (v: string): boolean => ISO_TIME_RE.test(v),
        'invalid_format',
        'Invalid ISO time (HH:MM:SS)',
        'validate.string.iso-time',
        'Invalid ISO time (HH:MM:SS)',
        opts,
      ),
  }

  // ─── Substring checks ──────────────────────────────────────────────

  startsWith(s: string, opts?: CheckOpts): this {
    return this._cloneWith(
      attachCheck({ kind: 'check:string:starts-with', s, opts }, (value, ctx) => {
        if (typeof value !== 'string' || value.startsWith(s)) return
        ctx.issues.push(
          makeCheckIssue(
            'invalid_format',
            `Must start with "${s}"`,
            'validate.string.starts-with',
            { prefix: s },
            `Must start with "${s}"`,
            ctx,
            opts,
          ),
        )
      }),
    )
  }

  endsWith(s: string, opts?: CheckOpts): this {
    return this._cloneWith(
      attachCheck({ kind: 'check:string:ends-with', s, opts }, (value, ctx) => {
        if (typeof value !== 'string' || value.endsWith(s)) return
        ctx.issues.push(
          makeCheckIssue(
            'invalid_format',
            `Must end with "${s}"`,
            'validate.string.ends-with',
            { suffix: s },
            `Must end with "${s}"`,
            ctx,
            opts,
          ),
        )
      }),
    )
  }

  includes(s: string, opts?: CheckOpts): this {
    return this._cloneWith(
      attachCheck({ kind: 'check:string:includes', s, opts }, (value, ctx) => {
        if (typeof value !== 'string' || value.includes(s)) return
        ctx.issues.push(
          makeCheckIssue(
            'invalid_format',
            `Must contain "${s}"`,
            'validate.string.includes',
            { substring: s },
            `Must contain "${s}"`,
            ctx,
            opts,
          ),
        )
      }),
    )
  }

  // ─── String transforms ─────────────────────────────────────────────
  // These differ from `.transform(fn)` in that they're declarative — the
  // op carries no closure, so the compiler can recognise + reorder them
  // (e.g. push `trim` before `min` so `'  hi  '.length >= 2` works the
  // way users expect). For v1 we just apply them as inline transforms.

  /** Lowercase the input. Runs after type-check, before further checks. */
  toLowerCase(): this {
    // The non-string ternary arm is defensive — transforms run after the
    // type-check, so `v` is always a string here.
    /* v8 ignore next */
    return this._cloneWith({ kind: 'transform', fn: (v) => (typeof v === 'string' ? v.toLowerCase() : v) })
  }

  /** Uppercase the input. */
  toUpperCase(): this {
    // The non-string ternary arm is defensive — transforms run after the
    // type-check, so `v` is always a string here.
    /* v8 ignore next */
    return this._cloneWith({ kind: 'transform', fn: (v) => (typeof v === 'string' ? v.toUpperCase() : v) })
  }

  /** Trim whitespace from both ends. */
  trim(): this {
    // The non-string ternary arm is defensive — transforms run after the
    // type-check, so `v` is always a string here.
    /* v8 ignore next */
    return this._cloneWith({ kind: 'transform', fn: (v) => (typeof v === 'string' ? v.trim() : v) })
  }
}

/**
 * Function-comp form of `s.string()` — for use with `pipe()` and as a
 * standalone shorthand.
 *
 * @example
 * ```ts
 * import { string, email } from '@pyreon/validate'
 * const schema = string().email()  // identical to s.string().email()
 * ```
 */
export function string(): StringSchema {
  return new StringSchema()
}

// Re-export the base type so consumers can reference `Schema<string>` if needed.
export type { Schema }
